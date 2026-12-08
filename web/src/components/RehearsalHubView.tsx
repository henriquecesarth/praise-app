import { useEffect, useState, type ReactNode } from 'react';
import { AudioLines, ChevronRight, SlidersVertical } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api';
import type { MinistryAudioSongList, MinistryAudioSongSummary } from '../audio/ministry-audio-contract';
import { MinistryAccountActions, MinistrySubHeader } from './MinistrySubHeader';
import { useAudioRequest } from './ministry-audio-form';
import '../styles/home-schedules.css';
import '../styles/ministry.css';

interface RehearsalHubViewProps {
  view: 'hub' | 'songs';
  ministryId: string | null;
  ministryName: string | null;
  headerActions: ReactNode;
  onOpenExercises: () => void;
  onOpenSongs: () => void;
  onOpenSong: (song: MinistryAudioSongSummary) => void;
  onBack: () => void;
}

function row(icon: ReactNode, title: string, meta: string, onClick: () => void) {
  return (
    <button type="button" className="lv-row" onClick={onClick}>
      <span className="ministry-row-icon" aria-hidden="true">{icon}</span>
      <span className="lv-row__text">
        <span className="lv-row__title">{title}</span>
        <span className="lv-row__meta">{meta}</span>
      </span>
      <ChevronRight size={18} className="ministry-chevron" aria-hidden="true" />
    </button>
  );
}

/** The "Ensaio" tab: vocal exercises, or the songs the ministry's admin gave a multitrack. */
export default function RehearsalHubView({
  view, ministryId, ministryName, headerActions, onOpenExercises, onOpenSongs, onOpenSong, onBack,
}: RehearsalHubViewProps) {
  if (view === 'hub') {
    return (
      <div className="lv-page lv-page--narrow ministry-screen">
        <header className="lv-head">
          <div className="lv-head__titles">
            {ministryName && <span className="lv-eyebrow">{ministryName}</span>}
            <h1 className="lv-title">Ensaio</h1>
          </div>
          <div className="lv-head__account">{headerActions}</div>
        </header>
        <ul className="lv-list">
          <li>{row(<AudioLines size={20} />, 'Exercícios vocais', 'Aquecimento vocal e treino guiado com piano', onOpenExercises)}</li>
          <li>{row(<SlidersVertical size={20} />, 'Músicas com multitrack', 'Ensaie com as faixas que o administrador importou', onOpenSongs)}</li>
        </ul>
      </div>
    );
  }
  return (
    <div className="lv-page lv-page--narrow ministry-screen">
      <MinistryAccountActions.Provider value={headerActions}>
        <MinistrySubHeader title="Músicas com multitrack" onBack={onBack} />
      </MinistryAccountActions.Provider>
      {ministryId
        ? <MultitrackSongList key={ministryId} ministryId={ministryId} onOpenSong={onOpenSong} />
        : <p className="lv-muted">Selecione um ministério para ver as músicas.</p>}
    </div>
  );
}

function MultitrackSongList({ ministryId, onOpenSong }: { ministryId: string; onOpenSong: RehearsalHubViewProps['onOpenSong'] }) {
  const [list, setList] = useState<MinistryAudioSongList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const { start } = useAudioRequest();

  useEffect(() => {
    const { signal } = start();
    setError(null);
    api.ministryAudio.listSongs(ministryId, signal).then(
      (response) => { if (!signal.aborted) setList(response); },
      (reason) => { if (!signal.aborted) setError(getFriendlyErrorMessage(reason)); },
    );
  }, [ministryId, reload, start]);

  if (error) {
    return (
      <div role="alert">
        <p className="lv-muted">Não foi possível carregar as músicas. {error}</p>
        <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => setReload((count) => count + 1)}>Tentar novamente</button>
      </div>
    );
  }
  if (!list) return <p className="lv-muted" role="status">Carregando músicas…</p>;
  if (!list.items.length) return <p className="lv-muted">Nenhuma música com multitrack ainda.</p>;
  return (
    <>
      <ul className="lv-list">
        {list.items.map((song) => (
          <li key={song.songId}>
            {row(
              <SlidersVertical size={20} />,
              song.title,
              [song.artist, song.count === 1 ? '1 multitrack' : `${song.count} multitracks`].filter(Boolean).join(' · '),
              () => onOpenSong(song),
            )}
          </li>
        ))}
      </ul>
      {list.truncated && <p className="lv-muted">A lista mostra apenas parte das gravações do ministério.</p>}
    </>
  );
}
