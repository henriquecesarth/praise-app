import { useEffect, useMemo, useRef, useState } from 'react';
import { createSeparationDraft, type SeparationDraft } from '../audio/local-separation-draft';
import { Mp3StemDecoder, type Mp3DecodeBackend } from '../audio/mp3-stem-decoder';
import { Mp3PublicationHandoff } from '../audio/mp3-encoding/mp3-publication-handoff';
import {
  Mp3CompressionError,
  compressSeparationDraft,
  createResumeStore,
  type Mp3ResumeStore,
  type CompressionProgress,
  type Mp3CompressedDraft,
  type Mp3StemDecoderLike,
  type Mp3StemEncoderLike,
} from '../audio/mp3-encoding/mp3-draft-compression';
import { Mp3ImportError } from '../audio/original-mp3-import';
import { prepareSeparationInput } from '../audio/separation-input';
import {
  AudioSeparationError,
  HTDEMUCS_6S_ONNX_DESCRIPTOR,
  type SeparationProgressEvent,
} from '../audio/separation/demucs-onnx-separator';
import { DemucsSeparationWorkerClient } from '../audio/separation/demucs-worker-client';
import { evictDemucsModel, loadDemucsModel, type ModelDownloadProgress } from '../audio/separation/demucs-model-loader';
import { SixStemMixerPanel } from '../audio/separation/SixStemMixerPanel';
import { AUDIO_ACTIONS, AUDIO_CARD, AUDIO_FORM_FIELD, AUDIO_FORM_INPUT } from './ministry-audio-form';
import { createLibraryMixer } from './ministry-audio-mixer';

// M22-C.5D-C4-B — local stem separation for the ministry library (administrators, emulator-only library).
// Everything runs in this browser: a Web Worker, a local song and the pinned ONNX model (downloaded once and cached);
// nothing is uploaded here and nothing is published here. The user listens to the six stems first and must explicitly choose to prepare the publication.
//
// M22-S2 — experimental, OFF by default (VITE_EXPERIMENTAL_MP3_COMPRESSION=true): after the WAV preview the user may ask to
// compress the six stems to MP3 CBR 256 locally, see the real savings and listen to the compressed result. This never
// publishes anything and never replaces the WAV draft: "Preparar publicação" keeps handing over the WAV files.

type Status = 'idle' | 'separating' | 'ready' | 'error';
type CompressionStatus = 'idle' | 'compressing' | 'done' | 'error';
type PreviewSource = 'wav' | 'mp3';

const EXPERIMENTAL_MP3_COMPRESSION = import.meta.env.VITE_EXPERIMENTAL_MP3_COMPRESSION === 'true';

// The encoder Worker, the LAME WebAssembly file and the package's embedded copy are reachable ONLY through this dynamic import,
// behind the build-time flag: a build without the flag contains none of them (verified by web/scripts/check-mp3-distribution.mjs).
async function createDefaultMp3Encoder(userLame?: ArrayBuffer): Promise<Mp3StemEncoderLike & { dispose?: () => void }> {
  if (import.meta.env.VITE_EXPERIMENTAL_MP3_COMPRESSION === 'true') {
    const { Mp3EncodingWorkerClient } = await import('../audio/mp3-encoding/mp3-encoding-worker-client');
    return new Mp3EncodingWorkerClient(undefined, userLame);
  }
  throw new Mp3CompressionError('FAILED', 'A compressão MP3 não está incluída nesta versão.');
}

const PHASE_LABEL: Record<SeparationProgressEvent['phase'], string> = {
  loading_model: 'Carregando e verificando o modelo…',
  separating: 'Separando as faixas…',
  encoding: 'Codificando os WAVs…',
  complete: 'Concluído.',
};

const isCancel = (reason: unknown) =>
  (reason instanceof Mp3ImportError && reason.code === 'CANCELLED') || (reason instanceof AudioSeparationError && reason.code === 'CANCELLED') || (reason instanceof DOMException && reason.name === 'AbortError');

