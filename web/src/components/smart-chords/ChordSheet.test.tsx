import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SmartChordReader } from './SmartChordReader';
import { SmartChordVisualEditor } from './SmartChordVisualEditor';

const content = '[Verso 1]\n[G]Manhã de [D]graça\n[Refrão]\n[C]Santo';

describe('the chord sheet is drawn by the same pieces in the reader and in the editor', () => {
  const reader = () => render(
    <SmartChordReader
      title="Cifra" selectedArtistName="Artista" originalKey="G" currentKeyTransposed="G" content={content} semitones={0}
      sheetFontFamily="monospace" printFontSize={13} pdfFontSize={11} chordLineSpacingPx={0} editingCell={null}
      setEditingCell={vi.fn()} setEditingChordValue={vi.fn()} setSemitones={vi.fn()} setPrintFontSize={vi.fn()}
      handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)} handleFontFamilyChange={vi.fn()} renderInlineEditor={() => null}
    />,
  );
  const editor = () => render(<SmartChordVisualEditor content={content} originalKey="G" onChange={vi.fn()} />);

  for (const [name, mount] of [['reader', reader], ['editor', editor]] as const) {
    it(`${name}: lines, words, cells and tiers use the shared classes; parts are small caps without brackets`, () => {
      const { container } = mount();
      expect(container.querySelector('.cs-sheet')).not.toBeNull();
      expect(container.querySelectorAll('.cs-ln').length).toBe(2);
      expect(container.querySelector('.cs-cell .cs-tier .cs-chord')).not.toBeNull();
      expect(container.querySelector('.cs-lyric')).not.toBeNull();
      const parts = screen.getAllByTestId('sheet-section').map(item => item.textContent);
      expect(parts).toEqual(['Verso 1', 'Refrão']);
      expect(container.textContent).not.toMatch(/\[(Verso|Refrão)/);
    });
  }

  it('both share the sizes: 17px lyric and 15px chords at 100%', () => {
    const { container } = reader();
    const sheet = container.querySelector<HTMLElement>('.cs-sheet')!;
    expect(sheet.style.getPropertyValue('--cs-lyric')).toBe('17px');
    expect(sheet.style.getPropertyValue('--cs-chord')).toBe('15px');
    const other = editor().container.querySelector<HTMLElement>('.cs-sheet')!;
    expect(other.style.getPropertyValue('--cs-lyric')).toBe('17px');
    expect(other.style.getPropertyValue('--cs-chord')).toBe('15px');
  });
});

describe('reader controls of the design', () => {
  const mount = (over: Record<string, unknown> = {}) => render(
    <SmartChordReader
      title="Cifra" selectedArtistName="Artista" originalKey="G" currentKeyTransposed="G" content="[G]Luz" semitones={0}
      sheetFontFamily="monospace" printFontSize={13} pdfFontSize={11} chordLineSpacingPx={0} editingCell={null}
      setEditingCell={vi.fn()} setEditingChordValue={vi.fn()} setSemitones={vi.fn()} setPrintFontSize={vi.fn()}
      handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)} handleFontFamilyChange={vi.fn()} renderInlineEditor={() => null}
      {...over}
    />,
  );

  it('floating bar: − / key / + and the key panel with the way back to the original key', () => {
    const setSemitones = vi.fn();
    mount({ setSemitones, semitones: 2, currentKeyTransposed: 'A' });
    fireEvent.click(screen.getByRole('button', { name: 'Transpor um semitom acima' }));
    fireEvent.click(screen.getByRole('button', { name: 'Transpor um semitom abaixo' }));
    expect(setSemitones).toHaveBeenCalledTimes(2);
    const chip = screen.getByTestId('reader-key-chip');
    expect(chip).toHaveTextContent('A');
    expect(chip.getAttribute('aria-label')).toMatch(/^A, tom atual; original G/);
    fireEvent.click(chip);
    expect(screen.getByTestId('key-panel-semitones')).toHaveTextContent('+2');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao tom original' }));
    expect(setSemitones).toHaveBeenLastCalledWith(0);
  });

  it('Aa: spelling chips behave as a radio group with arrow keys; size shows a percentage', () => {
    const setPrintFontSize = vi.fn();
    mount({ setPrintFontSize, printFontSize: 26 });
    fireEvent.click(screen.getByRole('button', { name: 'Aa: aparência e leitura' }));
    expect(screen.getByTestId('reader-font-size-value')).toHaveTextContent('200%');
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0]).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(screen.getAllByRole('radio')[1]).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar tamanho da fonte' }));
    expect(setPrintFontSize).toHaveBeenCalled();
  });
});
