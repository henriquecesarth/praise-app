import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_editing.dart' show readerChordGap;
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_parser.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_lyric_line.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_tap_target.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/musical_progression_line.dart';

void main() {
  testWidgets('imported alternative stays associated with lyric during +1 and Original', (tester) async {
    const source = '[C]Amanhece [Am(G)]em luz de[C(add9)/E] ensaio';
    for (final offset in [1, 0]) {
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: ChordLyricLine(
        line: source, semitones: offset, fontSize: 16, fontFamily: 'Georgia',
        fontFamilyFallback: const ['serif'], monospace: false,
      ))));
      final chord = find.text(offset == 1 ? 'A#m(G#)' : 'Am(G)');
      expect(chord, findsOneWidget);
      final fragment = find.ancestor(of: chord, matching: find.byWidgetPredicate((widget) =>
        widget is Stack && widget.key.toString().contains('reader-fragment-'))).first;
      final lyric = find.descendant(of: fragment, matching: find.text('em '));
      expect(lyric, findsOneWidget);
      expect(tester.getTopLeft(chord).dx, closeTo(tester.getTopLeft(lyric).dx, 0.1));
      expect(tester.getBottomLeft(chord).dy, lessThanOrEqualTo(tester.getTopLeft(lyric).dy));
      expect(find.text(offset == 1 ? 'C#(add9)/F' : 'C(add9)/E'), findsOneWidget);
      expect(tester.takeException(), isNull);
    }
  });
  for (final spacing in [0.0, 8.0, 24.0]) {
    for (final width in [360.0, 768.0]) {
      testWidgets('spacing $spacing keeps transposed chord blocks on width $width', (tester) async {
        tester.view.physicalSize = Size(width, 800);
        tester.view.devicePixelRatio = 1;
        await tester.pumpWidget(MaterialApp(home: Scaffold(body: ChordLyricLine(
          line: '[C]Hoje eu quero [G]cantar [Am]com [F]alegria',
          semitones: 2, fontSize: 16, fontFamily: 'Georgia',
          fontFamilyFallback: const ['serif'], monospace: false, spacingPx: spacing,
        ))));
        expect(find.text('D'), findsOneWidget);
        expect(find.text('A'), findsOneWidget);
        expect(find.text('Bm'), findsOneWidget);
        expect(find.text('G'), findsOneWidget);
        expect(tester.takeException(), isNull);
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });
    }
  }

  const source = '[G#m7]a[C#m7]mor [A7M/9]e [F#/A#]fé';
  for (final monospace in [false, true]) {
    for (final offset in [-1, 2]) {
      testWidgets('measured chord associations and gaps in $monospace mode at $offset semitones', (tester) async {
        await tester.pumpWidget(MaterialApp(home: Scaffold(body: Center(child: SizedBox(width: 180,
          child: MediaQuery(data: const MediaQueryData(textScaler: TextScaler.linear(1.3)),
            child: ChordLyricLine(line: source, semitones: offset, fontSize: 18,
              fontFamily: monospace ? 'monospace' : 'Georgia',
              fontFamilyFallback: monospace ? [] : ['serif'], monospace: monospace)),
        )))));
        final fragments = [for (int i = 0; i < 4; i++) find.byKey(ValueKey('reader-fragment-$i'))];
        final chords = ['G#m7', 'C#m7', 'A7M/9', 'F#/A#'];
        final lyrics = ['a', 'mor ', 'e ', 'fé'];
        final chordBounds = <Rect>[];
        for (int i = 0; i < fragments.length; i++) {
          const tierType = Text;
          final tiers = find.descendant(of: fragments[i], matching: find.byType(tierType));
          expect(tiers, findsNWidgets(2));
          final expected = SmartChordParser.transposeChord(chords[i], offset);
          if (monospace) {
            expect(tester.widget<Text>(tiers.at(0)).data, expected);
            expect(tester.widget<Text>(tiers.at(1)).data, lyrics[i]);
          } else {
            expect(tester.widget<Text>(tiers.at(0)).data, expected);
            expect(tester.widget<Text>(tiers.at(1)).data, lyrics[i]);
          }
          Rect chordRect;
          if (monospace) {
            final paragraph = tester.renderObject<RenderParagraph>(find.descendant(
              of: tiers.at(0), matching: find.byType(RichText)));
            final box = paragraph.getBoxesForSelection(TextSelection(baseOffset: 0, extentOffset: expected.length)).first;
            chordRect = Rect.fromLTWH(paragraph.localToGlobal(Offset(box.left, box.top)).dx,
              paragraph.localToGlobal(Offset(box.left, box.top)).dy, box.right - box.left, box.bottom - box.top);
          } else {
            chordRect = tester.getRect(tiers.at(0));
          }
          final lyricRect = tester.getRect(tiers.at(1));
          final fragmentRect = tester.getRect(fragments[i]);
          // Alignment uses layout anchors; glyph boxes include font-specific side bearings.
          // Only a chord inside a word ("mor" of "a|mor") may be moved right of its syllable; the lyric never moves.
          if (i == 1) {
            expect(tester.getRect(tiers.at(0)).left, greaterThanOrEqualTo(lyricRect.left - 0.1));
          } else {
            expect(tester.getRect(tiers.at(0)).left, closeTo(lyricRect.left, 0.1));
          }
          // The chord is drawn over its syllable: the fragment is as wide as its lyric.
          expect(fragmentRect.width, closeTo(lyricRect.width, 0.5));
          expect(lyricRect.top, greaterThanOrEqualTo(chordRect.bottom));
          chordBounds.add(chordRect);
        }
        for (int i = 1; i < chordBounds.length; i++) {
          if ((chordBounds[i].top - chordBounds[i - 1].top).abs() < 1) {
            expect(chordBounds[i].left - chordBounds[i - 1].right, greaterThanOrEqualTo(readerChordGap(18) - 1));
          }
        }
        // The syllables of "amor" cannot wrap independently.
        expect(tester.getTopLeft(fragments[0]).dy, tester.getTopLeft(fragments[1]).dy);
        expect(tester.takeException(), isNull);
      });
    }
  }

  for (final font in ['monospace', 'Courier New']) {
    testWidgets('$font reproduces legacy fixed-width SelectableText wrapping', (tester) async {
      const text = 'Espírito,';
      final style = TextStyle(fontFamily: font, fontSize: 18, height: 1.3,
        fontFamilyFallback: font == 'Courier New' ? ['monospace'] : []);
      final painter = TextPainter(text: TextSpan(text: text, style: style),
        textDirection: TextDirection.ltr)..layout();
      final oldWidth = painter.width.ceilToDouble() + 1;
      painter.dispose();
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: Center(
        child: DefaultTextStyle(style: const TextStyle(letterSpacing: 1.8),
          child: SizedBox(width: oldWidth, child: SelectableText(text, style: style)))))));
      final editable = tester.state<EditableTextState>(find.byType(EditableText)).renderEditable;
      final boxes = editable.getBoxesForSelection(const TextSelection(baseOffset: 0, extentOffset: text.length));
      expect(boxes.map((box) => box.top).toSet().length, greaterThan(1));
      expect(tester.takeException(), isNull);
    });
  }

  for (final font in ['monospace', 'Courier New']) {
    for (final viewport in [320.0, 360.0, 393.0]) {
      for (final scale in [1.0, 1.3]) {
        for (final offset in [-1, 2]) {
          testWidgets('$font words and glyph geometry at $viewport / $scale / $offset', (tester) async {
            const input = '[C]Es[Am]pírito, [F]enche a minha [G]vida. '
              '[C][G#m7(b5)/F#]extraordinária[A7M/9]mente'
              'inconstitucionalissimamenteacentuação';
            await tester.pumpWidget(MaterialApp(home: Scaffold(body: SizedBox(width: viewport,
              child: MediaQuery(data: MediaQueryData(textScaler: TextScaler.linear(scale)),
                // Exercise inherited typography absent from the old standalone painter.
                child: DefaultTextStyle(style: const TextStyle(letterSpacing: 1.8),
                  child: ChordLyricLine(line: input, semitones: offset, fontSize: 18,
                    fontFamily: font, fontFamilyFallback: font == 'Courier New' ? ['monospace'] : [],
                    monospace: true)))))));
            final fragments = find.byWidgetPredicate((widget) => widget is Stack &&
              widget.key.toString().contains('reader-fragment-'));
            final chordBounds = <Rect>[];
            final lyricTexts = <String>[];
            for (var i = 0; i < fragments.evaluate().length; i++) {
              final fragment = find.byKey(ValueKey('reader-fragment-$i'));
              final tiers = find.descendant(of: fragment, matching: find.byType(Text));
              final fragmentRect = tester.getRect(fragment);
              final rects = <Rect>[];
              for (var tier = 0; tier < 2; tier++) {
                final text = tester.widget<Text>(tiers.at(tier));
                final paragraph = tester.renderObject<RenderParagraph>(find.descendant(
                  of: tiers.at(tier), matching: find.byType(RichText)));
                final boxes = paragraph.getBoxesForSelection(TextSelection(
                  baseOffset: 0, extentOffset: text.data!.length));
                expect(boxes, isNotEmpty);
                expect(boxes.map((box) => box.top).toSet(), hasLength(1), reason: text.data);
                final bounds = boxes.map((box) => Rect.fromLTRB(box.left, box.top, box.right, box.bottom))
                  .reduce((a, b) => a.expandToInclude(b));
                final global = bounds.shift(paragraph.localToGlobal(Offset.zero));
                // The chord hangs over its syllable and may pass the fragment's right edge.
                expect(global.left, greaterThanOrEqualTo(fragmentRect.left - 1));
                if (tier == 1) expect(global.right, lessThanOrEqualTo(fragmentRect.right + 1));
                expect(global.bottom, lessThanOrEqualTo(fragmentRect.bottom + 1));
                expect(paragraph.size.height, lessThan(18 * scale * 1.6));
                rects.add(global);
                if (tier == 1) lyricTexts.add(text.data!);
              }
              // A chord inside a word may be shifted right of its syllable; the lyric stays put.
              expect(tester.getRect(tiers.first).left, greaterThanOrEqualTo(tester.getRect(tiers.last).left));
              expect(rects.last.top, greaterThanOrEqualTo(rects.first.bottom));
              chordBounds.add(rects.first);
            }
            expect(lyricTexts.where((text) => text != ' ').join(),
              'Espírito, enche a minha vida. extraordináriamenteinconstitucionalissimamenteacentuação');
            expect(tester.getTopLeft(find.byKey(const ValueKey('reader-fragment-0'))).dy,
              tester.getTopLeft(find.byKey(const ValueKey('reader-fragment-1'))).dy);
            for (var i = 1; i < chordBounds.length; i++) {
              if ((chordBounds[i].top - chordBounds[i - 1].top).abs() < 1) {
                expect(chordBounds[i].left - chordBounds[i - 1].right, greaterThanOrEqualTo(readerChordGap(18) - 1));
              }
            }
            expect(tester.getTopLeft(find.byKey(const ValueKey('reader-word-5'))).dy,
              greaterThan(tester.getTopLeft(find.byKey(const ValueKey('reader-word-0'))).dy));
            final scrolls = tester.stateList<ScrollableState>(find.byType(Scrollable)).toList();
            final overflow = scrolls.lastWhere((state) => state.position.maxScrollExtent > 0);
            final lastTier = find.descendant(of: fragments.last, matching: find.byType(Text)).last;
            final before = tester.getRect(lastTier).right;
            await tester.drag(find.byKey(const ValueKey('reader-word-5')), Offset(-viewport, 0));
            await tester.pumpAndSettle();
            expect(overflow.position.pixels, greaterThan(0));
            overflow.position.jumpTo(overflow.position.maxScrollExtent);
            await tester.pumpAndSettle();
            expect(tester.getRect(lastTier).right, lessThan(before));
            expect(tester.getRect(lastTier).right, lessThanOrEqualTo(viewport + 1));
            final region = tester.state<SelectableRegionState>(find.byType(SelectableRegion));
            region.selectAll(SelectionChangedCause.keyboard);
            await tester.pump();
            final paragraph = tester.renderObject<RenderParagraph>(find.descendant(
              of: lastTier, matching: find.byType(RichText)));
            expect(paragraph.selections, contains(TextSelection(
              baseOffset: 0, extentOffset: tester.widget<Text>(lastTier).data!.length)));
            expect(tester.takeException(), isNull);
          });
        }
      }
    }
  }

  testWidgets('an oversized word scrolls without splitting syllables or overlapping chords', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: SizedBox(width: 40,
      child: ChordLyricLine(line: '[G#m7]a[C#m7]mor', semitones: 0, fontSize: 20,
        fontFamily: 'Georgia', fontFamilyFallback: ['serif'], monospace: false)))));
    final scroll = tester.state<ScrollableState>(find.byType(Scrollable).last);
    expect(scroll.position.maxScrollExtent, greaterThan(0));
    expect(tester.getTopLeft(find.byKey(const ValueKey('reader-fragment-0'))).dy,
      tester.getTopLeft(find.byKey(const ValueKey('reader-fragment-1'))).dy);
    await tester.drag(find.byType(SingleChildScrollView).last, const Offset(-80, 0));
    await tester.pumpAndSettle();
    expect(scroll.position.pixels, greaterThan(0));
    expect(tester.takeException(), isNull);
  });

  for (final line in ['Intro: [ G | D ]', 'Solo: [ Am | D ]', 'Interlúdio: [ ||: G | D | % :|| ]']) {
    testWidgets('$line remains one progression row under transposition', (tester) async {
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: SizedBox(width: 120,
        child: MusicalProgressionLine(line: line, semitones: 2)))));
      // The row wraps only before a bar line; its pieces put together are the whole row.
      final pieces = tester.widgetList<Text>(find.descendant(of: find.byType(MusicalProgressionLine), matching: find.byType(Text))).toList();
      final plain = pieces.map((t) => t.textSpan!.toPlainText()).join();
      expect(plain, SmartChordParser.progressionTokens(line, 2)!.map((t) => t.text).join());
      expect(plain, isNot(contains('[')));
      for (final piece in find.descendant(of: find.byType(MusicalProgressionLine), matching: find.byType(Text)).evaluate()) {
        expect(tester.getSize(find.byWidget(piece.widget)).height, lessThan(30));
      }
      expect(tester.takeException(), isNull);
    });
  }

  group('ChordLyricLine onChordTap integration and invariant safety', () {
    testWidgets('tapping chord triggers onChordTap callback with transposed chord symbol while preserving 2 Text widgets per fragment and exact alignment', (tester) async {
      String? tappedChord;
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: ChordLyricLine(
            line: '[C]Amanhece [Am]luz',
            semitones: 2,
            fontSize: 16,
            fontFamily: 'Georgia',
            fontFamilyFallback: const ['serif'],
            monospace: false,
            onChordTap: (chord) => tappedChord = chord,
          ),
        ),
      ));

      // Transposed: C -> D, Am -> Bm
      expect(find.text('D'), findsOneWidget);
      expect(find.text('Bm'), findsOneWidget);

      final fragment0 = find.byKey(const ValueKey('reader-fragment-0'));
      final tiers = find.descendant(of: fragment0, matching: find.byType(Text));
      expect(tiers, findsNWidgets(2));

      final chordRect = tester.getRect(tiers.at(0));
      final lyricRect = tester.getRect(tiers.at(1));
      expect(chordRect.left, closeTo(lyricRect.left, 0.1));

      // Check Semantics label
      expect(
        find.byWidgetPredicate((w) => w is Semantics && w.properties.label == 'Ver diagrama do acorde D'),
        findsOneWidget,
      );
      expect(
        find.byWidgetPredicate((w) => w is Semantics && w.properties.label == 'Ver diagrama do acorde Bm'),
        findsOneWidget,
      );

      // Tap on D
      await tester.tap(find.text('D'));
      await tester.pump();
      expect(tappedChord, 'D');

      // Tap on Bm
      await tester.tap(find.text('Bm'));
      await tester.pump();
      expect(tappedChord, 'Bm');

      expect(tester.takeException(), isNull);
    });
  });

  group('chord over the syllable (same rule as the editor)', () {
    testWidgets('a chord wider than its syllable hangs over the next one without widening the lyric, and a tap on the overhang still opens it', (tester) async {
      String? tapped;
      await tester.pumpWidget(MaterialApp(home: Scaffold(body: ChordHitSlopScope(
        child: ChordLyricLine(
          line: '[D/F#]a mor', semitones: 0, fontSize: 16, fontFamily: 'Georgia',
          fontFamilyFallback: const ['serif'], monospace: false,
          onChordTap: (chord) => tapped = chord)))));
      final fragment = find.byKey(const ValueKey('reader-fragment-0'));
      expect(tester.getSize(fragment).width, closeTo(tester.getSize(find.text('a ')).width, 0.5));
      final chordRect = tester.getRect(find.text('D/F#'));
      expect(chordRect.right, greaterThan(tester.getRect(fragment).right));
      // The second syllable starts right after the first: no space opened.
      expect(tester.getTopLeft(find.byKey(const ValueKey('reader-fragment-1'))).dx,
        closeTo(tester.getRect(fragment).right, 0.5));
      await tester.tapAt(Offset(chordRect.right - 3, chordRect.center.dy));
      await tester.pump();
      expect(tapped, 'D/F#');
    });

    testWidgets('two chords that would touch get only the space they need', (tester) async {
      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: ChordLyricLine(
        line: '[G#m7]a[C#m7]mor', semitones: 0, fontSize: 16, fontFamily: 'Georgia',
        fontFamilyFallback: ['serif'], monospace: false))));
      final first = tester.getRect(find.text('G#m7'));
      final second = tester.getRect(find.text('C#m7'));
      // Widths are measured rounded up, so the drawn gap can be a little wider than the minimum.
      expect(second.left - first.right, closeTo(readerChordGap(16), 1.5));
    });
  });
}
