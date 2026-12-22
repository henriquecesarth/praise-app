import { Pencil } from 'lucide-react';
import { Popover } from './Popover';
import type { EditorMode } from './SmartChordEditor';

interface Props {
  title: string;
  dirty: boolean;
  saving: boolean;
  mode: 'edit' | 'read';
  onEdit: () => void;
  /** Saves and goes back to the reader; the workspace keeps the editor open if saving fails. */
  onDone: () => void;
  onBack: () => void;
  originalKey: string;
  currentKey: string;
  semitones: number;
  onSemitonesChange: (next: number) => void;
  onExport?: () => void;
  onPdfSettings?: () => void;
  pdfSettingsOpen?: boolean;
  onDelete?: () => void;
  /** Opens the repertoire link (admins only); the reader jumps to the details of the editor. */
  onLink?: () => void;
  editorMode?: EditorMode;
  onEditorModeChange?: (mode: EditorMode) => void;
  onImport?: () => void;
  /** Where the visual editor puts its undo/redo icons. */
  historySlotRef?: (element: HTMLElement | null) => void;
}

function Item({ onClick, danger, close, children }: { onClick: () => void; danger?: boolean; close: () => void; children: string }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`sc-pop__item${danger ? ' sc-pop__item--danger' : ''}`}
      onClick={() => { close(); onClick(); }}
    >
      {children}
    </button>
  );
}

/** The bar of an open chord sheet: back, title, key (reader) or undo/redo (editor), Edit/Done and one ⋯ menu. */
export function SmartChordToolbar({
  title, dirty, saving, mode, onEdit, onDone, onBack,
  originalKey, currentKey, semitones, onSemitonesChange,
  onExport, onPdfSettings, pdfSettingsOpen, onDelete, onLink,
  editorMode, onEditorModeChange, onImport, historySlotRef,
}: Props) {
  const editing = mode === 'edit';
  const transposed = semitones !== 0;
  return (
    <nav className="smart-chords-workbar sc-bar no-print" aria-label="Ações da cifra" data-mode={mode}>
      <div className="sc-bar__row">
        <button type="button" className="btn btn-secondary sc-icon-btn" aria-label="Voltar para a biblioteca" title="Voltar" onClick={onBack}>←</button>
        <div className="smart-chords-document-title">
          <strong>{title || 'Nova cifra'}</strong>
          <small role="status">{saving ? 'Salvando…' : dirty ? 'Alterações não salvas' : 'Salvo'}</small>
        </div>

        {editing ? (
          <span className="sc-history-slot" ref={historySlotRef} />
        ) : (
          <>
            <Popover
              label={transposed ? `Tom ${originalKey}, transposto para ${currentKey}` : `Tom ${currentKey}`}
              variant="popover"
              triggerClassName="sc-key-chip"
              triggerTestId="reader-key-chip"
              trigger={transposed ? <>{originalKey}<i aria-hidden="true">→</i><em>{currentKey}</em></> : <>{currentKey}</>}
            >
              <div className="sc-key-panel" data-testid="reader-key-panel">
                <p className="sc-key-panel__info">Tom original <strong>{originalKey}</strong> · atual <strong>{currentKey}</strong></p>
                <div className="sc-stepper">
                  <button type="button" className="btn btn-secondary sc-icon-btn" aria-label="Transpor um semitom abaixo" onClick={() => onSemitonesChange(semitones - 1)}>−</button>
                  <span className="sc-stepper__value" data-testid="key-panel-semitones">{semitones > 0 ? `+${semitones}` : semitones}</span>
                  <button type="button" className="btn btn-secondary sc-icon-btn" aria-label="Transpor um semitom acima" onClick={() => onSemitonesChange(semitones + 1)}>+</button>
                </div>
                <button type="button" className="btn btn-secondary" disabled={!transposed} onClick={() => onSemitonesChange(0)}>Voltar ao tom original</button>
              </div>
            </Popover>
            {dirty && (
              // A chord changed inline while reading has no editor session to "Concluir": offer the save here, only while pending.
              <button type="button" className="btn btn-primary sc-edit-btn" disabled={saving} onClick={onDone}>
                <span>{saving ? 'Salvando…' : 'Salvar'}</span>
              </button>
            )}
            <button type="button" className="btn btn-secondary sc-edit-btn" aria-label="Editar" onClick={onEdit}>
              <Pencil size={16} aria-hidden="true" />{!dirty && <span>Editar</span>}
            </button>
          </>
        )}

        <Popover label="Mais ações" variant="menu" triggerClassName="btn btn-secondary sc-icon-btn" trigger="⋯">
          {(close) => (
            <>
              {editing && editorMode && onEditorModeChange && (
                <Item close={close} onClick={() => onEditorModeChange(editorMode === 'text' ? 'visual' : 'text')}>
                  {editorMode === 'text' ? 'Editar visualmente' : 'Editar como texto'}
                </Item>
              )}
              {editing && onImport && <Item close={close} onClick={onImport}>Importar cifra</Item>}
              {onExport && <Item close={close} onClick={onExport}>Exportar PDF</Item>}
              {onPdfSettings && (
                <button
                  type="button"
                  role="menuitem"
                  className="sc-pop__item"
                  data-testid="toggle-pdf-settings"
                  aria-controls="pdf-settings-panel"
                  aria-expanded={pdfSettingsOpen}
                  onClick={() => { close(); onPdfSettings(); }}
                >
                  Configurações do PDF
                </button>
              )}
              {!editing && onLink && <Item close={close} onClick={onLink}>Vínculo com o repertório</Item>}
              {onDelete && <Item close={close} danger onClick={onDelete}>Excluir cifra</Item>}
            </>
          )}
        </Popover>
      </div>

      {editing && (
        <button type="button" className="btn btn-primary sc-done" disabled={saving} onClick={onDone}>
          {saving ? 'Salvando…' : 'Concluir'}
        </button>
      )}
    </nav>
  );
}
