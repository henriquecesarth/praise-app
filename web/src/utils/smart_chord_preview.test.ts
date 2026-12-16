import { describe, expect, it } from 'vitest';
import { chordOverLyric } from './smart_chord_preview';

describe('chordOverLyric', () => {
  it('puts each chord above its offset in the lyric', () => {
    expect(chordOverLyric('[G]Santo Se[D]nhor')).toBe('G       D\nSanto Senhor');
  });

  it('pushes chords that would overlap one space apart', () => {
    expect(chordOverLyric('[G][D]Santo')).toBe('G D\nSanto');
  });

  it('keeps lines without chords, blank lines and section headers as they are', () => {
    const text = '[Verso]\n\nSó letra aqui';
    expect(chordOverLyric(text)).toBe(text);
  });

  it('shows a chord that sits at the end of the line', () => {
    expect(chordOverLyric('Amo[C]')).toBe('   C\nAmo');
  });

  it('shows a progression line without lyric as a single row', () => {
    expect(chordOverLyric('[C] [G] [Am]')).toBe('C G Am');
  });

  it('shows an annotation in parentheses on the chord row', () => {
    expect(chordOverLyric('{{2x}}')).toBe('(2x)');
    expect(chordOverLyric('{{^Só voz}}[C]Amo')).toBe('(Só voz) C\nAmo');
  });

  it('handles CRLF', () => {
    expect(chordOverLyric('[C]Amo\r\n[G]Jesus')).toBe('C\nAmo\nG\nJesus');
  });
});
