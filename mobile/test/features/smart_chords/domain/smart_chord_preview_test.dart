import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_preview.dart';

// Same cases as web/src/utils/smart_chord_preview.test.ts.
void main() {
  test('puts each chord above its offset in the lyric', () {
    expect(chordOverLyric('[G]Santo Se[D]nhor'), 'G       D\nSanto Senhor');
  });

  test('pushes chords that would overlap one space apart', () {
    expect(chordOverLyric('[G][D]Santo'), 'G D\nSanto');
  });

  test('keeps lines without chords, blank lines and section headers', () {
    const text = '[Verso]\n\nSó letra aqui';
    expect(chordOverLyric(text), text);
  });

  test('shows a chord at the end of the line', () {
    expect(chordOverLyric('Amo[C]'), '   C\nAmo');
  });

  test('shows a progression line without lyric as one row', () {
    expect(chordOverLyric('[C] [G] [Am]'), 'C G Am');
  });

  test('shows an annotation in parentheses on the chord row', () {
    expect(chordOverLyric('{{2x}}'), '(2x)');
    expect(chordOverLyric('{{^Só voz}}[C]Amo'), '(Só voz) C\nAmo');
  });

  test('handles CRLF', () {
    expect(chordOverLyric('[C]Amo\r\n[G]Jesus'), 'C\nAmo\nG\nJesus');
  });
}
