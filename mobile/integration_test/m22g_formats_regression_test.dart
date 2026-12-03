// ignore_for_file: deprecated_member_use
// Regression on a real device: every recording of the local scenario (the former six-stem WAV and MP3 formats and the
// imported WAV and MP3 multitracks) opens, plays, pauses, seeks near its end and completes. Local only, same scenario
// as m22f_multitrack_open_test.dart with E5_LEGACY_DIR and E5_WAV_TRACKS_DIR set. Prints `E7 ...` lines only.
//
//   flutter build apk --debug --flavor vocal -t integration_test/m22g_formats_regression_test.dart
//     --dart-define=MINISTRY_AUDIO_LIBRARY=true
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
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_download_manager.dart';
import 'package:louvaio_mobile/features/ministry_audio/presentation/controllers/ministry_audio_playback_controller.dart';

const _backendPort = int.fromEnvironment('E1_BACKEND_PORT', defaultValue: 3107);
const _authPort = int.fromEnvironment('E1_AUTH_PORT', defaultValue: 9098);
const _memberEmail = String.fromEnvironment('E5_MEMBER_EMAIL', defaultValue: 'e5-member@louvaio.test');
const _password = String.fromEnvironment('E5_PASSWORD', defaultValue: 'E1-Local-Pass-123!');
const _ministry = 'm22f-multitrack';
const _expected = int.fromEnvironment('E7_RECORDINGS', defaultValue: 4);

void _log(String line) {
  // ignore: avoid_print
  print('E7 $line');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('M22-G every recording format opens and plays', (tester) async {
    final app = await Firebase.initializeApp(
      name: 'm22-g-formats',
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

    final notifier = container.read(ministryContextNotifierProvider.notifier);
    final apiClient = container.read(apiClientProvider);
    final page = await container.read(ministryAudioRepositoryProvider).listRecordings(ministryId: _ministry);
    expect(page.items.length, _expected);
    final controller = MinistryAudioPlaybackController(
      cache: container.read(ministryAudioCacheProvider),
      port: container.read(ministryAudioPlayerPortProvider),
      context: () {
        final session = apiClient.sessionContextProvider?.call();
        final stamp = notifier.contextStamp;
        final ministryId = stamp?.ministryId;
        if (session == null || stamp == null || ministryId == null) return null;
        return MinistryAudioDownloadContext(
          userId: session.userId,
          sessionGeneration: session.sessionGeneration,
          ministryId: ministryId,
          epoch: stamp,
        );
      },
    );

    Future<void> wait(int ms) => Future<void>.delayed(Duration(milliseconds: ms));
    Future<int> position() async {
      await controller.refresh();
      return controller.debugState.positionFrames;
    }

    for (final item in page.items) {
      final label = '"${item.title}"';
      for (final pass in ['download', 'cached']) {
        final clock = Stopwatch()..start();
        await controller.open(item.id);
        _log('OPEN $label $pass totalMs=${clock.elapsedMilliseconds} phase=${controller.debugState.phase.name} '
            'tracks=${controller.debugState.channels.length} error=${controller.debugState.errorCode ?? '-'} '
            'rssMB=${(ProcessInfo.currentRss / 1048576).round()}');
        expect(controller.debugState.phase, MinistryAudioPlaybackPhase.ready);
        if (pass == 'download') await controller.close();
      }
      final rate = controller.debugState.sampleRate;
      final duration = controller.debugState.durationFrames;
      await controller.play();
      await wait(8000);
      final played = await position();
      _log('PLAY $label after8s=${played * 1000 ~/ rate}ms phase=${controller.debugState.phase.name}');
      expect(played, greaterThan(6 * rate));
      await controller.pause();
      await wait(300);
      final paused = await position();
      await wait(700);
      expect(await position(), paused);
      await controller.seek(duration - 8 * rate);
      await controller.play();
      final clock = Stopwatch()..start();
      while (controller.debugState.phase != MinistryAudioPlaybackPhase.completed &&
          controller.debugState.phase != MinistryAudioPlaybackPhase.error &&
          clock.elapsed < const Duration(seconds: 40)) {
        await wait(250);
        await controller.refresh();
      }
      _log('END $label phase=${controller.debugState.phase.name} error=${controller.debugState.errorCode ?? '-'} '
          'pos=${controller.debugState.positionFrames}/$duration');
      expect(controller.debugState.phase, MinistryAudioPlaybackPhase.completed);
      await controller.close();
    }
    expect(MinistryAudioCache.debugActiveLeases, 0);
    controller.dispose();
    _log('DONE');
  }, timeout: const Timeout(Duration(minutes: 30)));
}
