import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/smart_chord_visual_editor.dart';

class _Host extends StatefulWidget {
  final String initial;
  final String originalKey;
  final List<String> log;
  const _Host({super.key, required this.initial, this.originalKey = 'C', required this.log});

  @override
  State<_Host> createState() => _HostState();
}

class _HostState extends State<_Host> {
  late String content = widget.initial;

  void replace(String value) => setState(() => content = value);

  @override
  Widget build(BuildContext context) => MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: SmartChordVisualEditor(
              content: content,
              originalKey: widget.originalKey,
              onChanged: (value) {
                widget.log.add(value);
                setState(() => content = value);
              },
            ),
          ),
        ),
      );
}

void main() {
  late List<String> log;
  setUp(() => log = []);

  Future<void> pumpHost(WidgetTester tester, String initial, {String key = 'C', Key? hostKey}) async {
    tester.view.physicalSize = const Size(1200, 2000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(_Host(key: hostKey, initial: initial, originalKey: key, log: log));
    await tester.pumpAndSettle();
  }

  Finder chip(String chord) => find.descendant(
        of: find.byKey(const ValueKey('smart_chord_visual_editor')),
        matching: find.text(chord),
      );

  testWidgets('shows the section header and the chords above their syllables', (tester) async {
    await pumpHost(tester, '[Refrão]\nSan[C]to Se[G]nhor');
    expect(find.text('REFRÃO'), findsOneWidget);
    expect(find.text('C'), findsOneWidget);
    expect(find.text('G'), findsOneWidget);
    expect(find.text('to'), findsOneWidget);
  });

  testWidgets('keeps each chord as narrow as the chord and above its syllable', (tester) async {
    await pumpHost(tester, 'San[C]to Se[G]nhor');
    final editorWidth = tester.getSize(find.byKey(const ValueKey('smart_chord_visual_editor'))).width;

    for (final (chord, syllable) in [('C', 'to'), ('G', 'nhor')]) {
      final chordBox = tester.getRect(chip(chord));
      final syllableBox = tester.getRect(find.text(syllable));
      // Not a full-width strip with the chord centered on the screen.
      final chipBox = tester.getRect(
        find.ancestor(of: chip(chord), matching: find.byType(Container)).first,
      );
      expect(chipBox.width, lessThan(editorWidth / 4), reason: 'chip $chord');
      // Directly above its syllable, not on a line of its own far away.
      expect(chordBox.bottom, lessThanOrEqualTo(syllableBox.top + 1), reason: 'chord $chord');
      expect(syllableBox.top - chordBox.bottom, lessThan(40), reason: 'chord $chord');
      expect((chordBox.center.dx - syllableBox.center.dx).abs(), lessThan(60), reason: 'chord $chord');
    }
    // The whole line stays on one row: "San" and "to" share the same baseline band.
    expect((tester.getRect(find.text('San')).center.dy - tester.getRect(find.text('to')).center.dy).abs(), lessThan(4));
  });

  testWidgets('places a chord picked from the harmonic field of the key', (tester) async {
    await pumpHost(tester, 'Santo Senhor', key: 'G');
    await tester.tap(find.text('Se'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_Em')));
    await tester.pumpAndSettle();
    expect(log.last, 'Santo [Em]Senhor');
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);
  });

  testWidgets('adds a typed chord and refuses one the grammar rejects', (tester) async {
    await pumpHost(tester, 'Santo');
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('chord_input')), 'banana');
    await tester.pump();
    expect(find.text('Acorde não reconhecido.'), findsOneWidget);
    expect(tester.widget<FilledButton>(find.byKey(const ValueKey('chord_apply'))).onPressed, isNull);
    await tester.enterText(find.byKey(const ValueKey('chord_input')), 'Am7/G');
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('chord_apply')));
    await tester.pumpAndSettle();
    expect(log.last, '[Am7/G]Santo');
  });

  testWidgets('moves a chord one syllable with the buttons and removes it', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    await tester.tap(chip('C'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('chord_shift_right')));
    await tester.pumpAndSettle();
    expect(log.last, 'San[C]to Senhor');
    await tester.tap(find.byKey(const ValueKey('chord_shift_right')));
    await tester.pumpAndSettle();
    expect(log.last, 'Santo [C]Senhor');
    await tester.tap(find.byKey(const ValueKey('chord_shift_left')));
    await tester.pumpAndSettle();
    expect(log.last, 'San[C]to Senhor');
    await tester.tap(find.byKey(const ValueKey('chord_remove')));
    await tester.pumpAndSettle();
    expect(log.last, 'Santo Senhor');
  });

  testWidgets('keeps the right chord selected after a shift when the same chord repeats', (tester) async {
    await pumpHost(tester, '[C]a [C]b [C]c');
    await tester.tap(chip('C').first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('chord_shift_right')));
    await tester.pumpAndSettle();
    expect(log.last, 'a [C][C]b [C]c');
    await tester.tap(find.byKey(const ValueKey('chord_remove')));
    await tester.pumpAndSettle();
    expect(log.last, 'a [C]b [C]c');
  });

  testWidgets('moves a chord with a long press and drag onto another syllable', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    final gesture = await tester.startGesture(tester.getCenter(chip('C')));
    await tester.pump(kLongPressTimeout + const Duration(milliseconds: 100));
    await gesture.moveTo(tester.getCenter(find.text('nhor')));
    await tester.pump();
    await gesture.up();
    await tester.pumpAndSettle();
    expect(log.last, 'Santo Se[C]nhor');
  });

  testWidgets('undoes and redoes with the buttons', (tester) async {
    await pumpHost(tester, 'Santo');
    expect(tester.widget<OutlinedButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNull);
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(log.last, '[C]Santo');
    await tester.tap(find.byKey(const ValueKey('visual_undo')));
    await tester.pumpAndSettle();
    expect(log.last, 'Santo');
    expect(tester.widget<OutlinedButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNull);
    await tester.tap(find.byKey(const ValueKey('visual_redo')));
    await tester.pumpAndSettle();
    expect(log.last, '[C]Santo');
  });

  testWidgets('starts a fresh history when the content is replaced from outside', (tester) async {
    final key = GlobalKey<_HostState>();
    await pumpHost(tester, 'Santo', hostKey: key);
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(tester.widget<OutlinedButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNotNull);
    key.currentState!.replace('Outra letra');
    await tester.pumpAndSettle();
    expect(tester.widget<OutlinedButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNull);
  });

  testWidgets('keeps annotations, CRLF, blank lines, bar progressions and tablature', (tester) async {
    await pumpHost(tester, '[Intro]\r\n[| C | G |]\r\n\r\ne|---0---|\r\n{{2x}}Santo');
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(log.last, '[Intro]\r\n[| C | G |]\r\n\r\ne|---0---|\r\n{{2x}}[C]Santo');
  });

  testWidgets('tells the user when an edit cannot be applied and leaves the text alone', (tester) async {
    // "[Refrão]" is not a section header here (an annotation shares the line), so a chord inside it would be lost on reload.
    await pumpHost(tester, '{{2x}}[Refrão]');
    await tester.tap(find.text('frão]'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(find.text('Não foi possível aplicar essa alteração aqui.'), findsOneWidget);
    expect(log, isEmpty);
    await tester.tap(find.text('[Re'));
    await tester.pumpAndSettle();
    expect(find.text('Não foi possível aplicar essa alteração aqui.'), findsNothing);
  });

  testWidgets('touch targets are at least 48 dp', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    await tester.tap(chip('C'));
    await tester.pumpAndSettle();
    final editor = find.byKey(const ValueKey('smart_chord_visual_editor'));
    for (final target in find.descendant(of: editor, matching: find.byType(InkWell)).evaluate()) {
      expect(tester.getSize(find.byWidget(target.widget)).height, greaterThanOrEqualTo(48));
    }
    for (final key in ['chord_shift_left', 'chord_shift_right', 'chord_remove', 'chord_close', 'chord_apply', 'field_C', 'visual_undo']) {
      final size = tester.getSize(find.byKey(ValueKey(key)));
      expect(size.height, greaterThanOrEqualTo(48), reason: key);
      expect(size.width, greaterThanOrEqualTo(48), reason: key);
    }
  });

  testWidgets('explains how to start when there is no text yet', (tester) async {
    await pumpHost(tester, '');
    expect(find.textContaining('modo Texto'), findsOneWidget);
  });

  group('annotations', () {
    testWidgets(
      'adds a line annotation from a suggestion, saved as {{...}} at the start of the line',
      (tester) async {
        await pumpHost(tester, 'Santo Senhor');
        await tester.tap(find.byKey(const ValueKey('annot_add_line_0')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('annotation_picker')), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('annot_suggestion_Só voz')));
        await tester.pumpAndSettle();
        expect(log.last, '{{Só voz}}Santo Senhor');
        expect(find.byKey(const ValueKey('annotation_picker')), findsNothing);
      },
    );

    testWidgets('edits and removes an existing line annotation', (
      tester,
    ) async {
      await pumpHost(tester, '{{2x}}Santo Senhor');
      await tester.tap(find.byKey(const ValueKey('annot_line_0')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const ValueKey('annot_input')),
        'Entra a bateria',
      );
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('annot_apply')));
      await tester.pumpAndSettle();
      expect(log.last, '{{Entra a bateria}}Santo Senhor');

      await tester.tap(find.byKey(const ValueKey('annot_line_0')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('annot_remove')));
      await tester.pumpAndSettle();
      expect(log.last, 'Santo Senhor');
    });

    testWidgets(
      'puts the annotation of a part on its own line below the header',
      (tester) async {
        await pumpHost(tester, '[Refrão]\nSanto Senhor');
        await tester.tap(find.byKey(const ValueKey('annot_add_part_0')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('annot_suggestion_2x')));
        await tester.pumpAndSettle();
        expect(log.last, '[Refrão]\n{{2x}}\nSanto Senhor');

        await tester.tap(find.byKey(const ValueKey('annot_part_1')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('annot_remove')));
        await tester.pumpAndSettle();
        expect(log.last, '[Refrão]\nSanto Senhor');
      },
    );

    testWidgets(
      'annotates a part whose header is the last line and keeps CRLF',
      (tester) async {
        await pumpHost(tester, 'Santo\r\n[Final]');
        await tester.tap(find.byKey(const ValueKey('annot_add_part_1')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('annot_suggestion_Pausa')));
        await tester.pumpAndSettle();
        expect(log.last, 'Santo\r\n[Final]\r\n{{Pausa}}');
      },
    );

    testWidgets(
      'offers every suggestion, refuses unsavable text and undo takes the annotation back',
      (tester) async {
        await pumpHost(tester, 'Santo Senhor');
        await tester.tap(find.byKey(const ValueKey('annot_add_line_0')));
        await tester.pumpAndSettle();
        for (final s in [
          '2x',
          'Só voz',
          'Instrumental',
          'Pausa',
          'Ritardando',
          'Sobe ½ tom',
        ]) {
          expect(find.byKey(ValueKey('annot_suggestion_$s')), findsOneWidget);
        }
        await tester.enterText(
          find.byKey(const ValueKey('annot_input')),
          'a}}b',
        );
        await tester.pump();
        expect(
          tester
              .widget<FilledButton>(find.byKey(const ValueKey('annot_apply')))
              .onPressed,
          isNull,
        );
        expect(log, isEmpty);

        await tester.tap(find.byKey(const ValueKey('annot_suggestion_Pausa')));
        await tester.pumpAndSettle();
        expect(log.last, '{{Pausa}}Santo Senhor');
        await tester.tap(find.byKey(const ValueKey('visual_undo')));
        await tester.pumpAndSettle();
        expect(log.last, 'Santo Senhor');
      },
    );
  });
}