const formatMegabytes = (bytes: number) => `${(bytes / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;

export function MinistryAudioLocalSeparation({
  onPrepare, onClose, createWorkerClient, loadModel = loadDemucsModel, mp3Backend,experimentalMp3Compression = EXPERIMENTAL_MP3_COMPRESSION, createMp3Encoder, mp3Decoder, onPrepareExperimentalMp3,
}: {
  onPrepare: (draft: SeparationDraft) => void;
  onClose: () => void;
  /** Test seam; production always uses the real Worker client. */
  createWorkerClient?: () => DemucsSeparationWorkerClient;
  /** Test seam; production downloads (or reads from cache) the pinned model. */
  loadModel?: typeof loadDemucsModel;
  /** Test seam for the MP3 decoder: undefined uses the browser's OfflineAudioContext, null simulates a browser without it. */
  mp3Backend?: Mp3DecodeBackend | null;
  /** Experimental MP3 compression of the draft (default: the build flag, disabled). */
  experimentalMp3Compression?: boolean;
  /** Test seam; production uses the Worker client. */
  createMp3Encoder?: (userLame?: ArrayBuffer) => Mp3StemEncoderLike & { dispose?: () => void };
  /** Test seam; production decodes with the browser (calibrated). */
  mp3Decoder?: Mp3StemDecoderLike;
  /**
   * Experimental, NOT passed by any production screen (the server refuses MP3 while the codec is closed). When given, a
   * compressed result can be handed over, together with its WAV draft, as one explicit transfer of ownership.
   */
  onPrepareExperimentalMp3?: (handoff: Mp3PublicationHandoff) => void;
}) {
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [download, setDownload] = useState<ModelDownloadProgress | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [progress, setProgress] = useState<SeparationProgressEvent | null>(null);
  const [preparingAudio, setPreparingAudio] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<SeparationDraft | null>(null);
  const [compression, setCompression] = useState<CompressionStatus>('idle');
  const [compressionProgress, setCompressionProgress] = useState<CompressionProgress | null>(null);
  const [compressionError, setCompressionError] = useState<string | null>(null);
  const [compressed, setCompressed] = useState<Mp3CompressedDraft | null>(null);
  const [preview, setPreview] = useState<PreviewSource>('wav');
  // Advanced option (LGPL): the user's own LAME build, kept only while this screen is open.
  const [userLame, setUserLame] = useState<File | null>(null);
  const [lameReset, setLameReset] = useState(0); // remounts the file input only when the choice is dropped
  const clearUserLame = () => { setUserLame(null); setLameReset((count) => count + 1); };
  const run = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const client = useRef<DemucsSeparationWorkerClient | null>(null);
  const owned = useRef<SeparationDraft | null>(null);
  const factory = useRef(createWorkerClient);
  factory.current = createWorkerClient;
  const compressionRun = useRef(0);
  const compressionController = useRef<AbortController | null>(null);
  const compressionEncoder = useRef<(Mp3StemEncoderLike & { dispose?: () => void }) | null>(null);
  // Resume state is per draft and is CLOSED (not just cleared) when the compression/draft is discarded, so a late result of an
  // old run can never repopulate it or reach another draft.
  const resumeStore = useRef<Mp3ResumeStore | null>(null);
  const ownedCompressed = useRef<Mp3CompressedDraft | null>(null);
  const encoderFactory = useRef(createMp3Encoder);
  encoderFactory.current = createMp3Encoder;

  function releaseWorker() {
    const current = client.current;
    client.current = null;
    current?.dispose();
  }

  /** Aborts any compression and drops every compressed buffer and partial result. The WAV draft is never touched here. */
  function discardCompression() {
    compressionRun.current += 1;
    compressionController.current?.abort();
    compressionController.current = null;
    compressionEncoder.current?.dispose?.();
    compressionEncoder.current = null;
    resumeStore.current?.close();
    resumeStore.current = null;
    ownedCompressed.current?.dispose();
    ownedCompressed.current = null;
    setCompressed(null);
    setCompression('idle');
    setCompressionProgress(null);
    setCompressionError(null);
    setPreview('wav');
  }

  function discardDraft() {
    discardCompression();
    clearUserLame(); // the choice never carries over to another song unnoticed
    owned.current?.dispose();
    owned.current = null;
    setDraft(null);
  }

  // Leaving the screen (or the ministry/session that owns it) cancels the job and drops every buffer not handed over.
  useEffect(() => () => {
    run.current += 1;
    controller.current?.abort();
    releaseWorker();
    compressionRun.current += 1;
    compressionController.current?.abort();
    compressionEncoder.current?.dispose?.();
    ownedCompressed.current?.dispose();
    ownedCompressed.current = null;
    resumeStore.current?.close();
    resumeStore.current = null;
    owned.current?.dispose();
    owned.current = null;
  }, []);

  async function separate() {
    if (status === 'separating' || compression === 'compressing') return;
    if (!audioFile) {
      setError('Selecione o arquivo da música (MP3 ou WAV).');
      setStatus('error');
      return;
    }

    const mine = run.current + 1;
    run.current = mine;
    const abort = new AbortController();
    controller.current = abort;
    discardDraft();
    setError(null);
    setProgress(null);
    setDownload(null);
    setPreparingAudio(false);
    setStatus('separating');
    const current = () => run.current === mine && !abort.signal.aborted;
    try {
      // WAV passes through untouched; MP3 is decoded here into PCM16 stereo 44.1 kHz. Cancelling drops a late decode result.
      const input = await prepareSeparationInput(audioFile, {
        signal: abort.signal, backend: mp3Backend, onDecoding: () => { if (current()) setPreparingAudio(true); },
      });
      abort.signal.throwIfAborted();
      setPreparingAudio(false);
      const wav = input.wavBytes;
      // The song is checked first, so an unusable file never costs a model download.
      const model = await loadModel({ signal: abort.signal, onProgress: (event) => { if (current()) setDownload(event); } });
      if (!current()) return;
      setDownload(null);
      client.current = factory.current ? factory.current() : new DemucsSeparationWorkerClient();
      const result = await client.current.separate({
        descriptor: HTDEMUCS_6S_ONNX_DESCRIPTOR,
        modelSource: model,
        audioWavBytes: wav,
        transferInputBuffer: true,
        retainPcmChannels: false, // the draft only needs the six WAVs: skip ~48 B/frame of Float32 PCM end to end
        preferredProviders: ['webgpu', 'wasm'],
        verifyModelChecksum: true, // the pinned SHA-256 is always enforced
        useModelBytesCache: false,
        reuseWarmSession: false,
        signal: abort.signal,
        onProgress: (event) => { if (current()) setProgress(event); },
      });
      if (!current()) return;
      const next = await createSeparationDraft(result, abort.signal);
      if (!current()) { next.dispose(); return; }
      owned.current = next;
      setDraft(next);
      setStatus('ready');
    } catch (reason) {
      if (run.current !== mine) return;
      if (abort.signal.aborted || isCancel(reason)) {
        setError('Separação cancelada.');
      } else if (reason instanceof AudioSeparationError && reason.code === 'MODEL_CHECKSUM_MISMATCH') {
        void evictDemucsModel();
        setError('O modelo baixado está corrompido e foi descartado. Tente novamente para baixá-lo outra vez.');
      } else {
        setError(reason instanceof Error ? reason.message : 'Falha na separação local.');
      }
      setStatus('error');
    } finally {
      if (run.current === mine) {
        setPreparingAudio(false);
        // The model and the ONNX session are released as soon as the job ends: they are the largest buffers in the flow.
        releaseWorker();
        controller.current = null;
      }
    }
  }

  function cancel() {
    controller.current?.abort();
    client.current?.cancelActiveJob();
  }

  async function compress() {
    const target = owned.current;
    if (!target || target.disposed || status !== 'ready' || compression === 'compressing' || ownedCompressed.current) return;
    const mine = compressionRun.current + 1;
    compressionRun.current = mine;
    const abort = new AbortController();
    compressionController.current = abort;
    const current = () => compressionRun.current === mine && !abort.signal.aborted && owned.current === target;
    setCompression('compressing');
    setCompressionError(null);
    setCompressionProgress(null);
    let encoder: (Mp3StemEncoderLike & { dispose?: () => void }) | null = null;
    try {
      // The decoder is needed to calibrate the delay and to verify every stem; without browser MP3 decoding nothing is encoded.
      let decoder: Mp3StemDecoderLike;
      try {
        decoder = mp3Decoder ?? new Mp3StemDecoder({ backend: mp3Backend });
      } catch {
        throw new Mp3CompressionError('FAILED', 'Este navegador não consegue decodificar MP3, então a compressão não pode ser verificada.');
      }
      if (!resumeStore.current || resumeStore.current.closed || resumeStore.current.draft !== target) resumeStore.current = createResumeStore(target);
      const store = resumeStore.current;
      let lame: ArrayBuffer | undefined;
      if (userLame) {
        if (userLame.size > 5_000_000) throw new Mp3CompressionError('FAILED', 'O arquivo LAME escolhido passa de 5 MB.');
        lame = await userLame.arrayBuffer().catch(() => {
          throw new Mp3CompressionError('FAILED', 'Não foi possível ler o arquivo LAME escolhido. Escolha o arquivo novamente.');
        });
      }
      encoder = encoderFactory.current ? encoderFactory.current(lame) : await createDefaultMp3Encoder(lame);
      if (!current()) throw new Mp3CompressionError('CANCELLED', 'Compressão cancelada.');
      compressionEncoder.current = encoder;
      const result = await compressSeparationDraft({
        draft: target, encoder, decoder, signal: abort.signal, resume: store,
        onProgress: (event) => { if (current()) setCompressionProgress(event); },
      });
      if (!current()) { result.dispose(); return; }
      ownedCompressed.current = result;
      setCompressed(result);
      setCompression('done');
    } catch (reason) {
      if (compressionRun.current !== mine) return;
      if (abort.signal.aborted || (reason instanceof Mp3CompressionError && reason.code === 'CANCELLED')) {
        setCompressionError('Compressão cancelada. Os WAV foram mantidos.');
      } else {
        setCompressionError(reason instanceof Error ? reason.message : 'Falha ao comprimir as faixas. Os WAV foram mantidos.');
      }
      setCompression('error');
    } finally {
      if (compressionRun.current === mine) {
        // One Worker per run; terminating it frees the WebAssembly memory right away.
        encoder?.dispose?.();
        compressionEncoder.current = null;
        compressionController.current = null;
      }
    }
  }

  function cancelCompression() {
    compressionController.current?.abort();
  }

  function prepare() {
    if (!owned.current || owned.current.disposed || compression === 'compressing') return;
    const handedOver = owned.current;
    owned.current = null; // ownership moves to the publication form; this screen no longer disposes it
    // The experimental compressed copy is not handed over: publishing MP3 is not enabled, the WAV files are what is prepared.
    ownedCompressed.current?.dispose();
    ownedCompressed.current = null;
    resumeStore.current?.close();
    resumeStore.current = null;
    onPrepare(handedOver);
  }

  function prepareExperimentalMp3() {
    const wav = owned.current;
    const mp3 = ownedCompressed.current;
    if (!onPrepareExperimentalMp3 || !wav || !mp3 || compression !== 'done') return;
    let handoff: Mp3PublicationHandoff;
    try {
      handoff = new Mp3PublicationHandoff(wav, mp3);
    } catch (reason) {
      setCompressionError(reason instanceof Error ? reason.message : 'Não foi possível preparar a publicação experimental.');
      setCompression('error');
      return;
    }
    // Ownership of BOTH drafts moves to the experimental flow; this screen no longer disposes either of them.
    owned.current = null;
    ownedCompressed.current = null;
    resumeStore.current?.close();
    resumeStore.current = null;
    setDraft(null);
    setCompressed(null);
    setCompression('idle');
    setStatus('idle');
    onPrepareExperimentalMp3(handoff);
  }

  const inputs = useMemo(() => (draft && !draft.disposed ? draft.mixerInputs() : null), [draft]);
  const mp3Inputs = useMemo(() => (compressed && !compressed.disposed ? compressed.mixerInputs() : null), [compressed]);
  const busy = status === 'separating';
  const compressing = compression === 'compressing';
  const showCompression = experimentalMp3Compression && status === 'ready' && draft && !draft.disposed;
  const previewingMp3 = preview === 'mp3' && mp3Inputs !== null;

  return (
    <section className={AUDIO_CARD} aria-label="Separar música localmente">
      <h3 className="text-lg font-semibold">Separar música neste dispositivo</h3>
      <p className="text-sm text-[var(--text-secondary)]">
        O processamento acontece no seu navegador, sem enviar o áudio para nenhum serviço de separação. Selecione uma música em MP3 ou WAV com até 600 segundos (10 minutos; o MP3 é convertido aqui mesmo, sem você precisar ajustar taxa de amostragem ou canais). Na primeira vez, o modelo de separação (cerca de 136 MB) é baixado automaticamente do site público Hugging Face e fica guardado neste navegador; sua música não é enviada.
        O desempenho e a memória dependem do dispositivo e não são garantidos.
      </p>
      <fieldset disabled={busy || compressing} className="grid min-w-0 gap-3">
        <label className={AUDIO_FORM_FIELD}>
          Arquivo da música
          <input type="file" accept=".mp3,.wav,audio/mpeg,audio/mp3,audio/wav,audio/x-wav"className={AUDIO_FORM_INPUT} data-testid="separation-audio"
            onChange={(event) => setAudioFile(event.target.files?.[0] ?? null)} />
        </label>
      </fieldset>
      {busy && (
        <p role="status">
          {progress
            ? `${PHASE_LABEL[progress.phase]} ${Math.round(progress.fraction * 100)}%`
            : download
              ? `Baixando o modelo de separação… ${Math.round((download.receivedBytes / download.totalBytes) * 100)}% (${formatMegabytes(download.receivedBytes)} de ${formatMegabytes(download.totalBytes)})`
              : preparingAudio ? 'Preparando áudio… decodificando o MP3 e convertendo para a separação.' : 'Preparando a separação…'}
        </p>
      )}
      {busy && download && !progress && (
        <progress className="w-full" max={download.totalBytes} value={download.receivedBytes} aria-label="Progresso do download do modelo" />
      )}
      {error && <p role="alert">{error}</p>}
      <div className={AUDIO_ACTIONS}>
        {!busy && status !== 'ready' && (
          <button type="button" className="btn btn-primary min-h-[44px]" onClick={() => void separate()}>Separar faixas</button>
        )}
        {busy && <button type="button" className="btn btn-secondary min-h-[44px]" onClick={cancel}>Cancelar separação</button>}
        {!busy && <button type="button" className="btn btn-secondary min-h-[44px]" disabled={compressing} onClick={() => { discardDraft(); onClose(); }}>Fechar</button>}
      </div>
      {status === 'ready' && draft && inputs && (
        <div className="grid gap-3">
          <h4 className="font-semibold">{previewingMp3 ? 'Pré-escuta das seis faixas (MP3 comprimido)' : 'Pré-escuta das seis faixas'}</h4>
          {/* One mixer at a time: switching the source unmounts the previous mixer (and its buffers) before the next one loads. */}
          {previewingMp3 ? (
            <SixStemMixerPanel
              key="mp3-preview" playbackOnly stems={mp3Inputs} metadata={{ modelId: draft.model.id, modelVersion: draft.model.version }}
              createController={createLibraryMixer} onPlaybackError={(message) => setError(message)}
            />
          ) : (
            <SixStemMixerPanel
              key="wav-preview" playbackOnly stems={inputs} metadata={{ modelId: draft.model.id, modelVersion: draft.model.version }}
              createController={createLibraryMixer} onPlaybackError={(message) => setError(message)}
            />
          )}
          {showCompression && (
            <div className="grid gap-2" aria-label="Compressão experimental para publicação">
              <h4 className="font-semibold">Compressão para publicar (experimental)</h4>
              <p className="text-sm">
                <strong>A compressão usa o LAME, biblioteca coberta pela LGPL.</strong>{' '}
                {/* A new tab: leaving this screen would drop the separated tracks. */}
                <a href="/licencas" target="_blank" rel="noreferrer">Licença e código-fonte</a>
              </p>
              {/* Outside the collapsed option and kept with the result: never used unnoticed. */}
              {userLame && <p role="note" className="text-sm"><strong>LAME escolhido por você em uso: {userLame.name}</strong></p>}
              {(compression === 'idle' || compression === 'error') && (
                <details>
                  <summary className="min-h-[44px] cursor-pointer">Opção avançada: usar outra versão do LAME</summary>
                  <div className="grid gap-2">
                    <p className="text-sm text-[var(--text-secondary)]">
                      Atenção: use apenas um arquivo em que você confia. O LouvAIO não verifica este arquivo; ele pode falhar
                      ou gerar áudio com defeito. Confira o resultado ouvindo antes de publicar.
                    </p>
                    <label className="grid gap-1 text-sm">
                      Arquivo mp3.wasm
                      {/* The key empties the input after "Voltar", so it never shows a file that is not in use. */}
                      <input key={lameReset} type="file" accept=".wasm,application/wasm" data-testid="user-lame" className={AUDIO_FORM_INPUT}
                        onChange={(event) => { discardCompression(); setUserLame(event.target.files?.[0] ?? null); }} />
                    </label>
                    {userLame && (
                      <div className={AUDIO_ACTIONS}>
                        <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => { discardCompression(); clearUserLame(); }}>Voltar ao LAME do LouvAIO</button>
                      </div>
                    )}
                  </div>
                </details>
              )}
              {compression === 'idle' && (
                <>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Comprime as seis faixas para MP3 (256 kbps) neste dispositivo. Os WAV continuam guardados e nada é publicado. Só comprima depois de ouvir e decidir manter a separação.
                  </p>
                  <div className={AUDIO_ACTIONS}>
                    <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => void compress()}>Comprimir para publicar</button>
                  </div>
                </>
              )}
              {compressing && (
                <>
                  <p role="status">
                    {compressionProgress
                      ? `${compressionProgress.phase === 'encoding' ? 'Comprimindo' : 'Verificando'} ${compressionProgress.label} (${compressionProgress.stemIndex + 1} de ${compressionProgress.stemCount})… ${Math.round(compressionProgress.overall * 100)}% no total`
                      : 'Preparando a compressão…'}
                  </p>
                  <progress className="w-full" max={100} value={Math.round((compressionProgress?.overall ?? 0) * 100)} aria-label="Progresso da compressão" />
                  <div className={AUDIO_ACTIONS}>
                    <button type="button" className="btn btn-secondary min-h-[44px]" onClick={cancelCompression}>Cancelar compressão</button>
                  </div>
                </>
              )}
              {compression === 'error' && (
                <>
                  <p role="alert">{compressionError}</p>
                  <div className={AUDIO_ACTIONS}>
                    <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => void compress()}>Tentar novamente</button>
                    <button type="button" className="btn btn-secondary min-h-[44px]" onClick={discardCompression}>Descartar compressão</button>
                  </div>
                </>
              )}
              {compression === 'done' && compressed && (
                <>
                  <p role="status">
                    {`WAV: ${formatMegabytes(compressed.wavBytesTotal)} → MP3: ${formatMegabytes(compressed.mp3BytesTotal)}. Economia de ${(compressed.savingsRatio * 100).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%.`}
                  </p>
                  <p className="text-sm text-[var(--text-secondary)]">
                    O MP3 ocupa cerca de um quinto do espaço do WAV, o que reduz o armazenamento e o tempo de download. As seis faixas foram verificadas (integridade e duração). A publicação em MP3 ainda não está habilitada: ao preparar a publicação serão usados os WAV.
                  </p>
                  {compressed.alignmentEvidence !== 'signal' && (
                    <p className="text-sm text-[var(--text-secondary)]">
                      Alinhamento: confirmado pelos metadados e pela calibração do decodificador; a comparação com o sinal original foi inconclusiva em {compressed.stemsWithoutSignalEvidence.length} de 6 faixa(s) (silêncio ou material em que o desvio de 1 amostra não se distingue do ruído do codec).
                    </p>
                  )}
                  <div className={AUDIO_ACTIONS}>
                    {previewingMp3
                      ? <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => setPreview('wav')}>Voltar ao WAV</button>
                      : <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => setPreview('mp3')}>Ouvir versão comprimida (MP3)</button>}
                    <button type="button" className="btn btn-secondary min-h-[44px]" onClick={discardCompression}>Descartar compressão</button>
                    {onPrepareExperimentalMp3 && (
                      <button type="button" className="btn btn-secondary min-h-[44px]" onClick={prepareExperimentalMp3}>Preparar publicação experimental (MP3)</button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <p className="text-sm text-[var(--text-secondary)]">Nada foi publicado. Revise as faixas e, se quiser guardá-las no ministério, prepare a publicação.</p>
          <div className={AUDIO_ACTIONS}>
            <button type="button" className="btn btn-primary min-h-[44px]" disabled={compressing} onClick={prepare}>Preparar publicação</button>
            <button type="button" className="btn btn-secondary min-h-[44px]" disabled={compressing} onClick={() => { discardDraft(); setError(null); setStatus('idle'); }}>Descartar faixas</button>
          </div>
        </div>
      )}
    </section>
  );
}
