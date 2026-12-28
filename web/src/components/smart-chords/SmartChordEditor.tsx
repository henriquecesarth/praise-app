import { useEffect, useState } from 'react';
import type { Song, SmartChordSongLink, SmartChordSongVersionSummary } from '../../types';
import { SmartChordVisualEditor } from './SmartChordVisualEditor';
import { SmartChordPasteDialog } from './SmartChordPasteDialog';

interface Props {
  title: string;
  artistName: string;
  originalKey: string;
  songId: string;
  songVersionId: string;
  pendingLinkInfo?: SmartChordSongLink | null;
  linkSongVersions?: SmartChordSongVersionSummary[];
  newSongTitle: string;
  content: string;
  handleTitleChange: (value: string) => void;
  setArtistName: (value: string) => void;
  setOriginalKey: (value: string) => void;
  setSongId: (value: string) => void;
  setSongVersionId: (value: string) => void;
  handleNewSongTitleChange: (value: string) => void;
  setContent: (value: string) => void;
  autoCreateSong: boolean;
  setAutoCreateSong: (value: boolean) => void;
  repertoireSongs: Song[];
  relationsLoading: boolean;
  linkLoading: boolean;
  canManageRepertoireLinks?: boolean;
  /** Overrides the remembered mode; mainly for tests. */
  initialMode?: EditorMode;
  /** The screen's ⋯ menu drives these; without them the editor keeps its own state (tests, standalone use). */
  mode?: EditorMode;
  pasteOpen?: boolean;
  onPasteOpenChange?: (open: boolean) => void;
  /** Title, artist, key and repertoire link live in one collapsible block. */
  detailsOpen?: boolean;
  onDetailsOpenChange?: (open: boolean) => void;
  /** Open by default only for a sheet that was never saved. */
  isNew?: boolean;
  /** Changes when the ⋯ menu asks for the repertoire link: the block opens with the link already unfolded. */
  linkRequest?: number;
  historySlot?: HTMLElement | null;
}

export type EditorMode = 'visual' | 'text';
export const EDITOR_MODE_STORAGE_KEY = 'louvaio_chord_editor_mode';

export function persistEditorMode(next: EditorMode) {
  try { window.localStorage.setItem(EDITOR_MODE_STORAGE_KEY, next); } catch { /* the choice still holds until the page closes */ }
}

/** Visual is the default; the last choice is a local, non-authoritative preference of this browser. */
export function readEditorMode(): EditorMode {
  try {
    return window.localStorage.getItem(EDITOR_MODE_STORAGE_KEY) === 'text' ? 'text' : 'visual';
  } catch {
    return 'visual';
  }
}

const keysList = [
  'C', 'Cm', 'C#', 'C#m', 'D', 'Dm', 'Eb', 'Ebm', 'E', 'Em', 'F', 'Fm',
  'F#', 'F#m', 'G', 'Gm', 'G#', 'G#m', 'A', 'Am', 'Bb', 'Bbm', 'B', 'Bm'
];

