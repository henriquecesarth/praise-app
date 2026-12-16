import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/controllers/show_annotations_controller.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/annotations_toggle_button.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  late SharedPreferencesStorage storage;

  setUp(() async {
    SharedPreferences.setMockInitialValues({});
    storage = SharedPreferencesStorage(await SharedPreferences.getInstance());
  });

  Future<ProviderContainer> pump(WidgetTester tester, String content) async {
    final container = ProviderContainer(
      overrides: [preferencesStorageProvider.overrideWithValue(storage)],
    );
    addTearDown(container.dispose);
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          home: Scaffold(body: AnnotationsToggleButton(content: content)),
        ),
      ),
    );
    return container;
  }

  test('annotations are shown by default and the choice is kept on the device', () async {
    expect(storage.getShowAnnotations(), isTrue);
    await storage.setShowAnnotations(false);
    expect(storage.getShowAnnotations(), isFalse);
    await storage.setShowAnnotations(true);
    expect(storage.getShowAnnotations(), isTrue);
  });

  testWidgets('has no button when the sheet carries no annotation', (tester) async {
    await pump(tester, '[C]Santo [G]Senhor');
    expect(find.byKey(const ValueKey('smart_chord_annotations_toggle')), findsNothing);
  });

  testWidgets('hides and shows annotations, saving the choice', (tester) async {
    final container = await pump(tester, '{{2x}}\n[C]Santo');
    expect(container.read(showAnnotationsProvider), isTrue);
    expect(find.byTooltip('Ocultar anotações'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('smart_chord_annotations_toggle')));
    await tester.pumpAndSettle();
    expect(container.read(showAnnotationsProvider), isFalse);
    expect(storage.getShowAnnotations(), isFalse);
    expect(find.byTooltip('Mostrar anotações'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('smart_chord_annotations_toggle')));
    await tester.pumpAndSettle();
    expect(container.read(showAnnotationsProvider), isTrue);
    expect(storage.getShowAnnotations(), isTrue);
  });

  testWidgets('starts hidden when the device already chose to hide', (tester) async {
    await storage.setShowAnnotations(false);
    final container = await pump(tester, '{{2x}}\n[C]Santo');
    expect(container.read(showAnnotationsProvider), isFalse);
  });

  testWidgets('the button is at least 44 dp', (tester) async {
    await pump(tester, '{{2x}}\n[C]Santo');
    final size = tester.getSize(find.byKey(const ValueKey('smart_chord_annotations_toggle')));
    expect(size.width, greaterThanOrEqualTo(44));
    expect(size.height, greaterThanOrEqualTo(44));
  });
}
