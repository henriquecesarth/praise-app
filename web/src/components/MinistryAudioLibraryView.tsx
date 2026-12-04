import { Suspense, lazy, useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError, getFriendlyErrorMessage } from '../api';
import {
  type MinistryAudioMetadata,
  type MinistryAudioPage,
  type MinistryAudioRecord,
} from '../audio/ministry-audio-contract';
import { prepareMinistryMixerTracks } from '../audio/ministry-audio-files';
import { SixStemMixerPanel } from '../audio/separation/SixStemMixerPanel';
import type { SeparatedMixerMetadata, SeparatedStemMixerInput } from '../audio/separation/six-stem-mixer';
import { createLibraryMixer, createStreamingLibraryMixer } from './ministry-audio-mixer';
import type { MixerResume } from '../audio/separation/mixer-resume';
import { supportsStreamingMp3 } from '../audio/streaming/support';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { MinistryAudioPublicationForm } from './MinistryAudioPublicationForm';
import { MinistryAudioMultitrackForm } from './MinistryAudioMultitrackForm';
import { MinistryAudioSongLink } from './MinistryAudioSongLink';
import type { SeparationDraft } from '../audio/local-separation-draft';
import { Mp3StemDecoder } from '../audio/mp3-stem-decoder';
import { AUDIO_ACTIONS, AUDIO_CARD, AUDIO_FORM_INPUT, AudioMetadataFields, trimAudioMetadata, useAudioRequest } from './ministry-audio-form';

// Browser separation is discontinued and kept behind a flag that is off by default (see vite.config.ts). With the flag
// off the screen is never loaded, so neither its code nor the ONNX model is requested.
const LocalSeparation = import.meta.env.VITE_MINISTRY_AUDIO_LOCAL_SEPARATION === 'false'
  ? null
  : lazy(() => import('./MinistryAudioLocalSeparation').then((module) => ({ default: module.MinistryAudioLocalSeparation })));

interface LibraryPage extends MinistryAudioPage {
  query: string;
  loading: boolean;
  error: string | null;
}

type Playback = { recording: MinistryAudioRecord } & (
  { state: 'loading' } |
  { state: 'ready'; stems: SeparatedStemMixerInput[] | null; metadata: SeparatedMixerMetadata; streaming: boolean;
    resume: MixerResume | null } |
  { state: 'error'; error: string }
);

const EMPTY_PAGE: LibraryPage = { items: [], nextCursor: null, query: '', loading: true, error: null };

