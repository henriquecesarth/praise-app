import 'package:firebase_auth/firebase_auth.dart' as fb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/logging/app_logger.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/push_notifications/data/push_device_repository.dart';
import 'package:louvaio_mobile/features/push_notifications/presentation/push_permission_prompt.dart';
import 'package:louvaio_mobile/features/push_notifications/services/push_notification_service.dart';
import 'package:mocktail/mocktail.dart';

class _AuthRepo extends Mock implements AuthRepository {}

class _DeviceRepo extends Mock implements PushDeviceRepository {}

class _Auth extends AuthNotifier {
  _Auth(super.repository) {
    state = const AuthState.authenticated(
        AuthUser(id: 'u1', email: 'a@test.invalid', name: 'A'));
  }
}

class _Push extends PushNotificationService {
  _Push()
      : super(
          pushDeviceRepo: _DeviceRepo(),
          logger: const AppLogger(isDebug: false),
        );

  bool? granted = false;
  int requests = 0;

  @override
  Future<bool?> hasPermission() async => granted;
  @override
  Future<bool> requestPermission() async {
    requests++;
    return false;
  }

  @override
  void setNotificationTapHandler(NotificationTapCallback handler) {}
}

const _sheet = ValueKey('push_invite_accept');
const _later = ValueKey('push_invite_decline');

void main() {
  test('no máximo dois convites, o segundo só depois de três dias', () {
    final first = DateTime(2099, 1, 1);
    final record = '1|${first.toIso8601String()}';

    expect(shouldInviteToPush(null, first), isTrue);
    expect(shouldInviteToPush(record, first.add(const Duration(days: 2))), isFalse);
    expect(shouldInviteToPush(record, first.add(const Duration(days: 3))), isTrue);
    expect(shouldInviteToPush('2|${first.toIso8601String()}',
        first.add(const Duration(days: 90))), isFalse);
  });

  late _Push push;
  late DateTime today;

  Future<void> pumpApp(WidgetTester tester) async {
    final authRepo = _AuthRepo();
    when(authRepo.authStateChanges)
        .thenAnswer((_) => const Stream<fb.User?>.empty());
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authNotifierProvider.overrideWith((ref) => _Auth(authRepo)),
        preferencesStorageProvider
            .overrideWithValue(InMemoryPreferencesStorage()),
        pushNotificationServiceProvider.overrideWithValue(push),
      ],
      child: MaterialApp(
        home: Scaffold(
          body: Consumer(
            builder: (context, ref, _) => TextButton(
              onPressed: () => offerPushAfterConfirmation(context, ref,
                  now: () => today),
              child: const Text('confirmou'),
            ),
          ),
        ),
      ),
    ));
  }

  Future<void> confirm(WidgetTester tester) async {
    await tester.tap(find.text('confirmou'));
    await tester.pumpAndSettle();
  }

  setUp(() {
    push = _Push();
    today = DateTime(2099, 1, 1);
  });

  testWidgets('recusado, volta uma única vez depois de alguns dias',
      (tester) async {
    await pumpApp(tester);

    await confirm(tester);
    expect(find.byKey(_sheet), findsOneWidget);
    await tester.tap(find.byKey(_later));
    await tester.pumpAndSettle();

    await confirm(tester);
    expect(find.byKey(_sheet), findsNothing);

    today = today.add(const Duration(days: 4));
    await confirm(tester);
    expect(find.byKey(_sheet), findsOneWidget);
    await tester.tap(find.byKey(_later));
    await tester.pumpAndSettle();

    today = today.add(const Duration(days: 60));
    await confirm(tester);
    expect(find.byKey(_sheet), findsNothing);
    expect(push.requests, 0);
  });

  testWidgets('em tela deitada com fonte grande os botões seguem alcançáveis',
      (tester) async {
    tester.view.physicalSize = const Size(640, 360);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await pumpApp(tester);

    await confirm(tester);
    await tester.ensureVisible(find.byKey(_later));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_later));
    await tester.pumpAndSettle();

    expect(find.byKey(_sheet), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('aceitar pede a permissão e orienta se o Android negar',
      (tester) async {
    await pumpApp(tester);

    await confirm(tester);
    await tester.tap(find.byKey(_sheet));
    await tester.pumpAndSettle();

    expect(push.requests, 1);
    expect(find.textContaining('configurações do Android'), findsOneWidget);
  });

  testWidgets('com permissão ou sem saber, não convida nem gasta convite',
      (tester) async {
    await pumpApp(tester);

    for (final granted in [true, null]) {
      push.granted = granted;
      await confirm(tester);
      expect(find.byKey(_sheet), findsNothing);
    }

    push.granted = false;
    await confirm(tester);
    expect(find.byKey(_sheet), findsOneWidget);
  });
}
