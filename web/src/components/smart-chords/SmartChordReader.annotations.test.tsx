import { fireEvent, render, screen } from '@testing-library/react';
import { openAa } from './chord-screens.test-helpers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SmartChordReader } from './SmartChordReader';

const CONTENT = '[Refrão]\n{{2x}}\n{{Só voz}}[C]Santo [G]Senhor\n[Am]Digno';

function renderReader(content = CONTENT, capo?: number | null) {
  return render(
    <SmartChordReader
      title="Cifra"
      selectedArtistName="Artista"
      capo={capo}
      originalKey="C"
      currentKeyTransposed="C"
      content={content}
      semitones={0}
      sheetFontFamily="monospace"
      printFontSize={14}
      pdfFontSize={11}
      chordLineSpacingPx={4}
      editingCell={null}
      setEditingCell={vi.fn()}
      setEditingChordValue={vi.fn()}
      setSemitones={vi.fn()}
      setPrintFontSize={vi.fn()}
      handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
      handleFontFamilyChange={vi.fn()}
      renderInlineEditor={() => null}
    />,
  );
}

const annotationTexts = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-notation-annotation]')].map(node => node.textContent);

describe('SmartChordReader annotations', () => {
  beforeEach(() => window.localStorage.clear());

  it('shows the annotations of the part and of the line in the accent color', () => {
    const { container } = renderReader();
    expect(annotationTexts(container)).toEqual(expect.arrayContaining(['2x', 'Só voz']));
    for (const node of container.querySelectorAll<HTMLElement>('[data-notation-annotation]')) {
      expect(node.style.color || node.parentElement?.style.color).toBe('var(--chord-text)');
    }
  });

  it('hides and shows them with a button, and keeps the choice for the next visit', () => {
    const first = renderReader();
    openAa();
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar anotações' }));
    expect(annotationTexts(first.container)).toEqual([]);
    expect(window.localStorage.getItem('louvaio_chord_show_annotations')).toBe('hidden');
    // The sheet itself is untouched: chords and lyric stay.
    expect(screen.getByRole('button', { name: /^Editar acorde C na linha/ })).toBeInTheDocument();
    first.unmount();

    const second = renderReader();
    expect(annotationTexts(second.container)).toEqual([]);
    openAa();
    fireEvent.click(screen.getByRole('switch', { name: 'Mostrar anotações' }));
    expect(annotationTexts(second.container)).toEqual(expect.arrayContaining(['2x', 'Só voz']));
    expect(window.localStorage.getItem('louvaio_chord_show_annotations')).toBeNull();
  });

  it('offers no button when the sheet has no annotation', () => {
    renderReader('[C]Santo [G]Senhor');
    expect(screen.queryByRole('button', { name: /anotações/ })).toBeNull();
  });

  it('shows the capo in the header only when there is one', () => {
    const { unmount } = renderReader(CONTENT, 2);
    expect(screen.getByTestId('reader-capo').textContent).toBe(' · Capo 2ª casa');
    unmount();
    renderReader(CONTENT, 0);
    expect(screen.queryByTestId('reader-capo')).toBeNull();
  });
});
