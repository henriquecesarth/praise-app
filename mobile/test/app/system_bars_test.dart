import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_piano_diagram_sheet.dart';

void main() {
  test('tema claro: a barra do sistema segue a superfície acima dela', () {
    final page = AppTheme.systemOverlayFor(Brightness.light);
    final aboveNavigation = AppTheme.systemOverlayFor(
      Brightness.light,
      aboveNavigation: true,
    );

    expect(page.systemNavigationBarColor, AppColors.lightBackground);
    expect(page.statusBarIconBrightness, Brightness.dark);
    expect(
      aboveNavigation.systemNavigationBarColor,
      AppTheme.lightTheme.navigationBarTheme.backgroundColor,
    );
    expect(
      aboveNavigation.systemNavigationBarIconBrightness,
      Brightness.dark,
    );
    // The green app bar keeps light status icons.
    expect(
      AppTheme.lightTheme.appBarTheme.systemOverlayStyle!
          .statusBarIconBrightness,
      Brightness.light,
    );
  });

  test('tema escuro: a barra do sistema segue a navegação', () {
    expect(
      AppTheme.systemOverlayFor(Brightness.dark, aboveNavigation: true)
          .systemNavigationBarColor,
      AppTheme.darkTheme.navigationBarTheme.backgroundColor,
    );
  });

  for (final (theme, panel) in [
    (AppTheme.lightTheme, AppColors.green),
    (AppTheme.darkTheme, AppColors.darkBrand),
  ]) {
    testWidgets(
        'folha do acorde pinta a barra do sistema (${theme.brightness.name})',
        (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: theme,
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () => showChordPianoDiagramSheet(context, 'C'),
              child: const Text('abrir'),
            ),
          ),
        ),
      );
      await tester.tap(find.text('abrir'));
      await tester.pumpAndSettle();

      final region = tester.widget<AnnotatedRegion<SystemUiOverlayStyle>>(
        find
            .descendant(
              of: find.byType(ChordPianoDiagramSheet),
              matching:
                  find.byType(AnnotatedRegion<SystemUiOverlayStyle>),
            )
            .first,
      );
      expect(region.value.systemNavigationBarColor, panel);
    });
  }
}
