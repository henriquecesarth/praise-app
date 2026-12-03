// ignore_for_file: deprecated_member_use
// Plan 2026-12-02: MANUAL listening session of imported multitracks on a real device. Not an automated check: the app
// is the real one, wired to the Auth/Firestore EMULATORS and the signed-object simulator of
// `backend/scripts/m22f-multitrack-open-server.ts` through `adb reverse`. It signs in as the local member, opens the
// Audio Library and then keeps the app alive while a person uses it. It only prints `E6 ...` evidence lines.
//
//   flutter build apk --debug --flavor vocal -t integration_test/m22f_multitrack_manual_test.dart
//     --dart-define=MINISTRY_AUDIO_LIBRARY=true [--dart-define=E5_MINUTES=120]
import 'dart:io';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:louvaio_mobile/app/app.dart';
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/features/ministry_audio/presentation/controllers/ministry_audio_playback_controller.dart';

const _backendPort = int.fromEnvironment('E1_BACKEND_PORT', defaultValue: 3107);
const _authPort = int.fromEnvironment('E1_AUTH_PORT', defaultValue: 9098);
const _memberEmail = String.fromEnvironment('E5_MEMBER_EMAIL', defaultValue: 'e5-member@louvaio.test');
const _password = String.fromEnvironment('E5_PASSWORD', defaultValue: 'E1-Local-Pass-123!');
const _ministry = 'm22f-multitrack';
const _minutes = int.fromEnvironment('E5_MINUTES', defaultValue: 120);

void _log(String line) {
  // ignore: avoid_print
  print('E6 $line');
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  // A person operates the screen: deliver real touches and draw every frame.
  binding.shouldPropagateDevicePointerEvents = true;
  binding.framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('M22-F manual listening session', (tester) async {
    final app = await Firebase.initializeApp(
      name: 'm22-f-manual',
      options: const FirebaseOptions(
        apiKey: 'local-only-emulator-key',
        appId: '1:123456789:android:0123456789abcdef',
        messagingSenderId: '123456789',
        projectId: 'demo-louvaio',
      ),
    );
    final firebaseAuth = FirebaseAuth.instanceFor(app: app);
    await firebaseAuth.useAuthEmulator('127.0.0.1', _authPort, automaticHostMapping: false);
    await firebaseAuth.signOut();

    final container = ProviderContainer(
      overrides: [
        appEnvironmentProvider.overrideWithValue(
          const AppEnvironment(env: AppEnv.development, apiBaseUrl: 'http://127.0.0.1:$_backendPort/api/v1'),
        ),
        firebaseAuthProvider.overrideWithValue(firebaseAuth),
        preferencesStorageProvider.overrideWithValue(InMemoryPreferencesStorage()),
        ministryAudioLibraryEnabledProvider.overrideWithValue(true),
      ],
    );
    addTearDown(container.dispose);

    final clock = Stopwatch()..start();
    container.listen<MinistryAudioPlaybackState>(ministryAudioPlaybackControllerProvider, (previous, next) {
      if (previous?.phase != next.phase || previous?.errorCode != next.errorCode) {
        _log('PHASE t=${clock.elapsedMilliseconds}ms ${next.phase.name} err=${next.errorCode ?? '-'} '
            'tracks=${next.channels.length} durationFrames=${next.durationFrames} sampleRate=${next.sampleRate}');
      }
    });

    Future<void> until(String what, bool Function() cond, {Duration timeout = const Duration(seconds: 60)}) async {
      final end = DateTime.now().add(timeout);
      while (!cond()) {
        if (DateTime.now().isAfter(end)) throw StateError('timeout waiting for $what');
        await tester.pump(const Duration(milliseconds: 100));
      }
    }

    await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const LouvAioApp()));
    await tester.pump(const Duration(seconds: 2));
    await until('login form', () => find.text('Entrar').evaluate().isNotEmpty);
    await tester.enterText(find.widgetWithText(TextFormField, 'E-mail'), _memberEmail);
    await tester.enterText(find.widgetWithText(TextFormField, 'Senha'), _password);
    await tester.pump();
    await tester.tap(find.widgetWithText(ElevatedButton, 'Entrar').first);
    await until('authenticated', () => container.read(authNotifierProvider).isAuthenticated);
    bool ministryReady() {
      final s = container.read(ministryContextNotifierProvider);
      return s.isReady && s.selectedMinistry?.id == _ministry;
    }

    // The account has a single ministry, which the app may select by itself and then show twice.
    await until('ministry list', () => ministryReady() || find.text('Ministério E1 A').evaluate().isNotEmpty);
    await tester.pump(const Duration(seconds: 2));
    if (!ministryReady()) await tester.tap(find.text('Ministério E1 A').first);
    await until('ministry ready', ministryReady);
    await until('shell', () => find.text('Repertório').evaluate().isNotEmpty);
    await tester.tap(find.text('Repertório').first);
    await tester.pump(const Duration(milliseconds: 500));
    await until('library entry', () => find.byKey(const ValueKey('open_ministry_audio_library')).evaluate().isNotEmpty);
    await tester.tap(find.byKey(const ValueKey('open_ministry_audio_library')));
    await tester.pump(const Duration(milliseconds: 300));
    _log('READY the app is on the Audio Library; the operator has control for up to $_minutes min');

    final end = DateTime.now().add(const Duration(minutes: _minutes));
    var nextTick = DateTime.now();
    while (DateTime.now().isBefore(end)) {
      await tester.pump(const Duration(milliseconds: 100));
      if (DateTime.now().isAfter(nextTick)) {
        nextTick = DateTime.now().add(const Duration(seconds: 15));
        final s = container.read(ministryAudioPlaybackControllerProvider);
        _log('TICK t=${clock.elapsedMilliseconds}ms phase=${s.phase.name} pos=${s.positionFrames}/${s.durationFrames} '
            'rssMB=${(ProcessInfo.currentRss / 1048576).round()}');
      }
    }
    _log('DONE');
  }, timeout: const Timeout(Duration(minutes: _minutes + 5)));
}
