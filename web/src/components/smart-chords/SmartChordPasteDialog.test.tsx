import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SmartChordImportDraft } from '../../types';
import { SmartChordPasteDialog } from './SmartChordPasteDialog';

const importText = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({ api: { importSmartChordText: importText } }));

function draft(overrides: Partial<SmartChordImportDraft> = {}): SmartChordImportDraft {
  return {
    title: '',
    artistName: null,
    originalKey: 'G',
    content: '[G]Graças Te [D/F#]dou pelo Teu a[Em]mor',
    warnings: [],
    sourceType: 'text',
    ...overrides,
  };
}

function setup(replacesContent = false) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(<SmartChordPasteDialog replacesContent={replacesContent} onApply={onApply} onClose={onClose} />);
  return { onApply, onClose };
}

function paste(text: string) {
  fireEvent.change(screen.getByLabelText('Cifra para converter'), { target: { value: text } });
}

describe('SmartChordPasteDialog', () => {
  beforeEach(() => importText.mockReset());

  it('converts the pasted sheet, shows chords above the lyric and applies only on confirmation', async () => {
    importText.mockResolvedValue(draft());
    const { onApply } = setup();
    expect(screen.getByRole('button', { name: 'Converter' })).toBeDisabled();
    paste('G   D/F#\nGraças Te dou');
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));

    const preview = await screen.findByLabelText('Prévia da cifra convertida');
    expect(importText).toHaveBeenCalledWith('G   D/F#\nGraças Te dou');
    expect(preview.textContent).toContain('Graças Te dou pelo Teu amor');
    expect(preview.textContent).toMatch(/^G +D\/F# +Em$/m);
    expect(onApply).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }));
    expect(onApply).toHaveBeenCalledWith('[G]Graças Te [D/F#]dou pelo Teu a[Em]mor', 'G');
  });

  it('warns that applying replaces the current content', async () => {
    importText.mockResolvedValue(draft());
    setup(true);
    paste('G\nAmo');
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));
    await screen.findByLabelText('Prévia da cifra convertida');
    expect(screen.getByText(/substitui o conteúdo atual/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Substituir conteúdo' })).toBeTruthy();
  });

  it('lists the conversion warnings', async () => {
    importText.mockResolvedValue(draft({ warnings: [{ code: 'UNKNOWN_CHORD_TOKEN', message: 'Acorde não reconhecido "Xz".' }] }));
    setup();
    paste('G Xz\nAmo');
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));
    expect(await screen.findByText('Acorde não reconhecido "Xz".')).toBeTruthy();
  });

  it('shows an error and stays on the input step when the API fails or finds no sheet', async () => {
    importText.mockRejectedValueOnce(new Error('Falha de rede'));
    setup();
    paste('algo');
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Falha de rede');
    expect(screen.getByLabelText('Cifra para converter')).toBeTruthy();

    importText.mockResolvedValueOnce(draft({ content: '   ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Não encontrei uma cifra nesse texto.'));
  });

  it('goes back to the pasted text from the preview', async () => {
    importText.mockResolvedValue(draft());
    setup();
    paste('G\nAmo');
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));
    await screen.findByLabelText('Prévia da cifra convertida');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    expect((screen.getByLabelText('Cifra para converter') as HTMLTextAreaElement).value).toBe('G\nAmo');
  });

  it('closes on Cancelar and on Escape without applying', () => {
    const { onApply, onClose } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onApply).not.toHaveBeenCalled();
  });

  it('ignores a conversion that finishes after going back', async () => {
    let resolve!: (value: SmartChordImportDraft) => void;
    importText.mockReturnValue(new Promise<SmartChordImportDraft>((r) => { resolve = r; }));
    setup();
    paste('G\nAmo');
    fireEvent.click(screen.getByRole('button', { name: 'Converter' }));
    expect(screen.getByRole('button', { name: 'Convertendo…' })).toBeDisabled();
    resolve(draft());
    await screen.findByLabelText('Prévia da cifra convertida');
  });
});
