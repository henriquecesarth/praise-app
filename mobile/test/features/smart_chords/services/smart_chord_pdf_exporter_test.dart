import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord.dart';
import 'package:louvaio_mobile/features/smart_chords/services/smart_chord_pdf_exporter.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  SmartChord buildSampleChord({
    String title = 'Graça Infinita (Versão Culto)',
    String? artistName = 'Ministério LouvAIO',
    String originalKey = 'G',
    int? capo = 2,
    required String content,
  }) {
    return SmartChord(
      id: 'chord-pdf-1',
      userId: 'user-1',
      title: title,
      artistName: artistName,
      originalKey: originalKey,
      capo: capo,
      content: content,
      createdAt: '2026-10-22T00:00:00.000Z',
      updatedAt: '2026-10-22T00:00:00.000Z',
    );
  }

  test('a chord that hangs past the last syllable of a row never crosses the right margin', () {
    // Many one-letter words, each ending in a wide chord over a one-letter syllable.
    final content = List.generate(40, (i) => '[Am7/G#13]a').join(' ');
    final text = latin1.decode(SmartChordPdfBuilder.build(
      SmartChordPdfDocumentOptions(
        chord: buildSampleChord(content: content),
        semitones: 0,
        currentKey: 'C',
      ),
    ));
    final entries = RegExp(r'([0-9.]+) Tf\n[^\n]*\n1 0 0 1 ([0-9.]+) [0-9.]+ Tm\n\((Am7/G#13)\) Tj')
        .allMatches(text)
        .toList();
    expect(entries, isNotEmpty);
    const right = SmartChordPdfBuilder.pageWidth - SmartChordPdfBuilder.marginX;
    for (final entry in entries) {
      final size = double.parse(entry.group(1)!);
      final x = double.parse(entry.group(2)!);
      // 0.5 em per character is a floor for any of the fonts used.
      expect(x + 'Am7/G#13'.length * size * 0.5, lessThanOrEqualTo(right + 0.5));
    }
  });

  // Positions and sizes of the text drawn with [text], read from the page streams.
  List<({double x, double y, double size, String color})> drawsOf(String pdf, String text) {
    final escaped = RegExp.escape(text);
    return [
      for (final m in RegExp(
              '([0-9.]+) Tf\\n([^\\n]*) rg\\n1 0 0 1 ([0-9.]+) ([0-9.]+) Tm\\n\\($escaped\\) Tj')
          .allMatches(pdf))
        (
          x: double.parse(m.group(3)!),
          y: double.parse(m.group(4)!),
          size: double.parse(m.group(1)!),
          color: m.group(2)!,
        ),
    ];
  }

  // Every text drawn on the pages, with the length of what is shown (PDF escapes \( \) and \ddd count as one character).
  List<({double x, double y, double size, int length, String text})> allDraws(String pdf) {
    return [
      for (final m in RegExp('([0-9.]+) Tf\\n[^\\n]*rg\\n1 0 0 1 ([0-9.]+) ([0-9.]+) Tm\\n\\((.*?)\\) Tj').allMatches(pdf))
        (
          x: double.parse(m.group(2)!),
          y: double.parse(m.group(3)!),
          size: double.parse(m.group(1)!),
          length: m.group(4)!.replaceAll(RegExp(r'\\(\d{3}|.)'), '_').length,
          text: m.group(4)!,
        ),
    ];
  }

  String pdfOf(String content, {String font = 'monospace', int semitones = 0, bool markerEnabled = false, String marker = ''}) =>
      latin1.decode(SmartChordPdfBuilder.build(SmartChordPdfDocumentOptions(
        chord: buildSampleChord(title: 'Sample', content: content),
        semitones: semitones,
        currentKey: 'C',
        chordFont: font,
        lineSpacingPx: 0,
        markerEnabled: markerEnabled,
        markerText: marker,
      )));

  test('uses the web page box and colours: 10 mm margins, black text, grey header labels', () {
    final pdf = pdfOf('[C]Aba [G]Pai');
    const margin = 28.346;
    final titles = drawsOf(pdf, 'Sample');
    expect(titles, isNotEmpty);
    expect(titles.first.x, closeTo(margin, 0.01));
    expect(titles.first.size, closeTo(12.0, 0.01)); // 16 px
    expect(titles.first.color, '0.000 0.000 0.000');
    final artist = drawsOf(pdf, 'Artista:');
    expect(artist.single.size, closeTo(9.75, 0.01)); // 13 px
    expect(artist.single.color, '0.333 0.333 0.333'); // #555
    expect(pdf, isNot(contains('0.620 0.267 0.153'))); // no terracotta chords
    expect(pdf, isNot(contains('Página')));
  });

  test('a progression that wraps has normal spacing between its rows (same as the web PDF)', () {
    final bars = List.filled(6, '| G7M (D) | D | Am7 (G7M) | G7M').join(' ');
    final pdf = pdfOf('Intro: $bars |');
    final ys = <double>{
      for (final m in RegExp(r'1 0 0 1 ([0-9.]+) ([0-9.]+) Tm\n\(([^)]*\|[^)]*)\) Tj').allMatches(pdf))
        double.parse(m.group(2)!),
    }.toList()
      ..sort((a, b) => b.compareTo(a));
    expect(ys.length, greaterThanOrEqualTo(3), reason: 'the Intro breaks into several rows');
    // Row pitch: 1,4 lines of 9,75 pt plus a 2 px gap; the chord row gap of font+7 px is not used.
    for (var i = 1; i < ys.length; i++) {
      expect(ys[i - 1] - ys[i], closeTo(1.4 * 9.75 + 2 * 0.75, 0.06));
    }
  });

  test('draws the chord over its syllable with real font metrics', () {
    // Arial maps to Helvetica: "Aba " is 667+556+556+278 = 2057 units at 9.75 pt.
    final pdf = pdfOf('[C]Aba [G]Pai', font: 'Arial');
    final aba = drawsOf(pdf, 'Aba ').single;
    final pai = drawsOf(pdf, 'Pai').single;
    final c = drawsOf(pdf, 'C').firstWhere((d) => d.size < 9.75);
    final g = drawsOf(pdf, 'G').firstWhere((d) => d.size < 9.75);
    expect(pai.x - aba.x, closeTo(2057 * 9.75 / 1000, 0.05), reason: 'no space is opened');
    expect(c.x, closeTo(aba.x + 0.75, 0.01)); // 1 px of chord padding
    expect(g.x, closeTo(pai.x + 0.75, 0.01));
    expect(c.y, greaterThan(aba.y), reason: 'the chord sits above the lyric');
  });

  test('a word is never split: the second chord inside it moves right, the lyric stays', () {
    final pdf = pdfOf('[Am7/G#13]a[Bm7/F#11]b', font: 'monospace');
    final word = drawsOf(pdf, 'ab').single;
    final chord1 = drawsOf(pdf, 'Am7/G#13').single;
    final chord2 = drawsOf(pdf, 'Bm7/F#11').single;
    expect(word.x, closeTo(chord1.x - 0.75, 0.01), reason: 'the lyric did not move');
    expect(chord2.x - (chord1.x + 'Am7/G#13'.length * 0.6 * chord1.size + 1.5), greaterThanOrEqualTo(4.0));
  });

  test('between words the space is opened before the cell, and the lyric of a word stays whole', () {
    final pdf = pdfOf('[Am7/G#13]a [Bm7/F#11]b', font: 'monospace');
    final a = drawsOf(pdf, 'a ').single;
    final b = drawsOf(pdf, 'b').single;
    final chord1 = drawsOf(pdf, 'Am7/G#13').single;
    final chord2 = drawsOf(pdf, 'Bm7/F#11').single;
    expect(chord2.x - (chord1.x + 'Am7/G#13'.length * 0.6 * chord1.size + 1.5), greaterThanOrEqualTo(4.0));
    expect(b.x, greaterThan(a.x + 2 * 0.6 * 9.75), reason: 'the next word moved to make room');
  });

  test('chords of one line never overlap, in every key, and a word is not split (Maravilha, salvador)', () {
    const content = 'Tu es [G7M]sal[D]vador de [Em7]todo coracao e [C9]Rei ![C7M]\n'
        'Ma[F#m7(b5)/A]ra[G#m7(b5)/B]vi[C#m7(b5)/E]lha[F#m7(b5)/A]\n'
        '[C]A[G]le[Am]lu[F]ia a[Dm7]le[G7(b13)]lu[C7M(9)]ia\n'
        'Senhor [Am7]Jesus[D/F#] [G7M]Rei[F#m7(b5)/A]\n'
        'Santo e o [Bbm7(b5)/Ab]Se[Ebm7/Gb]nhor, [Abmaj7(#11)]Rei do [Dbm7(b5)/Fb]universo todo [Gb7M]';
    for (var semitones = 0; semitones < 12; semitones++) {
      final pdf = pdfOf(content, font: 'monospace', semitones: semitones);
      // Courier: 0.6 em per character. Chords are the smaller, bold runs.
      final chords = [
        for (final d in allDraws(pdf))
          if (d.size < 9.75 && RegExp(r'^[A-G][#b]?[A-Za-z0-9#/\\()]*$').hasMatch(d.text)) d
      ];
      expect(chords.length, greaterThan(20));
      final rows = <String, List<({double x, double end})>>{};
      for (final d in chords) {
        rows.putIfAbsent(d.y.toStringAsFixed(2), () => []).add((x: d.x, end: d.x + d.length * 0.6 * d.size));
      }
      for (final row in rows.values) {
        row.sort((p, q) => p.x.compareTo(q.x));
        for (var i = 1; i < row.length; i++) {
          expect(row[i].x, greaterThanOrEqualTo(row[i - 1].end - 0.01), reason: 'two chords overlap at +$semitones');
        }
      }
      expect(drawsOf(pdf, 'salvador '), hasLength(1), reason: 'salvador stays whole at +$semitones');
      expect(drawsOf(pdf, 'Maravilha'), hasLength(1), reason: 'Maravilha stays whole at +$semitones');
    }
  });

  test('the chord after the last syllable stays with the last word: both wrap together', () {
    final pdf = pdfOf('${List.filled(14, 'palavra').join(' ')} final [Gb7M]', font: 'monospace');
    final chord = drawsOf(pdf, 'Gb7M').single;
    final word = drawsOf(pdf, 'final ').single;
    expect(chord.y, greaterThan(word.y), reason: 'the chord is above the lyric of its row');
    expect(chord.y - word.y, lessThanOrEqualTo(12.01), reason: 'on the row of the last word, not alone on another one');
    expect((chord.x - word.x).abs(), lessThan(8 * 0.6 * 9.75 + 1), reason: 'next to the last word');
  });

  test('annotations: a line of only annotations is plain black text, ^ goes above the next chord', () {
    final pdf = pdfOf('{{Só violão}}\n{{^Entrada: baixo}}\n[C]Aba');
    final line = drawsOf(pdf, 'S\\363 viol\\343o');
    expect(line, hasLength(1));
    expect(line.single.size, closeTo(9.75, 0.01));
    expect(line.single.color, '0.000 0.000 0.000');
    final note = drawsOf(pdf, 'baixo').single;
    final chord = drawsOf(pdf, 'C').firstWhere((d) => d.size < 9.75);
    expect(note.y, greaterThan(chord.y));
    expect(note.size, lessThan(9.75));
    expect(pdf, isNot(contains('Entrada')));
  });

  test('the header has no capo entry when the sheet has no capo', () {
    final pdf = latin1.decode(SmartChordPdfBuilder.build(SmartChordPdfDocumentOptions(
      chord: buildSampleChord(title: 'Sample', capo: null, content: '[C]Aba'),
      semitones: 0,
      currentKey: 'C',
      chordFont: 'monospace',
      lineSpacingPx: 0,
    )));
    expect(pdf, contains('(Tom:) Tj'));
    expect(pdf, isNot(contains('Capo')));
  });

  test('renderPdfPages returns the platform pages, and null when the platform cannot draw', () async {
    const channel = MethodChannel('com.louvaio.mobile/pdf_export_render_test');
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    final bytes = SmartChordPdfBuilder.build(SmartChordPdfDocumentOptions(
      chord: buildSampleChord(title: 'Sample', content: '[C]Aba'),
      semitones: 0,
      currentKey: 'C',
      chordFont: 'monospace',
      lineSpacingPx: 0,
    ));
    MethodCall? seen;
    messenger.setMockMethodCallHandler(channel, (call) async {
      seen = call;
      return <Uint8List>[Uint8List.fromList([1, 2]), Uint8List.fromList([3])];
    });
    const exporter = SmartChordPdfExporter(channel: channel);
    final pages = await exporter.renderPdfPages(bytes: bytes, widthPx: 900);
    expect(seen!.method, 'renderPdfPages');
    expect(seen!.arguments['widthPx'], 900);
    expect(pages, hasLength(2));
    expect(pages!.first, [1, 2]);

    messenger.setMockMethodCallHandler(channel, (call) async => throw PlatformException(code: 'X'));
    expect(await exporter.renderPdfPages(bytes: bytes), isNull);
    messenger.setMockMethodCallHandler(channel, null);
    expect(await exporter.renderPdfPages(bytes: bytes), isNull, reason: 'no platform code at all');
  });

  test('a marker is drawn bold on the right of the header, in grey', () {
    final pdf = pdfOf('[C]Aba', markerEnabled: true, marker: 'Culto');
    final marker = drawsOf(pdf, 'Culto').single;
    expect(marker.color, '0.200 0.200 0.200'); // #333
    expect(marker.x, greaterThan(300));
  });

  test('writes the transposed chords with flats when asked, and with sharps otherwise', () {
    final chord = buildSampleChord(
      content: '[G]Santo é o [D/F#]Senhor\n[ ||: G | D | Em7 :|| ]',
    );
    String pdfFor({required bool preferFlats}) => latin1.decode(
          SmartChordPdfBuilder.build(
            SmartChordPdfDocumentOptions(
              chord: chord,
              semitones: 1, // G +1 is Ab major
              preferFlats: preferFlats,
              currentKey: preferFlats ? 'Ab' : 'G#',
            ),
          ),
        );

    final flats = pdfFor(preferFlats: true);
    expect(flats, contains('(Ab) Tj'));
    expect(flats, contains('(Eb/G) Tj'));
    expect(flats, contains('(Eb) Tj'));
    expect(flats, isNot(contains('(G#) Tj')));

    final sharps = pdfFor(preferFlats: false);
    expect(sharps, contains('(G#) Tj'));
    expect(sharps, contains('(D#/G) Tj'));
    expect(sharps, contains('(D#) Tj'));
    expect(sharps, isNot(contains('(Ab) Tj')));
  });

  test('generates structurally valid multi-page A4 %PDF-1.4 with transposed chords, tabs, progressions, annotations, and font selection', () {
    final longVerse = List.generate(
      45,
      (i) => '[G]Linha ${i + 1} [D/F#]adoração com coração e [Em7]graça',
    ).join('\n');

    final content = [
      'Intro:',
      'Intro: (violão leve) [ ||: G | D/F# | Em7 | C9 :|| ]',
      'Sobe a intensidade na entrada da banda',
      'e|---3---2---0-------|',
      'B|---0---3---0---3---|',
      'G|---0---2---0---0---|',
      '[Refrão]',
      '[G]Santo é o [D/F# {dinâmica crescendo}]Senhor, [Em7]digno de [C9]louvor',
      longVerse,
    ].join('\n');

    final chord = buildSampleChord(content: content);

    final bytes = SmartChordPdfBuilder.build(
      SmartChordPdfDocumentOptions(
        chord: chord,
        semitones: 2, // G -> A, D/F# -> E/G#, Em7 -> F#m7, C9 -> D9
        currentKey: 'A',
        chordFont: 'Times New Roman',
        fontSizePt: 11.0,
        lineSpacingPx: 8,
        markerEnabled: true,
        markerText: 'Culto de Domingo',
      ),
    );

    final asciiHeader = latin1.decode(bytes.sublist(0, 8));
    final pdfText = latin1.decode(bytes);

    expect(asciiHeader, startsWith('%PDF-1.4'));
    expect(pdfText, contains('%%EOF'));
    expect(pdfText, contains('xref'));
    expect(pdfText, contains('/MediaBox [0 0 595.28 841.89]'));
    // Multiple pages, and no footer or page numbering (the web export has none).
    final pageCount = int.parse(RegExp(r'/Count (\d+)').firstMatch(pdfText)!.group(1)!);
    expect(pageCount, greaterThanOrEqualTo(2));
    expect(pdfText, isNot(contains('Página')));
    expect(pdfText, isNot(contains('Cifras Inteligentes')));
    // Cross-reference table byte offsets point to real objects
    final startXrefMatch = RegExp(r'startxref\n(\d+)\n%%EOF').firstMatch(pdfText);
    expect(startXrefMatch, isNotNull);
    final xrefPos = int.parse(startXrefMatch!.group(1)!);
    expect(pdfText.substring(xrefPos), startsWith('xref\n'));
    // Transposed chords & progression chords present, original untransposed root progression replaced
    expect(pdfText, contains('(A) Tj'));
    expect(pdfText, contains('(E/G#) Tj'));
    expect(pdfText, contains('(F#m7) Tj'));
    expect(pdfText, contains('(D9) Tj'));
    // Tablature & progression preserved in Courier monospace alongside user's Times font choice
    expect(pdfText, contains('/BaseFont /Courier'));
    expect(pdfText, contains('/BaseFont /Times-Roman'));
    expect(pdfText, contains('(e|---3---2---0-------|) Tj'));
    expect(pdfText, contains('(Intro: \\(viol\\343o leve\\) ) Tj'));
    expect(pdfText, contains('(||:) Tj'));
    expect(pdfText, contains('(:||) Tj'));
    // Custom top marker rendered on page 1
    expect(pdfText, contains('(Culto de Domingo) Tj'));
    // The header is the web one: title, then "Artista:", "Tom:" and, only with a capo, "Capo:".
    expect(pdfText, contains('(Tom:) Tj'));
    expect(pdfText, contains('(Artista:) Tj'));
    expect(pdfText, contains('(Capo:) Tj'));
    expect(pdfText, contains('(2\\252 casa) Tj'));
  });

  test('supports monospace Courier and Helvetica (Arial) font mappings', () {
    final chord = buildSampleChord(content: '[C]Aba [G]Pai');
    final courierPdf = latin1.decode(
      SmartChordPdfBuilder.build(
        SmartChordPdfDocumentOptions(
          chord: chord,
          semitones: 0,
          currentKey: 'C',
          chordFont: 'Courier New',
        ),
      ),
    );
    final arialPdf = latin1.decode(
      SmartChordPdfBuilder.build(
        SmartChordPdfDocumentOptions(
          chord: chord,
          semitones: 0,
          currentKey: 'C',
          chordFont: 'Arial',
        ),
      ),
    );

    expect(courierPdf, contains('/BaseFont /Courier'));
    expect(courierPdf, contains('/F1 '));
    expect(arialPdf, contains('/BaseFont /Helvetica'));
    expect(arialPdf, contains('/F3 '));
  });

  test('SmartChordPdfExporter sanitizes filenames and calls platform MethodChannel for sharePdf and printPdf', () async {
    expect(
      SmartChordPdfExporter.buildPdfFileName('Graça Infinita / Domingo #1'),
      'Graca_Infinita_Domingo_1.pdf',
    );

    const channel = MethodChannel('com.louvaio.mobile/pdf_export_test');
    final recordedCalls = <MethodCall>[];
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, (call) async {
      recordedCalls.add(call);
      return {'status': 'ok'};
    });
    addTearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, null);
    });

    const exporter = SmartChordPdfExporter(channel: channel);
    final bytes = SmartChordPdfBuilder.build(
      SmartChordPdfDocumentOptions(
        chord: buildSampleChord(content: '[G]Glória'),
        semitones: 0,
        currentKey: 'G',
      ),
    );

    await exporter.sharePdf(
      bytes: bytes,
      fileName: 'Glória.pdf',
      title: 'Glória - Tom G',
    );
    await exporter.printPdf(
      bytes: bytes,
      jobName: 'Glória (G)',
    );

    expect(recordedCalls.length, 2);
    expect(recordedCalls[0].method, 'sharePdf');
    expect(recordedCalls[0].arguments['fileName'], 'Glória.pdf');
    expect((recordedCalls[0].arguments['bytes'] as Uint8List).sublist(0, 5), '%PDF-'.codeUnits);
    expect(recordedCalls[1].method, 'printPdf');
    expect(recordedCalls[1].arguments['jobName'], 'Glória (G)');
  });
}
