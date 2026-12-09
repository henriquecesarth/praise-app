import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, ChevronLeft, GripVertical } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api';
import {
  MAX_MINISTRY_TRACKS,
  MAX_MINISTRY_TRACK_NAME_LENGTH,
  MIN_MINISTRY_TRACKS,
  type MinistryAudioMetadata,
  type MinistryAudioTrackReservation,
} from '../audio/ministry-audio-contract';
import { describeMultitrackFiles, inspectTrackFile, summarizeTracks, type TrackFileInfo } from '../audio/multitrack-files';
import { TRACK_NAME_SUGGESTIONS, suggestTrackName, trackInstrument, uniqueTrackName } from '../audio/multitrack-names';
import { AudioMetadataFields, clearPublicationKey, getPublicationKey, publicationStorageKey, trimAudioMetadata, useAudioRequest } from './ministry-audio-form';
import '../styles/home-schedules.css';
import '../styles/ministry-audio.css';

interface TrackEntry {
  key: number;
  file: File;
  name: string;
}

type TrackSendStatus = 'pending' | 'sending' | 'done' | 'failed';
const SEND_LABEL: Record<TrackSendStatus, string> = { pending: 'Aguardando', sending: 'Enviando…', done: 'Enviada', failed: 'Falhou' };
interface TrackSend { id: string; name: string; status: TrackSendStatus }

interface PublicationAttempt {
  input: MinistryAudioTrackReservation;
  files: Map<string, File>;
  uploadId?: string;
}

