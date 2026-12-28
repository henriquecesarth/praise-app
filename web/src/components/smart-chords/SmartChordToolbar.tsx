import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, MoreHorizontal, Pencil } from 'lucide-react';
import { Popover } from './Popover';
import type { EditorMode } from './SmartChordEditor';

interface Props {
  dirty: boolean;
  saving: boolean;
  mode: 'edit' | 'read';
  onEdit: () => void;
  /** Saves and goes back to the reader; the workspace keeps the editor open if saving fails. */
  onDone: () => void;
  onBack: () => void;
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

/** Header of an open chord sheet: back, status, undo/redo + Concluir (editor) or Edit (reader), and one ⋯ menu. */
export function SmartChordToolbar({
  dirty, saving, mode, onEdit, onDone, onBack,
  onExport, onPdfSettings, pdfSettingsOpen, onDelete, onLink,
  editorMode, onEditorModeChange, onImport, historySlotRef,
}: Props) {
  const editing = mode === 'edit';
  // Reading shows no status; once a save finishes, screen readers still hear "Salvo" for a few seconds.
  const [justSaved, setJustSaved] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    if (saving || dirty) { busy.current = true; setJustSaved(false); return undefined; }
    if (!busy.current) return undefined;
    busy.current = false;
    setJustSaved(true);
    const timer = window.setTimeout(() => setJustSaved(false), 4000);
    return () => window.clearTimeout(timer);
  }, [saving, dirty]);
  const status = saving ? 'Salvando…' : dirty ? 'Alterações não salvas' : editing ? 'Editando' : justSaved ? 'Salvo' : '';
  return (
    <nav className="sc-bar no-print" aria-label="Ações da cifra" data-mode={mode}>
      <button type="button" className="sc-ib" aria-label="Voltar para a biblioteca" title="Voltar" onClick={onBack}>
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      <span className={`sc-bar__status${!editing && !dirty && !saving ? ' is-quiet' : ''}`} role="status">{status}</span>

      {editing ? (
        <>
          <span className="sc-history-slot" ref={historySlotRef} />
          <button type="button" className="sc-bar__done" disabled={saving} onClick={onDone}>
            {saving ? 'Salvando…' : 'Concluir'}
          </button>
        </>
      ) : (
        <>
          {dirty && (
            // A chord changed inline while reading has no editor session to "Concluir": offer the save here, only while pending.
            <button type="button" className="sc-bar__done" disabled={saving} onClick={onDone}>{saving ? 'Salvando…' : 'Salvar'}</button>
          )}
          <button type="button" className="sc-ib" aria-label="Editar cifra" title="Editar" onClick={onEdit}>
            <Pencil size={20} aria-hidden="true" />
          </button>
        </>
      )}

      <Popover label="Mais ações" variant="menu" triggerClassName="sc-ib" trigger={<MoreHorizontal size={20} aria-hidden="true" />}>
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
    </nav>
  );
}
