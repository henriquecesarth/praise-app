import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_lyric_line.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_tap_target.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/musical_progression_line.dart';

void main() {
  for (final font in ['monospace', 'Arial']) {
    testWidgets('wraps before a bar line at the size of the cifra on a narrow screen using $font', (tester) async {
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: Center(child: SizedBox(width: 120,
        child: MusicalProgressionLine(line: 'Intro: (riff viol) [ ||: A | A7M | D | % :|| ]',
          semitones: 2, fontFamily: font, fontSize: 16),
      )))));
      final texts = tester.widgetList<Text>(find.descendant(
        of: find.byType(MusicalProgressionLine), matching: find.byType(Text))).toList();
      // The row is cut only before a `|`: every piece but the first starts with one.
      final pieces = [for (final t in texts) t.textSpan!.toPlainText()];
      expect(pieces.join(), 'Intro: (riff viol)  ||: B | B7M | E | % :|| ');
      expect(pieces.length, greaterThan(1));
      for (final piece in pieces.skip(1)) {
        expect(piece.trimLeft().startsWith('|') || piece.trimLeft().startsWith(':'), isTrue, reason: piece);
      }
      for (final t in texts) {
        expect(t.style!.fontFamily, 'monospace');
        expect(t.style!.fontSize, 16);
      }
      // No horizontal scrolling: it wraps instead of scrolling sideways.
      expect(find.descendant(of: find.byType(MusicalProgressionLine), matching: find.byType(Scrollable)), findsNothing);
      final size = tester.getSize(find.byType(MusicalProgressionLine));
      expect(size.width, lessThanOrEqualTo(120));
      expect(size.height, greaterThan(32));
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('a single bar wider than the line shrinks instead of being cut off', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: Center(child: SizedBox(width: 120,
      child: MusicalProgressionLine(line: '| Am7 G7M D7M C7M Am7 G7M D7M C7M Am7 G7M |',
        semitones: 0, fontFamily: 'monospace', fontSize: 16),
    )))));
    final box = tester.getRect(find.byType(MusicalProgressionLine));
    expect(box.width, lessThanOrEqualTo(120));
    for (final text in tester.widgetList<Text>(find.descendant(
        of: find.byType(MusicalProgressionLine), matching: find.byType(Text)))) {
      final rect = tester.getRect(find.byWidget(text));
      expect(rect.right, lessThanOrEqualTo(box.right + 0.5));
    }
    expect(tester.takeException(), isNull);
  });

  testWidgets('reports the transposed neighbours of the tapped chord', (tester) async {
    ChordNeighbours? progression;
    ChordNeighbours? lyric;
    await tester.pumpWidget(MaterialApp(home: Scaffold(body: Column(children: [
      MusicalProgressionLine(
        line: '[ Bb | Bb/A | Gm ]',
        semitones: 2,
        onChordTap: (_) {},
        onChordNeighbours: (value) => progression = value,
      ),
      ChordLyricLine(
        line: '[Bb]Um [Bb/A]dois [Gm]tres',
        semitones: 2,
        fontSize: 14,
        fontFamily: 'Arial',
        fontFamilyFallback: const [],
        monospace: false,
        onChordTap: (_) {},
        onChordNeighbours: (value) => lyric = value,
      ),
    ]))));

    final targets = tester.widgetList<ChordTapTarget>(find.byType(ChordTapTarget)).toList();
    expect(targets, hasLength(6));
    targets[1].onActivate();
    targets[3].onActivate();

    expect(progression, (previous: 'C', next: 'Am'));
    expect(lyric, (previous: null, next: 'C/B'));
    targets[4].onActivate();
    expect(lyric, (previous: 'C', next: 'Am'));
  });

  group('MusicalProgressionLine onChordTap', () {
    testWidgets('keeps one tappable widget per transposed chord', (tester) async {
      String? tappedChord;
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: MusicalProgressionLine(
            line: 'Intro: [ A | Bm | D ]',
            semitones: 2,
            onChordTap: (chord) => tappedChord = chord,
          ),
        ),
      ));

      final paragraphs = tester.widgetList<Text>(find.byWidgetPredicate(
          (w) => w is Text && w.textSpan != null)).map((t) => t.textSpan!.toPlainText()).join();
      // Each chord is a widget placeholder inside the row.
      expect(paragraphs, 'Intro:  ￼ | ￼ | ￼ ');

      await tester.tap(find.text('B'));
      expect(tappedChord, 'B');
      await tester.tap(find.text('C#m'));
      expect(tappedChord, 'C#m');
    });

    testWidgets('uses the new chord and callback after an update', (tester) async {
      final taps = <String>[];
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: MusicalProgressionLine(
            line: 'Intro: [ C | G ]',
            semitones: 0,
            onChordTap: (chord) => taps.add('old:$chord'),
          ),
        ),
      ));

      await tester.tap(find.text('C'));
      expect(taps, ['old:C']);

      // Update widget with new semitones and callback
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: MusicalProgressionLine(
            line: 'Intro: [ C | G ]',
            semitones: 2,
            onChordTap: (chord) => taps.add('new:$chord'),
          ),
        ),
      ));

      await tester.tap(find.text('D'));
      expect(taps, ['old:C', 'new:D']);

      // Unmount
      await tester.pumpWidget(const SizedBox.shrink());
      expect(tester.takeException(), isNull);
    });
  });
}
