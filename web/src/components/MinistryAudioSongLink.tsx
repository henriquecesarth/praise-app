import { useEffect, useState, type FormEvent } from 'react';
import { api, getFriendlyErrorMessage } from '../api';
import type { MinistryAudioSongLink as Link } from '../audio/ministry-audio-contract';
import type { Song } from '../types';
import { AUDIO_ACTIONS, AUDIO_FORM_FIELD, AUDIO_FORM_INPUT, useAudioRequest } from './ministry-audio-form';

type Current = { link: Link; title: string; versionName: string };

/** Admin panel of one library recording: which song (and, optionally, version) it belongs to. */
export function MinistryAudioSongLink({ ministryId, recordingId, onClose }: {
  ministryId: string;
  recordingId: string;
  onClose: () => void;
}) {
  const [current, setCurrent] = useState<Current | null>(null);
  const [search, setSearch] = useState('');
  const [songs, setSongs] = useState<Song[] | null>(null);
  const [songId, setSongId] = useState('');
  const [versionId, setVersionId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const { start: startRead, cancel: cancelRead } = useAudioRequest();
  const { start: startSearch } = useAudioRequest();
  const { start: startWrite } = useAudioRequest();

  async function describe(link: Link): Promise<Current> {
    if (!link.songId) return { link, title: '', versionName: '' };
    try {
      const song = await api.getSongById(link.songId, ministryId);
      const version = song.versions?.find(({ id }) => id === link.versionId);
      return { link, title: song.title, versionName: link.versionId ? version?.name ?? 'versão removida ou original' : 'todas as versões' };
    } catch {
      return { link, title: 'música indisponível', versionName: link.versionId ? 'uma versão' : 'todas as versões' };
    }
  }

  useEffect(() => {
    const { signal } = startRead();
    void (async () => {
      try {
        const next = await describe(await api.ministryAudio.getSongLink(ministryId, recordingId, signal));
        if (!signal.aborted) setCurrent(next);
      } catch (reason) {
        if (!signal.aborted) setError(getFriendlyErrorMessage(reason));
      }
    })();
  }, [ministryId, recordingId, startRead]);

  async function findSongs(query: string) {
    const { signal } = startSearch();
    setError(null);
    try {
      const response = await api.getSongs(ministryId, { search: query || undefined, limit: 20 }, signal);
      if (signal.aborted) return;
      setSongs(response.songs);
      setSongId('');
      setVersionId('');
    } catch (reason) {
      if (!signal.aborted) setError(getFriendlyErrorMessage(reason));
    }
  }

  useEffect(() => { void findSongs(''); }, [ministryId]);

  async function write(link: { songId: string; versionId?: string } | null, event?: FormEvent) {
    event?.preventDefault();
    if (busy || (link && !link.songId)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    cancelRead(); // a slow first read must not overwrite what is being saved
    const { signal } = startWrite();
    try {
      const saved = link
        ? await api.ministryAudio.setSongLink(ministryId, recordingId, link, signal)
        : await api.ministryAudio.removeSongLink(ministryId, recordingId, signal);
      const next = await describe(saved);
      if (signal.aborted) return;
      setCurrent(next);
      setNotice(link ? 'Vínculo salvo.' : 'Vínculo removido.');
    } catch (reason) {
      if (signal.aborted) return;
      setError(getFriendlyErrorMessage(reason));
      // The first read was aborted by this write: ask again, or the panel never learns the current link.
      if (!current) {
        try {
          const read = await describe(await api.ministryAudio.getSongLink(ministryId, recordingId, signal));
          if (!signal.aborted) setCurrent(read);
        } catch {
          // The write error already on screen is the one that matters.
        }
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const selected = songs?.find(({ id }) => id === songId);

  return (
    <div className="grid min-w-0 gap-3" role="group" aria-label="Vínculo com música">
      <p className="break-words text-sm" data-testid="audio-song-link-current">
        {!current ? 'Consultando o vínculo…'
          : !current.link.songId ? 'Sem música vinculada.'
            : `Vinculada a ${current.title}${current.versionName ? ` (${current.versionName})` : ''}.`}
      </p>
      <form className={AUDIO_ACTIONS} role="search" onSubmit={(event) => { event.preventDefault(); void findSongs(search.trim()); }}>
        <input className={`${AUDIO_FORM_INPUT} flex-1`} type="search" aria-label="Buscar música" placeholder="Nome da música" maxLength={160} value={search} onChange={(event) => setSearch(event.target.value)} />
        <button className="btn btn-secondary min-h-[44px]" type="submit">Buscar música</button>
      </form>
      <form className="grid gap-3" onSubmit={(event) => void write({ songId, ...(versionId ? { versionId } : {}) }, event)}>
        <label className={AUDIO_FORM_FIELD}>
          Música
          <select className={AUDIO_FORM_INPUT} required value={songId} disabled={busy} onChange={(event) => { setSongId(event.target.value); setVersionId(''); }}>
            <option value="">{songs === null ? 'Carregando músicas…' : songs.length ? 'Escolha a música' : 'Nenhuma música encontrada'}</option>
            {songs?.map((song) => <option key={song.id} value={song.id}>{[song.title, song.artist].filter(Boolean).join(' · ')}</option>)}
          </select>
        </label>
        {selected && (selected.versions?.filter((version) => version.id).length ?? 0) > 1 && (
          <label className={AUDIO_FORM_FIELD}>
            Versão
            <select className={AUDIO_FORM_INPUT} value={versionId} disabled={busy} onChange={(event) => setVersionId(event.target.value)}>
              <option value="">Todas as versões</option>
              {selected.versions.filter((version) => version.id).map((version) => <option key={version.id} value={version.id}>{version.name}</option>)}
            </select>
          </label>
        )}
        <div className={AUDIO_ACTIONS}>
          <button className="btn btn-primary min-h-[44px]" type="submit" disabled={busy || !songId}>Salvar vínculo</button>
          {current?.link.songId && <button className="btn btn-secondary min-h-[44px]" type="button" disabled={busy} onClick={() => void write(null)}>Desvincular</button>}
          <button className="btn btn-secondary min-h-[44px]" type="button" disabled={busy} onClick={onClose}>Fechar vínculo</button>
        </div>
      </form>
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}
