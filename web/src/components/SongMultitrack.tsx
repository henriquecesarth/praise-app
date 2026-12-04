import { useCallback, useEffect, useState } from 'react';
import { api, getFriendlyErrorMessage } from '../api';
import type { MinistryAudioRecord } from '../audio/ministry-audio-contract';
import { readLastMultitrack, saveLastMultitrack } from '../utils/last-multitrack';
import { MinistryAudioMultitrackForm } from './MinistryAudioMultitrackForm';
import { AUDIO_ACTIONS, AUDIO_CARD, useAudioRequest } from './ministry-audio-form';

// A song rarely has more than a handful of multitracks; this only bounds a runaway cursor.
const MAX_PAGES = 5;

export interface SongMultitrackProps {
  ministryId: string;
  userId: string;
  isAdmin: boolean;
  song: { id: string; title: string; artist: string };
  version: { id: string; name: string };
  multipleVersions: boolean;
  onOpen: (recording: MinistryAudioRecord) => void;
  /** When given, a second button opens the last chosen (or first) multitrack straight in full screen. */
  onFullscreen?: (recording: MinistryAudioRecord) => void;
}

interface Loaded {
  scope: string;
  /** The version's own recordings first, then those of the whole song. */
  items: { recording: MinistryAudioRecord; wholeSong: boolean }[];
  error: string | null;
}

/** The multitracks linked to the song on screen, and the admin's import from the song itself. */
export default function SongMultitrack({ ministryId, userId, isAdmin, song, version, multipleVersions, onOpen, onFullscreen }: SongMultitrackProps) {
  const scope = JSON.stringify([ministryId, userId, song.id, version.id]);
  const [loaded, setLoaded] = useState<Loaded>({ scope, items: [], error: null });
  const [choosing, setChoosing] = useState<string | null>(null);
  // The import keeps the version it was opened on, even if the screen moves to another one meanwhile.
  const [importing, setImporting] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { start } = useAudioRequest();
  // Asking again goes through the effect, so a publication that ends after the version changed reloads the one on screen.
  const [reload, setReload] = useState(0);
  const askAgain = () => setReload((count) => count + 1);

  const load = useCallback(async () => {
    const { signal } = start();
    // Without a version the answer is the whole-song set.
    async function listed(versionId: string | undefined) {
      const items: MinistryAudioRecord[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const response = await api.ministryAudio.list(ministryId, { songId: song.id, versionId, cursor, limit: 30 }, signal);
        signal.throwIfAborted();
        items.push(...response.items);
        cursor = response.nextCursor ?? undefined;
        if (!cursor) break;
      }
      return items.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { numeric: true }) || a.id.localeCompare(b.id));
    }
    try {
      const own = version.id ? await listed(version.id) : [];
      const whole = await listed(undefined);
      setLoaded({
        scope, error: null,
        // A relink between the two questions could return the same recording in both.
        items: [...own.map((recording) => ({ recording, wholeSong: false })),
          ...whole.filter((recording) => !own.some(({ id }) => id === recording.id)).map((recording) => ({ recording, wholeSong: true }))],
      });
    } catch (reason) {
      if (!signal.aborted) setLoaded({ scope, items: [], error: getFriendlyErrorMessage(reason) });
    }
  }, [ministryId, song.id, version.id, scope, start]);

  useEffect(() => { void load(); }, [load, reload]);

  // Decided during render: another song, version, ministry or user never shows the previous answer.
  const current = loaded.scope === scope ? loaded : null;
  const items = current?.items ?? [];
  const listOpen = choosing === scope && items.length > 1;
  const lastChoice = listOpen ? readLastMultitrack(scope) : null;

  function open(recording: MinistryAudioRecord) {
    saveLastMultitrack(scope, recording.id);
    onOpen(recording);
  }

  function fullscreen() {
    const last = readLastMultitrack(scope);
    const { recording } = items.find((item) => item.recording.id === last) ?? items[0]!;
    saveLastMultitrack(scope, recording.id);
    onFullscreen!(recording);
  }

  if (!isAdmin && !items.length && !current?.error) return null;

  return (
    <section className="my-3 grid min-w-0 gap-3 no-print" aria-label="Multitrack da música" data-testid="song-multitrack">
      <div className={AUDIO_ACTIONS}>
        {items.length > 0 && (
          <button
            type="button" className="btn btn-primary min-h-[52px] flex-1" aria-expanded={items.length > 1 ? listOpen : undefined}
            onClick={() => { if (items.length === 1) open(items[0]!.recording); else setChoosing(listOpen ? null : scope); }}
          >
            Ensaiar com multitrack
          </button>
        )}
        {items.length > 0 && onFullscreen && (
          <button type="button" className="btn btn-secondary min-h-[52px]" onClick={fullscreen}>Tela cheia</button>
        )}
        {isAdmin && !importing && (
          <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => { setNotice(null); setImporting(version); }}>
            Importar multitrack
          </button>
        )}
      </div>

      {listOpen && (
        <ul className="grid gap-2" aria-label="Multitracks da música">
          {items.map(({ recording, wholeSong }) => (
            <li key={recording.id}>
              <button type="button" className={`${AUDIO_CARD} w-full text-left min-h-[52px]`} autoFocus={recording.id === lastChoice} onClick={() => open(recording)}>
                <span className="block break-words font-semibold">{recording.title}</span>
                <span className="block text-sm text-[var(--text-secondary)]">
                  {[recording.artist, recording.version, wholeSong && 'Música inteira'].filter(Boolean).join(' · ')}
                  {recording.id === lastChoice && ' · Última escolha'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {current?.error && (
        <div className={AUDIO_ACTIONS} role="alert">
          <span>Não foi possível consultar as multitracks. {current.error}</span>
          <button type="button" className="btn btn-secondary min-h-[44px]" onClick={askAgain}>Tentar novamente</button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}

      {isAdmin && importing && (
        <MinistryAudioMultitrackForm
          ministryId={ministryId} userId={userId}
          song={{ ...song, version: importing, multipleVersions }}
          onCancel={() => setImporting(null)}
          onPublished={() => { setImporting(null); setNotice('Multitrack publicada nesta música.'); askAgain(); }}
        />
      )}
    </section>
  );
}
