import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/auth/presentation/login_screen.dart';

class _UnusedAuthRepository implements AuthRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) {
    if (invocation.memberName == #authStateChanges) {
      return const Stream<Never>.empty();
    }
    if (invocation.memberName == #currentFirebaseUser) return null;
    return super.noSuchMethod(invocation);
  }
}

Future<void> _pump(
  WidgetTester tester, {
  required Size size,
  ThemeData? theme,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = size;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        authNotifierProvider.overrideWith(
          (ref) => AuthNotifier(_UnusedAuthRepository()),
        ),
      ],
      child: MaterialApp(
        theme: theme ?? AppTheme.lightTheme,
        home: const LoginScreen(),
      ),
    ),
  );
  await tester.pump();
}

Future<void> _tapVisible(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

void main() {
  const sizes = {
    'celular': Size(360, 640),
    'tablet': Size(800, 1280),
    'tablet deitado': Size(1280, 800),
  };

  for (final entry in sizes.entries) {
    for (final theme in {
      'claro': AppTheme.lightTheme,
      'escuro': AppTheme.darkTheme,
    }.entries) {
      testWidgets(
        'sem estouro no cadastro com erros: ${entry.key}, ${theme.key}',
        (tester) async {
          await _pump(tester, size: entry.value, theme: theme.value);
          await _tapVisible(tester, find.text('Criar conta'));
          await _tapVisible(tester, find.text('Cadastrar'));

          expect(find.text('Informe seu nome'), findsOneWidget);
          expect(find.text('Informe seu e-mail'), findsOneWidget);
          expect(tester.takeException(), isNull);
        },
      );
    }
  }

  testWidgets('sem estouro no celular deitado com o teclado aberto', (
    tester,
  ) async {
    tester.view.viewInsets = const FakeViewPadding(bottom: 220);
    await _pump(tester, size: const Size(800, 360));

    expect(tester.takeException(), isNull);
  });

  testWidgets('leitor de tela alcança o campo e o botão de senha em separado', (
    tester,
  ) async {
    final semantics = tester.ensureSemantics();
    await _pump(tester, size: const Size(400, 900));

    final field = tester.getSemantics(find.byType(EditableText).at(1));
    final toggle = tester.getSemantics(find.byTooltip('Mostrar senha'));
    expect(field.label, contains('Senha'));
    expect(field.flagsCollection.isTextField, isTrue);
    expect(toggle.id, isNot(field.id));
    expect(toggle.flagsCollection.isButton, isTrue);
    expect(toggle.flagsCollection.isTextField, isFalse);
    expect(
      toggle.getSemanticsData().hasAction(SemanticsAction.tap),
      isTrue,
    );
    semantics.dispose();
  });

  testWidgets('alterna login e cadastro e mantém mostrar senha', (
    tester,
  ) async {
    await _pump(tester, size: const Size(400, 900));

    expect(find.text('Nome completo'), findsNothing);
    expect(find.text('Confirmar senha'), findsNothing);
    expect(find.byTooltip('Mostrar senha'), findsOneWidget);
    await tester.tap(find.byTooltip('Mostrar senha'));
    await tester.pump();
    expect(find.byTooltip('Ocultar senha'), findsOneWidget);

    await _tapVisible(tester, find.text('Criar conta'));
    expect(find.text('Nome completo'), findsOneWidget);
    expect(find.text('Confirmar senha'), findsOneWidget);

    await _tapVisible(tester, find.text('Entrar na conta'));
    expect(find.text('Nome completo'), findsNothing);
    expect(find.widgetWithText(ElevatedButton, 'Entrar'), findsOneWidget);
  });
}
