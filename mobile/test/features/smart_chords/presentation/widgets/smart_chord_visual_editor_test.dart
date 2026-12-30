import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_editing.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/musical_progression_line.dart';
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
  final controller = SmartChordEditorController();

  void replace(String value) => setState(() => content = value);

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        home: Scaffold(
          appBar: AppBar(
            actions: [
              ListenableBuilder(
                listenable: controller,
                builder: (context, _) => Row(
                  children: [
                    IconButton(
                      key: const ValueKey('visual_undo'),
                      icon: const Icon(Icons.undo),
                      onPressed: controller.canUndo ? controller.undo : null,
                    ),
                    IconButton(
                      key: const ValueKey('visual_redo'),
                      icon: const Icon(Icons.redo),
                      onPressed: controller.canRedo ? controller.redo : null,
                    ),
                  ],
                ),
              ),
            ],
          ),
          body: SingleChildScrollView(
            child: SmartChordVisualEditor(
              content: content,
              originalKey: widget.originalKey,
              controller: controller,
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

  // Opens the picker of a syllable and closes it by tapping outside the sheet:
  // the line stays the active one, which is the one that shows its note icon.
  Future<void> touchLine(WidgetTester tester, String syllable) async {
    await tester.tap(find.text(syllable));
    await tester.pumpAndSettle();
    await tester.tapAt(const Offset(10, 300));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);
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

  testWidgets('shows whole words: the syllables of a word touch each other', (tester) async {
    await pumpHost(tester, 'Contentes Vos');
    final con = tester.getRect(find.text('Con'));
    final ten = tester.getRect(find.text('ten'));
    final tes = tester.getRect(find.text('tes'));
    expect((ten.left - con.right).abs(), lessThan(0.5));
    expect((tes.left - ten.right).abs(), lessThan(0.5));
    // The word is a single piece for the eye, separated from the next word by a space only.
    expect(find.text('Vos'), findsOneWidget);
  });

  testWidgets('a chord wider than its syllable overhangs without widening the word', (tester) async {
    await pumpHost(tester, '[Am7]casa');
    final ca = tester.getRect(find.text('ca'));
    final sa = tester.getRect(find.text('sa'));
    final chordBox = tester.getRect(
      find.ancestor(of: chip('Am7'), matching: find.byType(Container)).first,
    );
    expect(chordBox.width, greaterThan(ca.width), reason: 'the chord is wider than "ca"');
    // The chip's padding and border (7) hang to the left, so the chord text starts at the syllable.
    expect(chordBox.left, closeTo(ca.left - 7, 0.5));
    expect((sa.left - ca.right).abs(), lessThan(0.5), reason: 'the word is not widened');
  });

  testWidgets('space is opened only when two chords would touch, and only what is needed', (tester) async {
    await pumpHost(tester, '[Am7]a [C]sa');
    final first = tester.getRect(
      find.ancestor(of: chip('Am7'), matching: find.byType(Container)).first,
    );
    final second = tester.getRect(
      find.ancestor(of: chip('C'), matching: find.byType(Container)).first,
    );
    expect(second.left - first.right, closeTo(readerChordGap(17), 0.5));
    // The syllable under the first chord keeps its own width.
    expect(tester.getRect(find.text('a')).width, lessThan(first.width));
  });

  testWidgets('the note icon shows only on the line being edited, in a fixed column before the lyric', (tester) async {
    await pumpHost(tester, 'Santo\n[C]Senhor');
    expect(find.byKey(const ValueKey('annot_add_line_0')), findsNothing);
    expect(find.byKey(const ValueKey('annot_add_line_1')), findsNothing);
    await touchLine(tester, 'San');
    expect(find.byKey(const ValueKey('annot_add_line_1')), findsNothing);
    final first = tester.getRect(find.byKey(const ValueKey('annot_add_line_0')));
    expect(first.right, lessThanOrEqualTo(tester.getRect(find.text('San')).left + 0.5));
    await touchLine(tester, 'Se');
    expect(find.byKey(const ValueKey('annot_add_line_0')), findsNothing);
    final second = tester.getRect(find.byKey(const ValueKey('annot_add_line_1')));
    expect(second.left, closeTo(first.left, 0.5));
  });

  testWidgets('a known part name with accent and hyphen is one label piece', (tester) async {
    await pumpHost(tester, 'Pré-refrão: [| C |]');
    expect(find.textContaining('Pré-refrão:'), findsOneWidget);
  });

  testWidgets('a line that is only a bracketed label is one piece', (tester) async {
    await pumpHost(tester, '{{2x}}[Refrão]');
    expect(find.text('[Refrão]'), findsOneWidget);
  });

  testWidgets('a short lyric ending in a colon is not a label', (tester) async {
    await pumpHost(tester, 'Deus é fiel:');
    expect(find.text('Deus'), findsOneWidget);
    expect(find.text('fiel:'), findsOneWidget);
    expect(find.textContaining('Deus é fiel:'), findsNothing);
  });

  testWidgets('a label such as "Intro:" is one piece, not split into syllables', (tester) async {
    await pumpHost(tester, 'Intro: [| C |]');
    expect(find.textContaining('Intro:'), findsOneWidget);
    expect(find.text('In'), findsNothing);
    expect(find.text('tro:'), findsNothing);
    expect(find.byType(MusicalProgressionLine), findsOneWidget);
  });

  testWidgets('a tap in the gap between two lines goes to the nearest syllable', (tester) async {
    await pumpHost(tester, 'Santo\nSenhor');
    final first = tester.getRect(find.text('San'));
    // Each cell has 2 dp of padding around its text; the gap between lines is 24 dp.
    // 6 dp below the first line, and 6 dp above the second, are inside the invisible touch margins.
    await tester.tapAt(Offset(first.center.dx, first.bottom + 2 + 6));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(log.last, '[C]Santo\nSenhor');

    // The chord added a row above the first line, so the second one moved down: measure it again.
    final second = tester.getRect(find.text('Se'));
    await tester.tapAt(Offset(second.center.dx, second.top - 2 - 6));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_G')));
    await tester.pumpAndSettle();
    expect(log.last, '[C]Santo\n[G]Senhor');
  });

  testWidgets('a tap just above the first line reaches its syllable', (tester) async {
    await pumpHost(tester, 'Santo Senhor');
    final syllable = tester.getRect(find.text('San'));
    // The card has 12 dp of padding above the first line; 8 dp above the cell is inside the touch margin.
    await tester.tapAt(Offset(syllable.center.dx, syllable.top - 2 - 8));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chord_picker')), findsOneWidget);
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

  // Runs one of the custom actions a screen reader offers on a chord: the
  // handler registered in the chord's semantics, as TalkBack would call it.
  void runChordAction(WidgetTester tester, String chord, String label) {
    final semantics = tester
        .widgetList<Semantics>(find.byType(Semantics))
        .firstWhere((s) => s.properties.label == 'Acorde $chord');
    final handler = semantics.properties.customSemanticsActions![CustomSemanticsAction(label: label)];
    expect(handler, isNotNull, reason: label);
    handler!();
  }

  testWidgets('a screen reader moves a chord one syllable with its actions, without opening anything', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    runChordAction(tester, 'C', 'Mover para a sílaba seguinte');
    await tester.pumpAndSettle();
    expect(log.last, 'San[C]to Senhor');
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);
    expect(find.textContaining('movido para a sílaba'), findsOneWidget);
    runChordAction(tester, 'C', 'Mover para a sílaba seguinte');
    await tester.pumpAndSettle();
    expect(log.last, 'Santo [C]Senhor');
    runChordAction(tester, 'C', 'Mover para a sílaba anterior');
    await tester.pumpAndSettle();
    expect(log.last, 'San[C]to Senhor');
  });

  testWidgets('removes a chord with the trash of its picker, which also shows the chord', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    await tester.tap(chip('C'));
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(find.byKey(const ValueKey('chord_current'))).data, 'C');
    await tester.tap(find.byKey(const ValueKey('chord_remove')));
    await tester.pumpAndSettle();
    expect(log.last, 'Santo Senhor');
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);
  });

  testWidgets('the picker closes by tapping outside, by dragging down and by going back', (tester) async {
    await pumpHost(tester, 'Santo Senhor');
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chord_picker')), findsOneWidget);
    // There is no footer with a close button.
    expect(find.text('Fechar'), findsNothing);
    await tester.tapAt(const Offset(10, 300));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);

    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.fling(find.byKey(const ValueKey('chord_picker')), const Offset(0, 600), 2000);
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);

    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);
    expect(log, isEmpty);
  });

  testWidgets('the triads of the key sit in one row and "Mais acordes" adds the sevenths', (tester) async {
    await pumpHost(tester, 'Santo Senhor', key: 'F#');
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    final triads = [for (final d in harmonicField('F#')) d.triad];
    final tops = {for (final t in triads) tester.getRect(find.byKey(ValueKey('field_$t'))).top.round()};
    expect(tops, hasLength(1), reason: 'one row');
    expect(find.byKey(const ValueKey('field_F#7M')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('chord_more')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('field_F#7M')), findsOneWidget);
  });

  testWidgets('a chord name stays whole inside its button even with the largest system font', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await pumpHost(tester, 'Santo Senhor', key: 'F#m');
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    for (final chord in ['F#m', 'G#º']) {
      final button = find.byKey(ValueKey('field_$chord'));
      if (button.evaluate().isEmpty) continue;
      final text = find.descendant(of: button, matching: find.text(chord));
      expect(text, findsOneWidget);
      final box = tester.getRect(button);
      final label = tester.getRect(text);
      expect(label.left, greaterThanOrEqualTo(box.left - 0.5), reason: chord);
      expect(label.right, lessThanOrEqualTo(box.right + 0.5), reason: chord);
    }
    expect(tester.takeException(), isNull);
  });

  testWidgets('the field and the Adicionar button stay above the keyboard', (tester) async {
    await pumpHost(tester, 'Santo Senhor');
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    tester.view.viewInsets = const FakeViewPadding(bottom: 600);
    addTearDown(tester.view.resetViewInsets);
    await tester.pumpAndSettle();
    const keyboardTop = 2000 - 600.0;
    expect(tester.getRect(find.byKey(const ValueKey('chord_input'))).bottom, lessThanOrEqualTo(keyboardTop));
    expect(tester.getRect(find.byKey(const ValueKey('chord_apply'))).bottom, lessThanOrEqualTo(keyboardTop));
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

  testWidgets('holding a chord and letting go in place picks that chord and opens nothing for the syllable below', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    final gesture = await tester.startGesture(tester.getCenter(chip('C')));
    await tester.pump(const Duration(milliseconds: 400));
    await gesture.up();
    await tester.pumpAndSettle();
    expect(log, isEmpty);
    expect(tester.widget<Text>(find.byKey(const ValueKey('chord_current'))).data, 'C');
    expect(find.textContaining('em “San”'), findsOneWidget);
  });

  testWidgets('a finger that moves before the hold scrolls the page and picks nothing up', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    final gesture = await tester.startGesture(tester.getCenter(chip('C')));
    await gesture.moveBy(const Offset(0, -80));
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byKey(const ValueKey('drag_ghost')), findsNothing);
    await gesture.up();
    await tester.pumpAndSettle();
    expect(log, isEmpty);
    expect(find.byKey(const ValueKey('chord_picker')), findsNothing);
  });

  testWidgets('a progression stays inline in the flow of its line', (tester) async {
    await pumpHost(tester, 'Santo [| C | G |] Senhor');
    final progression = tester.getRect(find.byType(MusicalProgressionLine));
    final santo = tester.getRect(find.text('San'));
    final senhor = tester.getRect(find.text('Se'));
    expect((progression.center.dy - santo.center.dy).abs(), lessThan(40), reason: 'same line');
    expect(progression.left, greaterThan(santo.right - 1));
    expect(senhor.left, greaterThanOrEqualTo(progression.right - 1));
  });

  testWidgets('the end "+" of a progression line follows the last bar, not a row of its own', (tester) async {
    // Narrow enough that the bars fill the line, as on the tablet in portrait.
    await pumpHost(tester, 'Intro: [| G7M (D) | D | Am7 (G7M) | G7M | G7M (D) | D | Am7 (C) | C7M |]');
    tester.view.physicalSize = const Size(700, 2000);
    await tester.pumpAndSettle();
    final bars = tester.getRect(find.byType(MusicalProgressionLine));
    final end = tester.getRect(find.text('＋'));
    // The cell is inside the progression block (it travels with the last bar),
    // not beside it or on a row below it.
    expect(end.left, greaterThanOrEqualTo(bars.left));
    expect(end.right, lessThanOrEqualTo(bars.right + 0.5));
    expect(end.top, greaterThanOrEqualTo(bars.top - 4));
    expect(end.bottom, lessThanOrEqualTo(bars.bottom + 4), reason: 'same block as the last bar');
    expect(tester.takeException(), isNull);
  });

  testWidgets('undoes and redoes with the buttons', (tester) async {
    await pumpHost(tester, 'Santo');
    expect(tester.widget<IconButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNull);
    await tester.tap(find.text('San'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(log.last, '[C]Santo');
    await tester.tap(find.byKey(const ValueKey('visual_undo')));
    await tester.pumpAndSettle();
    expect(log.last, 'Santo');
    expect(tester.widget<IconButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNull);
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
    expect(tester.widget<IconButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNotNull);
    key.currentState!.replace('Outra letra');
    await tester.pumpAndSettle();
    expect(tester.widget<IconButton>(find.byKey(const ValueKey('visual_undo'))).onPressed, isNull);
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
    await pumpHost(tester, '{{2x}}[Refrão] [Salvador]');
    await tester.tap(find.text('frão]'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_C')));
    await tester.pumpAndSettle();
    expect(find.text('Não foi possível aplicar essa alteração aqui.'), findsOneWidget);
    expect(log, isEmpty);
    // Closing the picker takes the message with it.
    await tester.tapAt(const Offset(10, 300));
    await tester.pumpAndSettle();
    expect(find.text('Não foi possível aplicar essa alteração aqui.'), findsNothing);
  });

  testWidgets('touch targets are at least 48 dp', (tester) async {
    await pumpHost(tester, '[C]Santo Senhor');
    await tester.tap(chip('C'));
    await tester.pumpAndSettle();
    final editor = find.byKey(const ValueKey('smart_chord_visual_editor'));
    // Syllables, chords and note icons are compact on purpose: their own height plus the invisible
    // touch margin above and below (kVisualEditorTouchReach) is what has to reach 48 dp.
    for (final target in find.descendant(of: editor, matching: find.byType(InkWell)).evaluate()) {
      final height = tester.getSize(find.byWidget(target.widget)).height;
      expect(height + 2 * kVisualEditorTouchReach, greaterThanOrEqualTo(48));
    }
    for (final key in ['chord_remove', 'chord_apply', 'field_C', 'visual_undo']) {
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
        await touchLine(tester, 'San');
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
        await touchLine(tester, 'San');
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
        await touchLine(tester, 'San');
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

  group('annotation from the syllable picker (tabs Acorde | Anotação)', () {
    Future<void> openAnnotationTab(WidgetTester tester, String syllable) async {
      await tester.tap(find.text(syllable));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('tab_annotation')));
      await tester.pumpAndSettle();
    }

    testWidgets('here: puts the annotation inline, then edits and removes it', (
      tester,
    ) async {
      await pumpHost(tester, 'Santo Senhor');
      await openAnnotationTab(tester, 'Se');
      await tester.tap(find.byKey(const ValueKey('annot_suggestion_2x')));
      await tester.pumpAndSettle();
      expect(log.last, 'Santo {{2x}}Senhor');

      // The inline annotation is a tappable label that reopens the Anotação tab.
      await tester.tap(find.byKey(const ValueKey('annot_inline_0_0')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const ValueKey('annot_input')),
        'Entra a bateria',
      );
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('annot_apply')));
      await tester.pumpAndSettle();
      expect(log.last, 'Santo {{Entra a bateria}}Senhor');

      await tester.tap(find.byKey(const ValueKey('annot_inline_0_0')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('chord_remove')));
      await tester.pumpAndSettle();
      expect(log.last, 'Santo Senhor');
    });

    testWidgets('line: writes the annotation at the start of the line', (
      tester,
    ) async {
      await pumpHost(tester, 'Santo Senhor');
      await openAnnotationTab(tester, 'Se');
      await tester.tap(find.byKey(const ValueKey('annot_scope_line')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('annot_suggestion_Só voz')));
      await tester.pumpAndSettle();
      expect(log.last, '{{Só voz}}Santo Senhor');
    });

    testWidgets('part: below the header; disabled without a header', (
      tester,
    ) async {
      await pumpHost(tester, 'Santo Senhor');
      await openAnnotationTab(tester, 'Se');
      expect(
        tester
            .widget<ChoiceChip>(find.byKey(const ValueKey('annot_scope_part')))
            .onSelected,
        isNull,
      );

      await pumpHost(
        tester,
        '[Refrão]\nSanto Senhor',
        hostKey: UniqueKey(),
      );
      await openAnnotationTab(tester, 'Se');
      await tester.tap(find.byKey(const ValueKey('annot_scope_part')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('annot_suggestion_Pausa')));
      await tester.pumpAndSettle();
      expect(log.last, '[Refrão]\n{{Pausa}}\nSanto Senhor');
    });
  });

  testWidgets(
    'a dragged chord shows a ghost chip and fills the destination syllable',
    (tester) async {
      await pumpHost(tester, '[C]Santo Senhor');
      final gesture = await tester.startGesture(tester.getCenter(chip('C')));
      await tester.pump(kLongPressTimeout + const Duration(milliseconds: 100));
      await gesture.moveTo(tester.getCenter(find.text('nhor')));
      await tester.pump();
      expect(find.byKey(const ValueKey('drag_ghost')), findsOneWidget);
      final filled = tester
          .widgetList<Container>(find.byType(Container))
          .where(
            (c) =>
                c.foregroundDecoration is BoxDecoration &&
                (c.foregroundDecoration! as BoxDecoration).border != null,
          );
      expect(filled, isNotEmpty);
      await gesture.up();
      await tester.pumpAndSettle();
      expect(log.last, 'Santo Se[C]nhor');
      expect(find.byKey(const ValueKey('drag_ghost')), findsNothing);
    },
  );
}
