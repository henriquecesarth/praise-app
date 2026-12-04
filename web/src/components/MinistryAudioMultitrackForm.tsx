import { useRef, useState, type FormEvent } from 'react';
import { api, getFriendlyErrorMessage } from '../api';
import {
  MAX_MINISTRY_TRACKS,
  MAX_MINISTRY_TRACK_NAME_LENGTH,
  MIN_MINISTRY_TRACKS,
  type MinistryAudioMetadata,
  type MinistryAudioTrackReservation,
} from '../audio/ministry-audio-contract';
import { describeMultitrackFiles } from '../audio/multitrack-files';
import { TRACK_NAME_SUGGESTIONS, suggestTrackName, uniqueTrackName } from '../audio/multitrack-names';
import { AUDIO_ACTIONS, AUDIO_CARD, AUDIO_FORM_FIELD, AUDIO_FORM_INPUT, AudioMetadataFields, clearPublicationKey, getPublicationKey, publicationStorageKey, trimAudioMetadata, useAudioRequest } from './ministry-audio-form';

interface TrackEntry {
  key: number;
  file: File;
  name: string;
}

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
  const [error, setError] = useState<string | null>(null);
  const nextKey = useRef(0);
  const inFlight = useRef(false);
  const runId = useRef(0);
  const attempt = useRef<PublicationAttempt | null>(null);
  const { start, cancel } = useAudioRequest();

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

  function moveTrack(index: number, offset: -1 | 1) {
    const next = [...tracks];
    [next[index], next[index + offset]] = [next[index + offset]!, next[index]!];
    setTracks(next);
  }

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
      for (const { id, name } of current.input.stems) {
        if (upload.uploadedStemIds.includes(id)) continue;
        const file = current.files.get(id);
        if (!file) throw new Error(`Selecione o arquivo da faixa ${name}.`);
        upload = await api.ministryAudio.uploadDirectStem(ministryId, current.uploadId, id, file, signal);
        signal.throwIfAborted();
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

  return (
    <form className={AUDIO_CARD} onSubmit={publish} aria-label="Publicar multitrack">
      <h3 className="text-lg font-semibold">Nova gravação</h3>
      <fieldset disabled={busy || locked} className="grid min-w-0 gap-3">
        {song && (
          <p className="break-words text-sm" data-testid="audio-multitrack-song">Vinculada à música {song.title}.</p>
        )}
        {song && versionChoice && (
          <div className="grid" role="radiogroup" aria-label="Alcance do vínculo">
            <label className="flex min-h-[44px] items-center gap-2">
              <input type="radio" name="audio-link-scope" checked={!wholeSong} onChange={() => setWholeSong(false)} />
              Somente a versão {song.version.name}
            </label>
            <label className="flex min-h-[44px] items-center gap-2">
              <input type="radio" name="audio-link-scope" checked={wholeSong} onChange={() => setWholeSong(true)} />
              Música inteira (todas as versões)
            </label>
          </div>
        )}
        <AudioMetadataFields value={metadata} onChange={setMetadata} />
        <label className={AUDIO_FORM_FIELD}>
          Faixas já separadas
          <input
            type="file" multiple accept=".mp3,.wav,audio/mpeg,audio/wav,audio/x-wav" className={AUDIO_FORM_INPUT}
            data-testid="audio-multitrack-files"
            onChange={(event) => {
              addFiles(Array.from(event.target.files ?? []));
              event.target.value = '';
            }}
          />
        </label>
        <p className="text-sm text-[var(--text-secondary)]">
          Escolha de {MIN_MINISTRY_TRACKS} a {MAX_MINISTRY_TRACKS} arquivos MP3 (preferido) ou WAV de 16 bits em estéreo, todos no mesmo formato e na mesma taxa de amostragem, com a mesma duração e até 10 minutos. Os arquivos são publicados como estão.
        </p>
        <datalist id="audio-track-names">
          {TRACK_NAME_SUGGESTIONS.map((name) => <option key={name} value={name} />)}
        </datalist>
        {tracks.length > 0 && (
          <ol className="grid gap-3" aria-label="Faixas da gravação">
            {tracks.map((track, index) => (
              <li key={track.key} className="grid min-w-0 gap-1">
                <label className={AUDIO_FORM_FIELD}>
                  Nome da faixa {index + 1}
                  <input
                    className={AUDIO_FORM_INPUT} required list="audio-track-names" maxLength={MAX_MINISTRY_TRACK_NAME_LENGTH}
                    data-testid={`audio-track-name-${index}`} value={track.name}
                    onChange={(event) => setTracks(tracks.map((item) => item.key === track.key ? { ...item, name: event.target.value } : item))}
                  />
                </label>
                <div className={AUDIO_ACTIONS}>
                  <span className="min-w-0 flex-1 break-all text-sm text-[var(--text-secondary)]">{track.file.name} · {(track.file.size / (1024 * 1024)).toFixed(1)} MiB</span>
                  <button type="button" className="btn btn-secondary min-h-[44px]" aria-label={`Subir faixa ${index + 1}`} disabled={index === 0} onClick={() => moveTrack(index, -1)}>Subir</button>
                  <button type="button" className="btn btn-secondary min-h-[44px]" aria-label={`Descer faixa ${index + 1}`} disabled={index === tracks.length - 1} onClick={() => moveTrack(index, 1)}>Descer</button>
                  <button type="button" className="btn btn-secondary min-h-[44px]" aria-label={`Remover faixa ${index + 1}`} onClick={() => setTracks(tracks.filter((item) => item.key !== track.key))}>Remover</button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </fieldset>
      <label className="flex min-h-[44px] items-center gap-2">
        <input type="checkbox" required disabled={busy || locked} checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        Confirmo a publicação destas faixas no ministério
      </label>
      {busy && <p role="status">{progress === null ? 'Validando arquivos e preparando o envio…' : `Faixas enviadas: ${progress.sent} de ${progress.total}`}</p>}
      {error && (
        <div className="grid gap-1" role="alert">
          <p>{error}</p>
          {locked && !ended && <p>Se atualizar esta página, selecione os mesmos arquivos e informe os mesmos dados para retomar o envio.</p>}
        </div>
      )}
      <div className={AUDIO_ACTIONS}>
        {!ended && (
          <button type="submit" className="btn btn-primary min-h-[44px]" disabled={!confirmed || busy}>
            {locked && error ? 'Retomar publicação' : 'Publicar gravação'}
          </button>
        )}
        {busy && <button type="button" className="btn btn-secondary min-h-[44px]" onClick={cancelUpload}>Cancelar envio</button>}
        <button type="button" className="btn btn-secondary min-h-[44px]" disabled={busy} onClick={onCancel}>Fechar formulário</button>
      </div>
    </form>
  );
}
