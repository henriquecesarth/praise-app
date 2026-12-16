import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_annotations.dart';

void main() {
  test('detects annotations', () {
    expect(hasAnnotations('[C]Santo'), isFalse);
    expect(hasAnnotations('{{2x}}\n[C]Santo'), isTrue);
  });

  test('keeps a sheet without annotations as it is', () {
    const text = '[Verso]\n[C]Santo [G]Senhor\r\n\nDigno';
    expect(withoutAnnotations(text), text);
  });

  test(
    'drops lines that held only annotations and inline marks, keeping chords and lyrics',
    () {
      expect(
        withoutAnnotations(
          '[Refrão]\n{{2x}}\n{{Só voz}}[C]Santo [G]Senhor\n[Am]Digno{{^Pausa}}\n{{a}}{{b}}',
        ),
        '[Refrão]\n[C]Santo [G]Senhor\n[Am]Digno',
      );
    },
  );

  test('keeps blank lines and CRLF on the other lines', () {
    expect(withoutAnnotations('A\r\n{{x}}\r\n\r\nB'), 'A\r\n\r\nB');
  });
}
