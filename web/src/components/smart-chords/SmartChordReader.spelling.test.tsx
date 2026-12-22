import { fireEvent, render, screen } from '@testing-library/react';
import { openAa } from './chord-screens.test-helpers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SmartChordReader } from './SmartChordReader';

function renderReader(originalKey: string, content: string, semitones: number) {
  return render(
    <SmartChordReader
      title="Cifra"
      selectedArtistName="Artista"
      originalKey={originalKey}
      currentKeyTransposed={originalKey}
      content={content}
      semitones={semitones}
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

describe('SmartChordReader chord spelling', () => {
  beforeEach(() => window.localStorage.clear());

  it('writes flats when the transposed key is a flat key', () => {
    renderReader('A', '[A]Luz [D]sobre', 1); // A +1 = Bb major
    expect(screen.getByRole('button', { name: /^Editar acorde Bb na linha/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Editar acorde Eb na linha/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar acorde A# na linha/ })).toBeNull();
  });

  it('keeps sharps in a sharp key', () => {
    renderReader('E', '[E]Luz [A]sobre', 2); // E +2 = F# major
    expect(screen.getByRole('button', { name: /^Editar acorde F# na linha/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Editar acorde Gb na linha/ })).toBeNull();
  });

  it('follows the user choice and keeps it for the next visit', () => {
    const { unmount } = renderReader('A', '[A]Luz [D]sobre', 1);
    fireEvent.change((openAa(), screen.getByTestId('chord-spelling-select')), { target: { value: 'sharps' } });
    expect(screen.getByRole('button', { name: /^Editar acorde A# na linha/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Editar acorde D# na linha/ })).toBeInTheDocument();
    expect(window.localStorage.getItem('louvaio_chord_spelling')).toBe('sharps');
    unmount();

    renderReader('A', '[A]Luz [D]sobre', 1);
    expect((openAa(), screen.getByTestId('chord-spelling-select'))).toHaveValue('sharps');
    expect(screen.getByRole('button', { name: /^Editar acorde A# na linha/ })).toBeInTheDocument();

    fireEvent.change((openAa(), screen.getByTestId('chord-spelling-select')), { target: { value: 'flats' } });
    expect(screen.getByRole('button', { name: /^Editar acorde Bb na linha/ })).toBeInTheDocument();
  });

  it('forces flats even in a sharp key', () => {
    window.localStorage.setItem('louvaio_chord_spelling', 'flats');
    renderReader('E', '[E]Luz', 6); // E +6 = A#, written Bb because the user forces flats
    expect(screen.getByRole('button', { name: /^Editar acorde Bb na linha/ })).toBeInTheDocument();
  });
});
