import { useContext, type ChangeEventHandler } from 'react';
import { Search } from 'lucide-react';
import { Popover } from './Popover';
import { MinistryAccountActions } from '../MinistrySubHeader';
import type { SmartChord } from '../../api';
import type { Artist } from '../../types';

interface Props {
  smartChords: SmartChord[];
  artists: Artist[];
  selectedChordId?: string;
  search: string;
  isLoading: boolean;
  relationsLoading: boolean;
  relationsError: string | null;
  onImport: () => void;
  onRetry: () => void;
  handleCreateNew: () => void;
  handleSelectChord: (chord: SmartChord) => void;
  handleSearchChange: ChangeEventHandler<HTMLInputElement>;
}

/** Controlled library: loading, search and selection remain owned by the workspace. */
export function SmartChordsLibrary({
  smartChords,
  artists,
  selectedChordId,
  search,
  isLoading,
  relationsLoading,
  relationsError,
  onImport,
  onRetry,
  handleCreateNew,
  handleSelectChord,
  handleSearchChange,
}: Props) {
  const accountActions = useContext(MinistryAccountActions);

  return (
    <div className="lv-page lv-page--narrow smart-chords-sidebar no-print">
      <header className="lv-head">
        <div className="lv-head__titles">
          <h1 className="lv-title">Cifras</h1>
          <p className="lv-muted">{smartChords.length === 1 ? '1 cifra' : `${smartChords.length} cifras`}</p>
        </div>
        <div className="lv-head__account">{accountActions}</div>
      </header>

      <div className="sc-lib-tools">
        <div className="ministry-search">
          <Search size={18} aria-hidden="true" />
          <input
            type="text"
            aria-label="Buscar cifra"
            placeholder="Buscar cifra por título ou artista..."
            value={search}
            onChange={handleSearchChange}
          />
        </div>
        <Popover label="+ Nova cifra" panelLabel="Nova cifra" variant="menu" triggerClassName="btn btn-primary sc-new-btn" trigger="+ Nova">
          {(close) => (
            <>
              <button type="button" role="menuitem" className="sc-pop__item" onClick={() => { close(); handleCreateNew(); }}>Criar cifra</button>
              <button type="button" role="menuitem" className="sc-pop__item" onClick={() => { close(); onImport(); }}>Importar cifra</button>
            </>
          )}
        </Popover>
      </div>

      {relationsError && (
        <div className="inline-error-state" role="alert">
          <span>{relationsError}</span>
          <button type="button" className="btn btn-secondary" onClick={onRetry}>
            Tentar novamente
          </button>
        </div>
      )}

      <div aria-busy={isLoading || relationsLoading}>
        {(isLoading || relationsLoading) && smartChords.length === 0 ? (
          <p className="lv-card lv-empty lv-muted">Carregando...</p>
        ) : relationsError ? null : smartChords.length === 0 ? (
          <p className="lv-card lv-empty lv-muted">Nenhuma cifra encontrada.</p>
        ) : (
          <ul className="lv-list">
            {smartChords.map((sc) => {
              const itemArtist =
                sc.artistName || sc.artist?.name || artists.find((a) => a.id === sc.artistId)?.name || 'Artista desconhecido';
              return (
                <li key={sc.id}>
                  <button
                    type="button"
                    className="lv-row smart-chord-library-item"
                    aria-current={selectedChordId === sc.id ? 'true' : undefined}
                    onClick={() => handleSelectChord(sc)}
                  >
                    <span className="lv-row__text">
                      <span className="lv-row__title">{sc.title}</span>
                      <span className="lv-row__meta">{itemArtist}</span>
                    </span>
                    {sc.songId ? <span className="lv-pill lv-pill--confirmed">Vinculada</span> : null}
                    <span className="lv-chip smart-chord-library-key">{sc.originalKey}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
