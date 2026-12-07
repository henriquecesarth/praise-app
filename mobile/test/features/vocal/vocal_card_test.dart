import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/vocal/domain/vocal_catalog.dart';
import 'package:louvaio_mobile/features/vocal/domain/vocal_exercise.dart';
import 'package:louvaio_mobile/features/vocal/presentation/vocal_player_screen.dart';
import 'package:louvaio_mobile/features/vocal/presentation/widgets/piano_keyboard.dart';

void main() {
  test('estimated duration is empty when the exercise does not fit', () {
    final exercise = vocalExercises.first;
    expect(
      progressionLabel(
        exercise,
        defaultVocalMinMidi,
        defaultVocalMaxMidi,
        80,
      ),
      endsWith(' min'),
    );
    expect(progressionLabel(exercise, 60, 62, 80), isEmpty);
  });

  testWidgets('card and keyboard come before the catalog', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(const MaterialApp(home: VocalPlayerScreen()));
    await tester.pump();

    // Shown without asking.
    expect(find.byType(PianoKeyboard), findsOneWidget);
    expect(find.textContaining('Sua extensão:'), findsOneWidget);
    expect(
      tester.getTopLeft(find.byType(PianoKeyboard)).dy,
      lessThan(tester.getTopLeft(find.text('Catálogo')).dy),
    );
    expect(tester.takeException(), isNull);
  });
}
