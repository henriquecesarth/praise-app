import { render, screen, fireEvent, within } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { SmartChordToolbar } from './SmartChordToolbar';

const base = {
  title: 'Ensaio', dirty: false, saving: false, onEdit: vi.fn(), onDone: vi.fn(), onBack: vi.fn(),
  originalKey: 'G', currentKey: 'G', semitones: 0, onSemitonesChange: vi.fn(),
};
const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'Mais ações' }));

describe('SmartChordToolbar', () => {
  it('reader: back, title, key, Edit and one ⋯ menu; no save button and no account controls', () => {
    const onEdit = vi.fn();
    render(<SmartChordToolbar {...base} mode="read" onEdit={onEdit} onExport={vi.fn()} onPdfSettings={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Voltar para a biblioteca' })).toBeInTheDocument();
    expect(screen.getByText('Ensaio')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Salvar cifra/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Visualizar' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Concluir' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Notificações|modo escuro|perfil/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Editar' }));
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('reader: a pending inline change adds Salvar next to Editar (the way to persist it without opening the editor)', () => {
    const onDone = vi.fn();
    render(<SmartChordToolbar {...base} mode="read" dirty onDone={onDone} />);
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('⋯ carries export, PDF settings, repertoire link and delete, and closes after acting', () => {
    const onExport = vi.fn(); const onPdfSettings = vi.fn(); const onDelete = vi.fn(); const onLink = vi.fn();
    render(<SmartChordToolbar {...base} mode="read" onExport={onExport} onPdfSettings={onPdfSettings} onDelete={onDelete} onLink={onLink} pdfSettingsOpen={false} />);
    expect(screen.queryByRole('menu')).toBeNull();
    openMenu();
    expect(screen.getByTestId('toggle-pdf-settings')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Exportar PDF' }));
    expect(onExport).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).toBeNull();
    openMenu(); fireEvent.click(screen.getByTestId('toggle-pdf-settings'));
    expect(onPdfSettings).toHaveBeenCalledOnce();
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Vínculo com o repertório' }));
    expect(onLink).toHaveBeenCalledOnce();
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Excluir cifra' }));
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('hides the repertoire link entry when the person cannot manage links, and delete when there is nothing to delete', () => {
    render(<SmartChordToolbar {...base} mode="read" onExport={vi.fn()} />);
    openMenu();
    expect(screen.queryByRole('menuitem', { name: /Vínculo/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Excluir/ })).toBeNull();
  });

  it('Escape and an outside tap close the menu', () => {
    render(<SmartChordToolbar {...base} mode="read" onExport={vi.fn()} />);
    openMenu();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    openMenu();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the key chip shows the original key, or original → current when transposed, and opens the transposition', () => {
    const onSemitonesChange = vi.fn();
    const { rerender } = render(<SmartChordToolbar {...base} mode="read" onSemitonesChange={onSemitonesChange} />);
    const chip = screen.getByTestId('reader-key-chip');
    expect(chip).toHaveTextContent('G');
    expect(chip).not.toHaveTextContent('→');
    rerender(<SmartChordToolbar {...base} mode="read" semitones={2} currentKey="A" onSemitonesChange={onSemitonesChange} />);
    expect(screen.getByTestId('reader-key-chip')).toHaveTextContent('G→A');
    fireEvent.click(screen.getByTestId('reader-key-chip'));
    const panel = screen.getByTestId('reader-key-panel');
    expect(within(panel).getByTestId('key-panel-semitones')).toHaveTextContent('+2');
    fireEvent.click(within(panel).getByRole('button', { name: 'Transpor um semitom acima' }));
    expect(onSemitonesChange).toHaveBeenLastCalledWith(3);
    fireEvent.click(within(panel).getByRole('button', { name: 'Transpor um semitom abaixo' }));
    expect(onSemitonesChange).toHaveBeenLastCalledWith(1);
    fireEvent.click(within(panel).getByRole('button', { name: 'Voltar ao tom original' }));
    expect(onSemitonesChange).toHaveBeenLastCalledWith(0);
  });

  it('editor: Concluir (and no Salvar), undo/redo slot, text mode and import in ⋯; no key chip or Edit', () => {
    const onDone = vi.fn(); const onEditorModeChange = vi.fn(); const onImport = vi.fn();
    render(<SmartChordToolbar {...base} title="Hosana" dirty mode="edit" onDone={onDone} editorMode="visual" onEditorModeChange={onEditorModeChange} onImport={onImport} onExport={vi.fn()} historySlotRef={vi.fn()} />);
    expect(screen.getByRole('status').textContent).toBe('Alterações não salvas');
    expect(screen.queryByRole('button', { name: /Salvar cifra/ })).toBeNull();
    expect(screen.queryByTestId('reader-key-chip')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Concluir' }));
    expect(onDone).toHaveBeenCalledOnce();
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Editar como texto' }));
    expect(onEditorModeChange).toHaveBeenCalledWith('text');
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Importar cifra' }));
    expect(onImport).toHaveBeenCalledOnce();
  });

  it('editor in text mode offers the way back to the visual editor; Concluir is blocked while saving', () => {
    const onEditorModeChange = vi.fn();
    render(<SmartChordToolbar {...base} saving mode="edit" editorMode="text" onEditorModeChange={onEditorModeChange} />);
    expect(screen.getByRole('button', { name: 'Salvando…' })).toBeDisabled();
    openMenu(); fireEvent.click(screen.getByRole('menuitem', { name: 'Editar visualmente' }));
    expect(onEditorModeChange).toHaveBeenCalledWith('visual');
  });
});

describe('Popover keyboard and labels', () => {
  const press = (key: string) => fireEvent.keyDown(document.activeElement as HTMLElement, { key });
  it('⋯ menu: focus goes to the first entry; arrows wrap; Home/End jump; Esc closes and returns focus to the trigger', () => {
    render(<SmartChordToolbar {...base} mode="read" onExport={vi.fn()} onPdfSettings={vi.fn()} onDelete={vi.fn()} onLink={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: 'Mais ações' });
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const items = screen.getAllByRole('menuitem');
    expect(items.length).toBeGreaterThan(2);
    expect(document.activeElement).toBe(items[0]);
    press('ArrowDown'); expect(document.activeElement).toBe(items[1]);
    press('ArrowUp'); press('ArrowUp'); expect(document.activeElement).toBe(items[items.length - 1]);
    press('ArrowDown'); expect(document.activeElement).toBe(items[0]);
    press('End'); expect(document.activeElement).toBe(items[items.length - 1]);
    press('Home'); expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
  it('Tab leaves the menu and closes it', () => {
    render(<SmartChordToolbar {...base} mode="read" onExport={vi.fn()} />);
    openMenu();
    press('Tab');
    expect(screen.queryByRole('menu')).toBeNull();
  });
  it('trigger names start with their visible text', async () => {
    const { SmartChordsLibrary } = await import('./SmartChordsLibrary');
    const props = { smartChords: [], artists: [], search: '', isLoading: false, relationsLoading: false, relationsError: null, onImport: vi.fn(), onRetry: vi.fn(), handleCreateNew: vi.fn(), handleSelectChord: vi.fn(), handleSearchChange: vi.fn() };
    render(<SmartChordsLibrary {...(props as unknown as Parameters<typeof SmartChordsLibrary>[0])} />);
    const nova = screen.getByRole('button', { name: /^\+ Nova/ });
    expect(nova.textContent).toBe('+ Nova');
  });
});
