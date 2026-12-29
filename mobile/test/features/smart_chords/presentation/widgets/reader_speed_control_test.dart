import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/reader_speed_control.dart';

void main() {
  Future<List<double>> pump(WidgetTester tester, double speed) async {
    final changes = <double>[];
    await tester.pumpWidget(MaterialApp(
      home: Scaffold(
        body: ReaderSpeedControl(speed: speed, onChanged: changes.add),
      ),
    ));
    return changes;
  }

  testWidgets('shows the value with a comma and moves in steps of 0,05', (tester) async {
    final changes = await pump(tester, 1.25);
    expect(tester.widget<Text>(find.byKey(const ValueKey('reader-speed-control-value'))).data, '1,25x');
    await tester.tap(find.byKey(const ValueKey('reader-speed-control-plus')));
    await tester.tap(find.byKey(const ValueKey('reader-speed-control-minus')));
    expect(changes, [1.3, 1.2]);
  });

  testWidgets('presets set the speed and the current one is selected', (tester) async {
    final changes = await pump(tester, 0.75);
    for (final preset in [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]) {
      expect(find.byKey(ValueKey('reader-speed-control-preset-$preset')), findsOneWidget);
    }
    expect(tester.widget<ChoiceChip>(find.byKey(const ValueKey('reader-speed-control-preset-0.75'))).selected, isTrue);
    await tester.tap(find.byKey(const ValueKey('reader-speed-control-preset-1.5')));
    expect(changes, [1.5]);
  });

  testWidgets('− and + stop at the bounds; the slider speaks "Velocidade 1,25x"', (tester) async {
    await pump(tester, 0.25);
    expect(tester.widget<IconButton>(find.byKey(const ValueKey('reader-speed-control-minus'))).onPressed, isNull);
    await pump(tester, 3);
    expect(tester.widget<IconButton>(find.byKey(const ValueKey('reader-speed-control-plus'))).onPressed, isNull);
    final slider = tester.widget<Slider>(find.byKey(const ValueKey('reader-speed-control-slider')));
    expect(slider.semanticFormatterCallback!(1.25), 'Velocidade 1,25x');
    expect(slider.divisions, 55);
  });

  testWidgets('touch targets are at least 44 px', (tester) async {
    await pump(tester, 1);
    for (final key in ['minus', 'plus']) {
      final size = tester.getSize(find.byKey(ValueKey('reader-speed-control-$key')));
      expect(size.width, greaterThanOrEqualTo(44));
      expect(size.height, greaterThanOrEqualTo(44));
    }
  });
}
