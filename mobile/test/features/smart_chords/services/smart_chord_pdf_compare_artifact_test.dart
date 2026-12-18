import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_annotations.dart';
import 'package:louvaio_mobile/features/smart_chords/services/smart_chord_pdf_exporter.dart';

/// Writes the Android PDF of one reference sheet as files, so it can be compared page by page
/// with the web export of the same sheet. Does nothing unless `PDF_COMPARE_OUT` names a folder
/// (the CI job sets it and uploads the folder as an artifact).
void main() {
  const content = r'''[Intro]
{{Só violão}}
| G7M | D/F# | Em7 | C7M |
[Verso 1]
[G7M]Cantai que o [D/F#]salva[Am7]dor chegou, [C7M]acolha a Terra o Rei
{{Observação: repetir a ponte}}
[Em7]Leais nações, a ele só [D/F#]contentes vos rendei, e cantai com alegria esta linha bem longa que precisa quebrar na largura da página [G]amém
[C7M]Aleluia! [G/B]Aleluia! [Am7]Gratos hinos [D7M]entoai
[Refrão]
{{^Entrada: baixo}}
[G7M]Cantai que o [D/F#]salva[Am7]dor chegou, [C7M]acolha a Terra o Rei
{{Observação: repetir a ponte}}
[Em7]Leais nações, a ele só [D/F#]contentes vos rendei, e cantai com alegria esta linha bem longa que precisa quebrar na largura da página [G]amém
[C7M]Aleluia! [G/B]Aleluia! [Am7]Gratos hinos [D7M]entoai
e|--0h2--3--0--|
B|--3-----3-----|
[Verso 2]
[G7M]Cantai que o [D/F#]salva[Am7]dor chegou, [C7M]acolha a Terra o Rei
{{Observação: repetir a ponte}}
[Em7]Leais nações, a ele só [D/F#]contentes vos rendei, e cantai com alegria esta linha bem longa que precisa quebrar na largura da página [G]amém
[C7M]Aleluia! [G/B]Aleluia! [Am7]Gratos hinos [D7M]entoai
[G7M]Cantai que o [D/F#]salva[Am7]dor chegou, [C7M]acolha a Terra o Rei
{{Observação: repetir a ponte}}
[Em7]Leais nações, a ele só [D/F#]contentes vos rendei, e cantai com alegria esta linha bem longa que precisa quebrar na largura da página [G]amém
[C7M]Aleluia! [G/B]Aleluia! [Am7]Gratos hinos [D7M]entoai
[Final]
[G7M]Cantai que o [D/F#]salva[Am7]dor chegou, [C7M]acolha a Terra o Rei
{{Observação: repetir a ponte}}
[Em7]Leais nações, a ele só [D/F#]contentes vos rendei, e cantai com alegria esta linha bem longa que precisa quebrar na largura da página [G]amém
[C7M]Aleluia! [G/B]Aleluia! [Am7]Gratos hinos [D7M]entoai''';

  test('writes the reference sheet PDFs for the web comparison', () {
    final out = Platform.environment['PDF_COMPARE_OUT'];
    if (out == null || out.isEmpty) return;
    Directory(out).createSync(recursive: true);
    final chord = SmartChord(
      id: 'pdf-compare',
      userId: 'user-1',
      title: 'Cantai que o Salvador chegou',
      artistName: 'HCC',
      originalKey: 'G',
      capo: 2,
      content: content,
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    );
    void write(String name, SmartChord sheet, {String font = 'monospace', int semitones = 0, String key = 'G', bool flats = false}) {
      File('$out/$name.pdf').writeAsBytesSync(SmartChordPdfBuilder.build(
        SmartChordPdfDocumentOptions(
          chord: sheet,
          semitones: semitones,
          preferFlats: flats,
          currentKey: key,
          chordFont: font,
          lineSpacingPx: 0,
        ),
      ));
    }

    write('android-shown', chord);
    write('android-hidden', chord.copyWith(content: withoutAnnotations(content)));
    write('android-arial', chord, font: 'Arial');
    write('android-transposed', chord, semitones: 3, key: 'Bb', flats: true);
    expect(Directory(out).listSync(), isNotEmpty);
  });
}