/** Publication of a multitrack that is already separated: 2 to 10 files, sent exactly as chosen. */
export function MinistryAudioMultitrackForm({ ministryId, userId, song, onCancel, onPublished }: {
  ministryId: string;
  userId: string;
  /** Set when the import starts from a song: the recording is published already linked to it. */
  song?: { id: string; title: string; artist: string; version: { id: string; name: string }; multipleVersions: boolean };
  onCancel: () => void;
  onPublished: () => void;
}) {
  const storageKey = publicationStorageKey(userId, ministryId);
  const [metadata, setMetadata] = useState<MinistryAudioMetadata>(() => ({
    title: song?.title.slice(0, 160) ?? '', artist: song?.artist.slice(0, 160) ?? '', version: song?.version.name.slice(0, 120) ?? '',
  }));
  // A legacy version without an id cannot be named in a link: the recording then covers the whole song.
  const versionChoice = Boolean(song?.multipleVersions && song.version.id);
  const [wholeSong, setWholeSong] = useState(!versionChoice);
  const [tracks, setTracks] = useState<TrackEntry[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [ended, setEnded] = useState(false);
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const [sends, setSends] = useState<TrackSend[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<ReturnType<typeof summarizeTracks>>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const dragged = useRef<number | null>(null);
  const inspected = useRef(new Map<File, Promise<TrackFileInfo | null>>());
  const nextKey = useRef(0);
  const inFlight = useRef(false);
  const runId = useRef(0);
  const attempt = useRef<PublicationAttempt | null>(null);
  const { start, cancel } = useAudioRequest();

  function markSend(id: string, status: TrackSendStatus, run: number) {
    // A cancelled run finishing late must not overwrite the status shown for a newer one.
    if (runId.current !== run) return;
    setSends((list) => list.map((item) => (item.id === id ? { ...item, status } : item)));
  }

  // Leaving the page while tracks are going up would drop the transfer in progress.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  // The picker filters by extension; a drop does not, so anything else is refused here with a clear message.
  function dropFiles(dropped: readonly File[]) {
    const audio = dropped.filter((file) => /\.(mp3|wav)$/i.test(file.name));
    if (audio.length === 0) {
      setError('Solte apenas arquivos MP3 ou WAV.');
      return;
    }
    addFiles(audio);
    if (audio.length < dropped.length) setError('Arquivos que não são MP3 ou WAV foram ignorados.');
  }

  function addFiles(selected: readonly File[]) {
    setError(null);
    if (tracks.length + selected.length > MAX_MINISTRY_TRACKS) {
      setError(`Uma gravação aceita no máximo ${MAX_MINISTRY_TRACKS} faixas.`);
      return;
    }
    const next = [...tracks];
    // The picker order depends on the system; sorting by file name keeps a retry after a reload identical.
    for (const file of [...selected].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true }))) {
      nextKey.current += 1;
      next.push({ key: nextKey.current, file, name: uniqueTrackName(suggestTrackName(file.name), next.map((track) => track.name)) });
    }
    setTracks(next);
  }

  function moveTrack(from: number, to: number) {
    const next = [...tracks];
    next.splice(to, 0, ...next.splice(from, 1));
    setTracks(next);
  }

  function dropOn(index: number) {
    const from = tracks.findIndex((track) => track.key === dragged.current);
    dragged.current = null;
    setDropTarget(null);
    if (from >= 0 && from !== index && !busy && !locked) moveTrack(from, index);
  }

  // The preview line depends on which files are chosen, not on their order or names.
  const fileSet = tracks.map((track) => track.key).sort((a, b) => a - b).join(',');
  useEffect(() => {
    let live = true;
    setSummary(null);
    void (async () => {
      const infos = [];
      for (const { file } of tracks) {
        let info = inspected.current.get(file);
        if (!info) {
          info = inspectTrackFile(file);
          inspected.current.set(file, info);
        }
        infos.push(await info);
        if (!live) return;
      }
      setSummary(summarizeTracks(infos));
    })();
    return () => { live = false; };
  }, [fileSet]); // eslint-disable-line react-hooks/exhaustive-deps

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!confirmed || inFlight.current) return;
    inFlight.current = true;
    const myRun = runId.current + 1;
    runId.current = myRun;
    const { signal } = start();
    setBusy(true);
    setError(null);

    try {
      if (!attempt.current) {
        const trimmed = trimAudioMetadata(metadata);
        if (!trimmed.title || !trimmed.version) throw new Error('Informe título e versão.');
        const stems = await describeMultitrackFiles(tracks, signal);
        const link = song ? { songId: song.id, ...(wholeSong ? {} : { versionId: song.version.id }) } : {};
        const input = { schemaVersion: 3 as const, ...trimmed, stems, ...link };
        const idempotencyKey = await getPublicationKey(storageKey, input, signal);
        signal.throwIfAborted();
        attempt.current = {
          input: { ...input, idempotencyKey, confirmed: true },
          files: new Map(stems.map((stem, index) => [stem.id, tracks[index]!.file])),
        };
        setLocked(true);
      }

      const current = attempt.current;
      let upload = current.uploadId
        ? await api.ministryAudio.getUpload(ministryId, current.uploadId, signal)
        : await api.ministryAudio.reserve(ministryId, current.input, signal);
      signal.throwIfAborted();
      current.uploadId = upload.id;
      if (upload.status === 'published') {
        clearPublicationKey(storageKey, current.input.idempotencyKey);
        onPublished();
        return;
      }
      if (upload.status !== 'uploading') {
        clearPublicationKey(storageKey, current.input.idempotencyKey);
        setEnded(true);
        throw new Error('Este envio foi encerrado. Feche o formulário e inicie uma nova publicação.');
      }
      // Imported tracks are only accepted through the direct transfer.
      if (upload.transfer !== 'direct') throw new Error('Este servidor não aceita o envio de multitracks.');

      const total = current.input.stems.length;
      setProgress({ sent: upload.uploadedStemIds.length, total });
      const alreadySent = upload.uploadedStemIds;
      setSends(current.input.stems.map(({ id, name }) => ({ id, name, status: alreadySent.includes(id) ? 'done' : 'pending' })));
      for (const { id, name } of current.input.stems) {
        if (upload.uploadedStemIds.includes(id)) continue;
        const file = current.files.get(id);
        if (!file) throw new Error(`Selecione o arquivo da faixa ${name}.`);
        markSend(id, 'sending', myRun);
        try {
          upload = await api.ministryAudio.uploadDirectStem(ministryId, current.uploadId, id, file, signal);
          signal.throwIfAborted();
        } catch (failure) {
          markSend(id, signal.aborted ? 'pending' : 'failed', myRun);
          throw failure;
        }
        markSend(id, 'done', myRun);
        setProgress({ sent: upload.uploadedStemIds.length, total });
      }
      await api.ministryAudio.finalize(ministryId, current.uploadId, signal);
      signal.throwIfAborted();
      clearPublicationKey(storageKey, current.input.idempotencyKey);
      onPublished();
    } catch (reason) {
      if (!signal.aborted) setError(getFriendlyErrorMessage(reason));
    } finally {
      // A cancelled run has already released the form; it must not touch a newer run's state.
      if (runId.current === myRun) {
        inFlight.current = false;
        if (!signal.aborted) setBusy(false);
      }
    }
  }

  function cancelUpload() {
    cancel();
    runId.current += 1;
    inFlight.current = false;
    setBusy(false);
    setError(locked ? 'Envio cancelado. Use “Retomar publicação” para continuar com os mesmos arquivos.' : 'Envio cancelado. Nada foi publicado.');
  }

  const totalMiB = (tracks.reduce((sum, track) => sum + track.file.size, 0) / (1024 * 1024)).toFixed(1);
  const scopeLabel = !song ? '' : !versionChoice ? song.version.name : wholeSong ? 'música inteira' : `versão ${song.version.name}`;

  return (
    <form className="lv-import" onSubmit={publish} aria-label="Publicar multitrack">
      {song && (
        <div className="lv-import__back">
          <button type="button" className="lv-btn lv-btn--ghost lv-btn--icon" aria-label="Voltar" disabled={busy} onClick={onCancel}>
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          Biblioteca Ministerial
        </div>
      )}
      <div>
        <h3 className="lv-import__title">Importar multitrack</h3>
        {song && (
          <p className="lv-import__subtitle" data-testid="audio-multitrack-song">
            {[song.title, scopeLabel].filter(Boolean).join(' · ')}
          </p>
        )}
      </div>
      <fieldset disabled={busy || locked} className="lv-import__fields">
        {song && versionChoice && (
          <div className="lv-import__scope" role="radiogroup" aria-label="Alcance do vínculo">
            <label className="lv-import__check">
              <input type="radio" name="audio-link-scope" checked={!wholeSong} onChange={() => setWholeSong(false)} />
              Somente a versão {song.version.name}
            </label>
            <label className="lv-import__check">
              <input type="radio" name="audio-link-scope" checked={wholeSong} onChange={() => setWholeSong(true)} />
              Música inteira (todas as versões)
            </label>
          </div>
        )}
        <AudioMetadataFields value={metadata} onChange={setMetadata} />
        {summary && (
          <div className="lv-import__summary" role="status" data-testid="audio-multitrack-summary">
            <Check size={18} aria-hidden="true" />
            <span>{summary.count} faixas {summary.format} · {summary.duration} · mesma duração</span>
            <strong>{totalMiB} MiB</strong>
          </div>
        )}
        <datalist id="audio-track-names">
          {TRACK_NAME_SUGGESTIONS.map((name) => <option key={name} value={name} />)}
        </datalist>
        {tracks.length > 0 && (
          <ol className="lv-import__tracks" aria-label="Faixas da gravação">
            {tracks.map((track, index) => (
              <li
                key={track.key}
                className={`lv-import__track${dropTarget === track.key ? ' lv-import__track--target' : ''}`}
                onDragOver={(event) => {
                  if (dragged.current === null || busy || locked) return;
                  event.preventDefault();
                  setDropTarget(track.key);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  dropOn(index);
                }}
              >
                <span className="lv-import__dot" data-instrument={trackInstrument(track.name)} aria-hidden="true" />
                <div className="lv-import__name">
                  <input
                    required list="audio-track-names" maxLength={MAX_MINISTRY_TRACK_NAME_LENGTH}
                    aria-label={`Nome da faixa ${index + 1}`} data-testid={`audio-track-name-${index}`} value={track.name}
                    onChange={(event) => setTracks(tracks.map((item) => item.key === track.key ? { ...item, name: event.target.value } : item))}
                  />
                  <span className="lv-import__file">{track.file.name} · {(track.file.size / (1024 * 1024)).toFixed(1)} MiB</span>
                </div>
                {/* Pointer shortcut only: keyboard and screen reader use Subir and Descer. */}
                <span
                  className="lv-import__handle" aria-hidden="true" title="Arraste para reordenar"
                  data-testid={`audio-track-handle-${index}`}
                  draggable={!busy && !locked}
                  onDragStart={(event) => {
                    dragged.current = track.key;
                    // A private type: dropping on a text field must not paste anything into it.
                    event.dataTransfer?.setData('application/x-louvaio-track', String(track.key));
                  }}
                  onDragEnd={() => { dragged.current = null; setDropTarget(null); }}
                >
                  <GripVertical size={18} />
                </span>
                <div className="lv-import__track-actions">
                  <button type="button" className="lv-btn lv-btn--ghost" aria-label={`Subir faixa ${index + 1}`} disabled={index === 0} onClick={() => moveTrack(index, index - 1)}>Subir</button>
                  <button type="button" className="lv-btn lv-btn--ghost" aria-label={`Descer faixa ${index + 1}`} disabled={index === tracks.length - 1} onClick={() => moveTrack(index, index + 1)}>Descer</button>
                  <button type="button" className="lv-btn lv-btn--ghost" aria-label={`Remover faixa ${index + 1}`} onClick={() => setTracks(tracks.filter((item) => item.key !== track.key))}>Remover</button>
                </div>
              </li>
            ))}
          </ol>
        )}
        <label
          className={`lv-import__add${fileOver ? ' lv-import__add--over' : ''}`} data-testid="audio-multitrack-dropzone"
          onDragOver={(event) => {
            if (!event.dataTransfer?.types.includes('Files')) return;
            // Always claim a file drag: unclaimed, the browser would open the file and replace the page mid-upload.
            event.preventDefault();
            if (busy || locked) { event.dataTransfer.dropEffect = 'none'; return; }
            setFileOver(true);
          }}
          onDragLeave={() => setFileOver(false)}
          onDrop={(event) => {
            setFileOver(false);
            if (!event.dataTransfer?.files.length) return;
            event.preventDefault();
            if (busy || locked) return;
            dropFiles(Array.from(event.dataTransfer.files));
          }}
        >
          + Adicionar faixas (até {MAX_MINISTRY_TRACKS}) ou arraste os arquivos até aqui
          <input
            type="file" multiple accept=".mp3,.wav,audio/mpeg,audio/wav,audio/x-wav" className="sr-only"
            data-testid="audio-multitrack-files"
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
          />
        </label>
        <p className="lv-import__hint">
          Escolha de {MIN_MINISTRY_TRACKS} a {MAX_MINISTRY_TRACKS} arquivos MP3 (preferido) ou WAV de 16 bits em estéreo, todos no mesmo formato e na mesma taxa de amostragem, com a mesma duração e até 10 minutos. Os arquivos são publicados como estão.
        </p>
      </fieldset>
      <label className="lv-import__check">
        <input type="checkbox" required disabled={busy || locked} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        Confirmo a publicação destas faixas no ministério
      </label>
      <div className="lv-import__footer">
        {busy && <p role="status">{progress === null ? 'Validando arquivos e preparando o envio…' : `Faixas enviadas: ${progress.sent} de ${progress.total}`}</p>}
        {(busy || locked) && sends.length > 0 && (
          <ul className="lv-import__sends" aria-label="Envio por faixa" data-testid="audio-multitrack-sends">
            {sends.map((item) => (
              <li key={item.id} className={`lv-import__send lv-import__send--${item.status}`} data-status={item.status}>
                <span>{item.name}</span>
                <span>{SEND_LABEL[item.status]}</span>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <div className="lv-import__error" role="alert">
            <p>{error}</p>
            {locked && !ended && <p>Se atualizar esta página, selecione os mesmos arquivos e informe os mesmos dados para retomar o envio.</p>}
          </div>
        )}
        {!ended && (
          <button type="submit" className="lv-btn lv-import__publish" disabled={!confirmed || busy}>
            {locked && error ? 'Retomar publicação' : 'Publicar para o ministério'}
          </button>
        )}
        {busy && <button type="button" className="lv-btn" onClick={cancelUpload}>Cancelar envio</button>}
      </div>
      <button type="button" className="lv-btn lv-btn--ghost" disabled={busy} onClick={onCancel}>Fechar formulário</button>
    </form>
  );
}