/** Controlled metadata, repertoire-link inputs and bracket text; no persistence or draft state. */
export function SmartChordEditor({
  title,
  artistName,
  originalKey,
  songId,
  songVersionId,
  pendingLinkInfo,
  linkSongVersions = [],
  newSongTitle,
  content,
  autoCreateSong,
  repertoireSongs,
  relationsLoading,
  linkLoading,
  canManageRepertoireLinks = false,
  initialMode,
  mode: modeProp,
  pasteOpen,
  onPasteOpenChange,
  detailsOpen: detailsOpenProp,
  onDetailsOpenChange,
  isNew = false,
  linkRequest = 0,
  historySlot,
  handleTitleChange,
  setArtistName,
  setOriginalKey,
  setSongId,
  setSongVersionId,
  handleNewSongTitleChange,
  setContent,
  setAutoCreateSong,
}: Props) {
  const [fallbackMode] = useState<EditorMode>(() => initialMode ?? readEditorMode());
  const mode = modeProp ?? fallbackMode;
  const [pastingState, setPastingState] = useState(false);
  const pasting = pasteOpen ?? pastingState;
  const setPasting = (next: boolean) => { setPastingState(next); onPasteOpenChange?.(next); };
  const closePaste = () => setPasting(false);
  const [detailsState, setDetailsState] = useState(isNew);
  const detailsOpen = detailsOpenProp ?? detailsState;
  const setDetailsOpen = (next: boolean) => { setDetailsState(next); onDetailsOpenChange?.(next); };
  const [linkOpen, setLinkOpen] = useState(false);
  useEffect(() => { if (linkRequest > 0) setLinkOpen(true); }, [linkRequest]);
  const selectedSong = songId && songId !== 'new'
    ? repertoireSongs.find((song) => song.id === songId)
    : undefined;
  const availableVersions: Array<{ id: string; name: string; key?: string | null }> =
    selectedSong?.versions && selectedSong.versions.length > 0
      ? selectedSong.versions
      : linkSongVersions.length > 0
        ? linkSongVersions
        : selectedSong?.id
          ? [{ id: `${selectedSong.id}_v1`, name: 'Original', key: selectedSong.originalKey || null }]
          : [];
  const needsExplicitVersion = Boolean(
    songId && songId !== 'new' && (pendingLinkInfo || availableVersions.length > 1)
  );
  const selectedVersionLabel = availableVersions.find((v) => v.id === songVersionId)?.name;
  return (
    <div
      className="no-print smart-chords-editor"
      style={{
        flex: 1,
        minWidth: '300px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        overflowY: 'auto',
      }}
    >
      <h1 className="cs-title cs-title--edit">{title.trim() || 'Nova cifra'}</h1>
      <details className="sc-details" open={detailsOpen} onToggle={(event) => setDetailsOpen(event.currentTarget.open)}>
      <summary data-testid="chord-details-summary">
        <span>{artistName.trim() || 'Sem artista'} · Tom <strong>{originalKey}</strong></span>
        <span className="sc-details__hint" aria-hidden="true" />
      </summary>
      <div className="smart-chords-metadata">
        <div className="form-group">
          <label className="form-label" htmlFor="smart-chord-title">Título *</label>
          <input
            id="smart-chord-title"
            type="text"
            className="form-control"
            style={{ minHeight: '44px', fontSize: '0.95rem' }}
            value={title}
            onChange={(e) => handleTitleChange(e.target.value)}
            placeholder="Ex: Hosana"
          />
        </div>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          <div className="form-group" style={{ flex: 1, minWidth: '150px' }}>
            <label className="form-label" htmlFor="smart-chord-artist">Artista</label>
            <input
              id="smart-chord-artist"
              type="text"
              className="form-control"
              style={{ minHeight: '44px', fontSize: '0.95rem' }}
              value={artistName}
              onChange={(e) => setArtistName(e.target.value)}
              placeholder="Ex: Gabriela Rocha"
            />
          </div>

          <div className="form-group" style={{ width: '120px' }}>
            <label className="form-label" htmlFor="smart-chord-key">Tom Original *</label>
            <select
              id="smart-chord-key"
              className="form-control"
              style={{ minHeight: '44px', fontSize: '0.95rem', fontWeight: 600 }}
              value={originalKey}
              onChange={(e) => setOriginalKey(e.target.value)}
            >
              {keysList.map((key) => (
                <option key={key} value={key}>{key}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Vínculo com Música do Repertório (somente administradores) */}
      {canManageRepertoireLinks && (
      <details
        className="smart-chords-link"
        open={linkOpen}
        onToggle={(event) => setLinkOpen(event.currentTarget.open)}
        style={{
          padding: '8px 14px',
          borderRadius: 'var(--shape-control)',
          backgroundColor: 'var(--surface-variant)',
        }}
      >
        <summary>
          Vínculo com o repertório
          {songId && songId !== 'new'
            ? `: ${repertoireSongs.find((song) => song.id === songId)?.title || 'Música vinculada'}${
                selectedVersionLabel ? ` (${selectedVersionLabel})` : pendingLinkInfo ? ' (classificação pendente)' : ''
              }`
            : ''}
        </summary>
        <div className="form-group" style={{ marginTop: '10px', marginBottom: '4px' }}>
          <label className="form-label">Vincular a uma Música do Repertório</label>
          <select
            className="form-control"
            style={{ minHeight: '44px', fontSize: '0.95rem' }}
            value={songId}
            onChange={(e) => setSongId(e.target.value)}
            disabled={relationsLoading || linkLoading}
          >
            <option value="">Nenhuma música vinculada</option>
            <option value="new" style={{ color: 'var(--chord-text)', fontWeight: 'bold' }}>
              + Nova Música (Auto-Criar)...
            </option>
            {repertoireSongs.map((s) => (
              <option key={s.id} value={s.id}>{s.title}</option>
            ))}
          </select>

          {needsExplicitVersion && (
            <div style={{ marginTop: '10px' }}>
              {(pendingLinkInfo || !songVersionId) && (
                <div
                  role="alert"
                  data-testid="smart-chord-version-classification-alert"
                  style={{
                    marginBottom: '8px',
                    padding: '8px 10px',
                    borderRadius: 'var(--shape-control)',
                    fontSize: '0.82rem',
                    backgroundColor: 'var(--status-warning-bg)',
                    color: 'var(--status-warning-text)',
                  }}
                >
                  {pendingLinkInfo?.pendingReason === 'version_removed'
                    ? 'A versão anteriormente vinculada foi removida do repertório. Escolha a versão correta abaixo e salve.'
                    : pendingLinkInfo
                      ? 'Esta cifra aguarda classificação manual de versão. Escolha a versão correta abaixo e salve.'
                      : 'Esta música possui múltiplas versões. Selecione explicitamente a versão para vincular.'}
                </div>
              )}
              <label className="form-label" htmlFor="smart-chord-song-version">
                Versão da Música *
              </label>
              <select
                id="smart-chord-song-version"
                data-testid="smart-chord-version-select"
                className="form-control"
                style={{ minHeight: '44px', fontSize: '0.95rem' }}
                value={songVersionId}
                onChange={(e) => setSongVersionId(e.target.value)}
                disabled={relationsLoading || linkLoading}
              >
                <option value="">Selecione a versão...</option>
                {availableVersions.map((ver) => (
                  <option key={ver.id} value={ver.id}>
                    {ver.name}{ver.key ? ` (${ver.key})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* If "new" option is selected, render input text and checkbox */}
          {songId === 'new' && (
            <div
              style={{
                marginTop: '12px',
                padding: '12px',
                borderRadius: 'var(--shape-control)',
                backgroundColor: 'var(--surface-color)',
              }}
            >
              <div className="form-group">
                <label className="form-label">Nome da Nova Música no Repertório *</label>
                <input
                  type="text"
                  className="form-control"
                  style={{ minHeight: '44px', fontSize: '0.95rem' }}
                  value={newSongTitle}
                  onChange={(e) => {
                    handleNewSongTitleChange(e.target.value);
                  }}
                  placeholder="Nome da música..."
                />
              </div>

              <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', minHeight: '44px', marginBottom: 0 }}>
                <input
                  type="checkbox"
                  id="auto-create-checkbox"
                  checked={autoCreateSong}
                  onChange={(e) => setAutoCreateSong(e.target.checked)}
                  style={{ width: '20px', height: '20px', cursor: 'pointer', accentColor: 'var(--action-primary-bg)' }}
                />
                <label htmlFor="auto-create-checkbox" className="form-label" style={{ margin: 0, cursor: 'pointer', fontSize: '0.88rem' }}>
                  Criar automaticamente no Repertório ao salvar a cifra
                </label>
              </div>
            </div>
          )}
        </div>
      </details>
      )}
      </details>

      <div className="form-group smart-chords-content" style={{ flex: 1, display: 'flex', flexDirection: 'column', marginBottom: 0 }}>
        <div style={{ marginBottom: '8px' }}>
          <span className={mode === 'visual' ? 'sr-only' : 'form-label'} style={{ margin: 0 }}>
            {mode === 'visual' ? 'Conteúdo da Cifra *' : 'Conteúdo da Cifra (Formato Bracket) *'}
          </span>
        </div>
        {pasting && (
          <SmartChordPasteDialog
            replacesContent={content.trim() !== ''}
            onClose={closePaste}
            onApply={(next, key) => {
              setContent(next);
              if (key && !originalKey.trim()) setOriginalKey(key);
              closePaste();
            }}
          />
        )}
        {mode === 'visual' ? (
          <>
            <p className="sc-ve-intro">Toque numa sílaba para pôr ou trocar um acorde. Segure o acorde e arraste para mover.</p>
            <SmartChordVisualEditor content={content} originalKey={originalKey} onChange={setContent} historySlot={historySlot} />
          </>
        ) : (
        <textarea
          aria-label="Conteúdo bracket da cifra"
          spellCheck={false}
          className="form-control"
          style={{
            flex: 1,
            fontFamily: 'var(--font-mono, monospace)',
            fontSize: '0.9375rem',
            resize: 'none',
            minHeight: '280px',
            lineHeight: 1.65,
          }}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Ex: [C]Amanhã [G]será outro [Am]dia..."
        />
        )}
      </div>
    </div>
  );
}
