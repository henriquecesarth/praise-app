import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { SmartChordToolbar } from './SmartChordToolbar';

describe('SmartChordToolbar', () => {
  it('provides one save action and contextual export and delete actions', () => {
    const onExport = vi.fn();
    const onPdfSettings = vi.fn();
    render(<SmartChordToolbar title="Ensaio" dirty={false} saving={false} mode="read" onBack={vi.fn()} onSave={vi.fn()} onModeChange={vi.fn()} onExport={onExport} onPdfSettings={onPdfSettings} onDelete={vi.fn()} pdfSettingsOpen={false} />);
    expect(screen.getAllByRole('button', { name: 'Salvar cifra' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Visualizar' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('toggle-pdf-settings')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Exportar PDF' }));
    expect(onExport).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByTestId('toggle-pdf-settings'));
    expect(onPdfSettings).toHaveBeenCalledOnce();
  });
  it('opens the more-actions panel to the right when it would fall under the side menu', () => {
    render(<main><SmartChordToolbar title="Ensaio" dirty={false} saving={false} mode="read" onBack={vi.fn()} onSave={vi.fn()} onModeChange={vi.fn()} onPdfSettings={vi.fn()} /></main>);
    const details = screen.getByLabelText('Mais ações').closest('details') as HTMLDetailsElement;
    const summary = details.querySelector('summary') as HTMLElement;
    const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 0, width: right - left, height: 0, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    vi.spyOn(details.closest('main') as HTMLElement, 'getBoundingClientRect').mockReturnValue(rect(260, 768));
    vi.spyOn(summary, 'getBoundingClientRect').mockReturnValue(rect(286, 337));
    details.open = true;
    fireEvent(details, new Event('toggle'));
    expect(details.dataset.align).toBe('start');
    vi.spyOn(summary, 'getBoundingClientRect').mockReturnValue(rect(1200, 1251));
    fireEvent(details, new Event('toggle'));
    expect(details.dataset.align).toBe('end');
  });
  it('keeps saving accessible and switches views without owning document state', () => {
    const onSave = vi.fn();
    const onModeChange = vi.fn();
    render(<SmartChordToolbar title="Hosana" dirty saving={false} mode="edit" onBack={vi.fn()} onSave={onSave} onModeChange={onModeChange} />);
    expect(screen.getByRole('status').textContent).toBe('Alterações não salvas');
    fireEvent.click(screen.getByRole('button', { name: 'Visualizar' }));
    expect(onModeChange).toHaveBeenCalledWith('read');
    fireEvent.click(screen.getByRole('button', { name: 'Salvar cifra' }));
    expect(onSave).toHaveBeenCalledOnce();
  });
});