export default function MinistryAudioLibraryView({ ministryId, ministryName, userId, isAdmin, openRecording, backLabel = 'Voltar ao ministério', onBack }: {
  ministryId: string;
  ministryName: string;
  userId: string;
  isAdmin: boolean;
  /** A recording chosen on a song screen: its mixer opens as soon as the library does. */
  openRecording?: MinistryAudioRecord;
  backLabel?: string;
  onBack: () => void;
}) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(EMPTY_PAGE);
  const [playback, setPlayback] = useState<Playback | null>(null);
  // The local-separation/publication flow belongs to ONE (ministry, user, role) scope. It is rendered only while that scope is
  // the current one, decided during render, so a rerender with another scope never shows or submits the old draft; the
  // effect below only releases the files afterwards.
  const scope = `${ministryId}\u0000${userId}\u0000${isAdmin}`;
  const [flowScope, setFlowScope] = useState(scope);
  const flowLive = flowScope === scope;
  const [showPublisher, setShowPublisher] = useState(false);
  const [showSeparation, setShowSeparation] = useState(false);
  const [draft, setDraft] = useState<SeparationDraft | null>(null);
  const draftRef = useRef<SeparationDraft | null>(null);
  const closeDraft = useCallback(() => {
    draftRef.current?.dispose();
    draftRef.current = null;
    setDraft(null);
  }, []);
  // Another ministry, user or role ends the local flow: the form and the generated files go away together, so no screen
  // keeps a reference to a draft that was released. Unmounting (logout) releases the draft too.
  useEffect(() => {
    closeDraft();
    setShowPublisher(false);
    setShowSeparation(false);
  }, [ministryId, userId, isAdmin, closeDraft]);
  useEffect(() => () => {
    draftRef.current?.dispose();
    draftRef.current = null;
  }, []);
  const [edit, setEdit] = useState<{ recording: MinistryAudioRecord; metadata: MinistryAudioMetadata } | null>(null);
  const [archive, setArchive] = useState<MinistryAudioRecord | null>(null);
  const [linking, setLinking] = useState<{ scope: string; id: string } | null>(null);
  const [mutating, setMutating] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { start: startList } = useAudioRequest();
  const { start: startPlayback, cancel: cancelPlayback } = useAudioRequest();
  const { start: startMutation } = useAudioRequest();
  const mutatingRef = useRef(false);
  const playbackId = useRef<string | null>(null);
  // Recordings whose streaming player failed here: they are decoded whole from then on, as before that player.
  const fullDecodeOnly = useRef(new Set<string>());
  // Where the listener was when it failed, until the other player takes over or the recording is closed.
  const pendingResume = useRef<{ recordingId: string; resume: MixerResume } | null>(null);
  const listedQuery = useRef('');

  const loadRecordings = useCallback(async (query: string, cursor?: string) => {
    const { signal } = startList();
    listedQuery.current = query;
    setPage((current) => ({ ...(cursor ? current : { ...EMPTY_PAGE, query }), loading: true, error: null }));
    try {
      const response = await api.ministryAudio.list(ministryId, { q: query, cursor, limit: 20 }, signal);
      if (signal.aborted) return;
      setPage((current) => {
        const known = new Set(current.items.map(({ id }) => id));
        const items = cursor ? [...current.items, ...response.items.filter(({ id }) => !known.has(id))] : response.items;
        return { ...response, items, query, loading: false, error: null };
      });
    } catch (reason) {
      if (!signal.aborted) setPage((current) => ({ ...current, loading: false, error: getFriendlyErrorMessage(reason) }));
    }
  }, [ministryId, startList]);

  useEffect(() => { void loadRecordings(''); }, [loadRecordings]);
  // Keyed by id: running it again (or a remount) just restarts the same request.
  useEffect(() => { if (openRecording) void openPlayback(openRecording); }, [ministryId, openRecording?.id]);

  function closePublisher() {
    closeDraft();
    setShowPublisher(false);
  }

  function finishPublication() {
    closePublisher();
    setNotice('Gravação publicada.');
    void loadRecordings(listedQuery.current);
  }

  function closePlayback() {
    pendingResume.current = null;
    cancelPlayback();
    playbackId.current = null;
    setPlayback(null);
  }

  async function openPlayback(recording: MinistryAudioRecord) {
    const request = startPlayback();
    const { signal } = request;
    if (pendingResume.current?.recordingId !== recording.id) pendingResume.current = null;
    playbackId.current = recording.id;
    setPlayback({ state: 'loading', recording });
    try {
      const response = await api.ministryAudio.getPlayback(ministryId, recording.id, signal);
      signal.throwIfAborted();
      let activeGrant = response;
      // Bounds extra grants when failures are not caused by expiry (CORS misconfiguration, captive portal).
      let renewals = 0;
      async function renewPlayback() {
        // One per stem: a 600 s WAV stem (~115 MB) can outlive the grant on a slow link.
        if (renewals >= maxRenewals) throw new Error('Autorização de reprodução inválida.');
        renewals += 1;
        const next = await api.ministryAudio.getPlayback(ministryId, recording.id, signal);
        signal.throwIfAborted();
        if (next.transfer !== 'direct' || next.manifest.recordingId !== recording.id ||
            !Number.isSafeInteger(next.expiresAt)) {
          throw new Error('Autorização de reprodução inválida.');
        }
        activeGrant = next;
      }
      // Recordings published before MP3 stay in WAV and use the unchanged path.
      const mp3 = response.manifest?.stems?.some((stem) => stem.codec === 'mp3_cbr256') ?? false;
      // One renewal per stem: imported multitracks may have more than six.
      const maxRenewals = Math.max(6, response.manifest?.stems?.length ?? 0);
      const prepared = prepareMinistryMixerTracks(recording.id, response, async (stem, track) => {
        if (response.transfer !== 'direct') {
          if (stem.codec !== 'pcm_s16le') throw new Error('Dados de reprodução inválidos.'); // MP3 is direct only
          return api.ministryAudio.downloadStem(ministryId, recording.id, stem.id, track.url, stem.sizeBytes, signal);
        }
        const download = () => {
          const signed = activeGrant.tracks.find(({ id }) => id === stem.id);
          if (!signed) throw new Error('Autorização de reprodução inválida.');
          return api.ministryAudio.downloadDirectStem(signed.url, signed.headers, stem.sizeBytes, signal,
            stem.codec === 'pcm_s16le' ? 'audio/wav' : 'audio/mpeg');
        };
        if (!Number.isSafeInteger(activeGrant.expiresAt)) throw new Error('Autorização de reprodução inválida.');
        // The device clock is not trusted for expiry; an expired GET is renewed on 401/403.
        try {
          return await download();
        } catch (reason) {
          if (!(reason instanceof ApiError) || (reason.statusCode !== 0 && reason.statusCode !== 401 && reason.statusCode !== 403)) throw reason;
          await renewPlayback();
          return download();
        }
      }, mp3 ? { mp3Decoder: new Mp3StemDecoder() } : undefined);
      // Direct playback fetches and decodes each WAV before moving on to the next.
      const stems = response.transfer === 'direct' ? prepared : await Promise.all(prepared.map(async (stem) => ({
        ...stem, wavBytes: await stem.wavBytes(),
      })));
      // Imported MP3 multitracks play while they decode where the browser can; everything else keeps the mixer above.
      const compressed = response.transfer === 'direct' ? prepared.map((stem) => 'mp3' in stem ? stem.mp3 : undefined) : [];
      const streaming = !fullDecodeOnly.current.has(recording.id)
        && compressed.length > 0 && compressed.every((source) => source !== undefined)
        && await supportsStreamingMp3(prepared[0]!.sampleRate, compressed.map((source) => source!.channels));
      signal.throwIfAborted();
      setPlayback({
        state: 'ready', recording, stems, streaming, resume: pendingResume.current?.resume ?? null,
        metadata: { modelId: response.manifest.model.id, modelVersion: response.manifest.model.version },
      });
    } catch (reason) {
      if (signal.aborted) return;
      request.abort();
      setPlayback({ state: 'error', recording, error: getFriendlyErrorMessage(reason) });
    }
  }

  async function updateRecording(action: 'edit' | 'archive', event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (!isAdmin || mutatingRef.current) return;
    const recording = action === 'edit' ? edit?.recording : archive;
    if (!recording) return;
    const metadata = edit && trimAudioMetadata(edit.metadata);
    if (action === 'edit' && (!metadata?.title || !metadata.version)) {
      setMutationError('Informe título e versão.');
      return;
    }
    mutatingRef.current = true;
    setMutating(true);
    setMutationError(null);
    setNotice(null);
    const { signal } = startMutation();
    try {
      if (action === 'archive') {
        await api.ministryAudio.archive(ministryId, recording.id, signal);
        signal.throwIfAborted();
        if (playbackId.current === recording.id) closePlayback();
        setNotice('Gravação arquivada.');
      } else if (metadata) {
        const updated = await api.ministryAudio.update(ministryId, recording.id, metadata, signal);
        signal.throwIfAborted();
        setPlayback((current) => current?.recording.id === updated.id ? { ...current, recording: updated } : current);
        setNotice('Metadados atualizados.');
      }
      setEdit(null);
      await loadRecordings(listedQuery.current);
    } catch (reason) {
      if (!signal.aborted) setMutationError(getFriendlyErrorMessage(reason));
    } finally {
      mutatingRef.current = false;
      if (!signal.aborted) {
        setArchive(null);
        setMutating(false);
      }
    }
  }

  return (
    <section aria-labelledby="ministry-audio-heading" className="mx-auto grid max-w-5xl min-w-0 gap-4">
      <header className="grid gap-2">
        <button type="button" className="btn btn-secondary min-h-[44px] justify-self-start" onClick={onBack}>{backLabel}</button>
        <h2 className="text-2xl font-bold" id="ministry-audio-heading">Biblioteca Ministerial</h2>
        <p className="text-[var(--text-secondary)]">Gravações de {ministryName}</p>
      </header>

      <div className={AUDIO_ACTIONS}>
        <form className={`${AUDIO_ACTIONS} min-w-0 flex-1`} role="search" onSubmit={(event) => { event.preventDefault(); void loadRecordings(search.trim()); }}>
          <input className={`${AUDIO_FORM_INPUT} flex-1`} type="search" aria-label="Buscar gravações" placeholder="Título, artista ou versão" maxLength={160} value={search} onChange={(event) => setSearch(event.target.value)} />
          <button className="btn btn-secondary min-h-[44px]" type="submit">Buscar</button>
        </form>
        {isAdmin && !showPublisher && !showSeparation && (
          <>
            <button className="btn btn-primary min-h-[44px]" type="button" onClick={() => { setNotice(null); setFlowScope(scope); setShowPublisher(true); }}>Nova gravação</button>
            {import.meta.env.VITE_MINISTRY_AUDIO_LOCAL_SEPARATION === 'true' && (
              <button className="btn btn-secondary min-h-[44px]" type="button" onClick={() => { setNotice(null); setFlowScope(scope); setShowSeparation(true); }}>Separar uma música localmente</button>
            )}
          </>
        )}
      </div>

      {isAdmin && flowLive && showSeparation && LocalSeparation && (
        <Suspense fallback={<p role="status">Carregando a separação local…</p>}>
          <LocalSeparation key={scope}
            onClose={() => setShowSeparation(false)}
            onPrepare={(prepared) => { draftRef.current?.dispose(); draftRef.current = prepared; setDraft(prepared); setShowSeparation(false); setShowPublisher(true); }}
          />
        </Suspense>
      )}
      {isAdmin && flowLive && showPublisher && (draft ? (
        <MinistryAudioPublicationForm key={scope} ministryId={ministryId} userId={userId} draft={draft} onCancel={closePublisher} onPublished={finishPublication} />
      ) : (
        <MinistryAudioMultitrackForm key={scope} ministryId={ministryId} userId={userId} onCancel={closePublisher} onPublished={finishPublication} />
      ))}
      {notice && <p role="status">{notice}</p>}
      {mutationError && <p role="alert">{mutationError}</p>}

      {playback && (
        <section className={AUDIO_CARD} aria-label="Reprodução da gravação">
          <div className={`${AUDIO_ACTIONS} justify-between`}>
            <h3 className="font-semibold">{playback.recording.title} · {playback.recording.version}</h3>
            <button type="button" className="btn btn-secondary min-h-[44px]" onClick={closePlayback}>Fechar mixer</button>
          </div>
          {fullDecodeOnly.current.has(playback.recording.id) && (
            <p className="text-sm text-[var(--text-secondary)]" role="status" data-testid="ministry-audio-fallback-notice">
              O player rápido falhou neste navegador. Usando o player compatível, que demora mais para abrir.
              {playback.state === 'loading' && pendingResume.current && pendingResume.current.resume.frame > 0
                && ' A música continua de onde parou.'}
            </p>
          )}
          {playback.state === 'loading' && <p role="status">Carregando as faixas…</p>}
          {playback.state === 'error' && (
            <div className={AUDIO_ACTIONS} role="alert">
              <span>{playback.error}</span>
              <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => void openPlayback(playback.recording)}>Tentar reprodução novamente</button>
            </div>
          )}
          {playback.state === 'ready' && (
            <SixStemMixerPanel
              playbackOnly stems={playback.stems} metadata={playback.metadata}
              createController={playback.streaming
                ? () => createStreamingLibraryMixer((resume) => {
                  fullDecodeOnly.current.add(playback.recording.id);
                  pendingResume.current = { recordingId: playback.recording.id, resume };
                })
                : createLibraryMixer}
              resume={playback.streaming ? null : playback.resume}
              onResumed={() => { pendingResume.current = null; }}
              onInputsCaptured={(stems) => setPlayback((current) => current?.state === 'ready' && current.stems === stems
                ? { ...current, stems: null } : current)}
              onPlaybackError={(error) => {
                // The full-decode player checks the files again, so a corrupt one is still refused there.
                if (playback.streaming && fullDecodeOnly.current.has(playback.recording.id)) {
                  void openPlayback(playback.recording);
                  return;
                }
                cancelPlayback(); // stops the downloads still in flight
                setPlayback((current) => current?.state === 'ready' && current.metadata === playback.metadata
                  ? { state: 'error', recording: current.recording, error } : current);
              }}
              onDisposed={closePlayback}
            />
          )}
        </section>
      )}

      {page.loading && <p role="status">Carregando gravações…</p>}
      {page.error && (
        <div className={AUDIO_ACTIONS} role="alert">
          <span>{page.error}</span>
          <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => void loadRecordings(page.query, page.nextCursor ?? undefined)}>Tentar novamente</button>
        </div>
      )}
      {!page.loading && !page.error && !page.items.length && <p>{page.nextCursor ? 'Nenhuma gravação nesta página.' : 'Nenhuma gravação encontrada.'}</p>}
      {page.items.length > 0 && (
        <ul className="grid gap-3" aria-label="Gravações do ministério">
          {page.items.map((recording) => (
            <li key={recording.id} className={AUDIO_CARD}>
              <div className="min-w-0 break-words">
                <h3 className="text-lg font-semibold">{recording.title}</h3>
                <p className="text-sm text-[var(--text-secondary)]">{[recording.artist, recording.version].filter(Boolean).join(' · ')}</p>
              </div>
              <div className={AUDIO_ACTIONS}>
                <button className="btn btn-primary min-h-[44px]" type="button" onClick={() => { pendingResume.current = null; void openPlayback(recording); }}>Abrir mixer</button>
                {isAdmin && (
                  <>
                    <button className="btn btn-secondary min-h-[44px]" type="button" disabled={mutating} onClick={() => { setMutationError(null); setEdit({ recording, metadata: trimAudioMetadata(recording) }); }}>Editar metadados</button>
                    <button className="btn btn-secondary min-h-[44px]" type="button" onClick={() => setLinking({ scope, id: recording.id })}>Vincular a uma música</button>
                    <button className="btn btn-secondary min-h-[44px]" type="button" disabled={mutating} onClick={() => { setMutationError(null); setArchive(recording); }}>Arquivar gravação</button>
                  </>
                )}
              </div>
              {isAdmin && linking?.scope === scope && linking.id === recording.id && (
                <MinistryAudioSongLink key={`${scope}:${recording.id}`} ministryId={ministryId} recordingId={recording.id} onClose={() => setLinking(null)} />
              )}
              {isAdmin && edit?.recording.id === recording.id && (
                <form className="grid gap-3" onSubmit={(event) => void updateRecording('edit', event)} aria-label="Editar metadados">
                  <fieldset disabled={mutating}><AudioMetadataFields value={edit.metadata} onChange={(metadata) => setEdit({ recording, metadata })} /></fieldset>
                  <div className={AUDIO_ACTIONS}>
                    <button className="btn btn-primary min-h-[44px]" type="submit" disabled={mutating}>Salvar metadados</button>
                    <button className="btn btn-secondary min-h-[44px]" type="button" disabled={mutating} onClick={() => { setEdit(null); setMutationError(null); }}>Cancelar edição</button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {page.nextCursor && !page.error && (
        <button type="button" className="btn btn-secondary min-h-[44px] justify-self-start" disabled={page.loading} onClick={() => void loadRecordings(page.query, page.nextCursor ?? undefined)}>Carregar mais</button>
      )}
      {isAdmin && archive && <ConfirmDialog isOpen title="Arquivar gravação" message={`Arquivar “${archive.title}” e encerrar o acesso às faixas da biblioteca?`} confirmLabel="Confirmar arquivamento" busy={mutating} onConfirm={() => updateRecording('archive')} onCancel={() => setArchive(null)} />}
    </section>
  );
}
