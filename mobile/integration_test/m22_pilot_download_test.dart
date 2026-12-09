// Pilot homologation (not committed): real app, emulators over `adb reverse`, stems straight from the development R2.
// Phase 1 is automatic: cold opens of the WAV set (clean, short drop, long drop) and of the MP3 set. The HOST turns the
// tablet Wi-Fi off and on when it reads the PILOT_PROGRESS lines. Phase 2 hands the app to the operator.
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

import 'support/m22_r2_transport_probe.dart';

const _backendPort = int.fromEnvironment('E1_BACKEND_PORT', defaultValue: 3107);
const _authPort = int.fromEnvironment('E1_AUTH_PORT', defaultValue: 9098);
const _memberEmail = String.fromEnvironment('E1_MEMBER_EMAIL');
const _password = String.fromEnvironment('E1_PASSWORD');
const _ministryA = String.fromEnvironment('E1_MIN_A');

void _log(String line) {
  // ignore: avoid_print
  print(line);
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  // The operator must be able to touch the app in phase 2.
  binding.shouldPropagateDevicePointerEvents = true;
  binding.framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('pilot: resumable download and MP3', (tester) async {
    expect(_memberEmail.isNotEmpty && _ministryA.isNotEmpty, isTrue);
    final app = await Firebase.initializeApp(
      name: 'm22-pilot',
      options: const FirebaseOptions(
        apiKey: 'local-only-emulator-key',
        appId: '1:123456789:android:0123456789abcdef',
        messagingSenderId: '123456789',
        projectId: 'demo-louvaio',
      ),
    );
    final auth = FirebaseAuth.instanceFor(app: app);
    await auth.useAuthEmulator('127.0.0.1', _authPort, automaticHostMapping: false);
    await auth.signOut();

    final probe = R2TransportProbe();
    final container = ProviderContainer(overrides: [
      probe.override,
      appEnvironmentProvider.overrideWithValue(const AppEnvironment(
        env: AppEnv.development,
        apiBaseUrl: 'http://127.0.0.1:$_backendPort/api/v1',
      )),
      firebaseAuthProvider.overrideWithValue(auth),
      preferencesStorageProvider.overrideWithValue(InMemoryPreferencesStorage()),
      ministryAudioLibraryEnabledProvider.overrideWithValue(true),
    ]);
    addTearDown(container.dispose);

    Future<void> until(String what, bool Function() cond) async {
      final end = DateTime.now().add(const Duration(seconds: 90));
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
    await until('ministry list', () => find.text('Ministério E1 A').evaluate().isNotEmpty);
    await tester.tap(find.text('Ministério E1 A'));
    await until('ministry ready', () {
      final s = container.read(ministryContextNotifierProvider);
      return s.isReady && s.selectedMinistry?.id == _ministryA;
    });

    final controller = container.read(ministryAudioPlaybackControllerProvider.notifier);
    final subscription = container.listen<MinistryAudioPlaybackState>(
        ministryAudioPlaybackControllerProvider, (_, __) {});
    final page = await container
        .read(ministryAudioRepositoryProvider)
        .listRecordings(ministryId: _ministryA);
    final wavId = page.items.firstWhere((r) => r.version == 'Piloto WAV').id;
    final mp3Id = page.items.firstWhere((r) => r.version == 'Piloto MP3').id;
    final userId = container.read(apiClientProvider).sessionContextProvider!.call()!.userId;
    final status = await container.read(ministryAudioStorageInfoSourceProvider).query();
    final root = status.privateRootFor(userId: userId, ministryId: _ministryA);

    Future<void> clearLocal() async {
      for (final name in ['recordings', 'partial']) {
        final dir = Directory('$root/$name');
        if (await dir.exists()) await dir.delete(recursive: true);
      }
    }

    /// One open, reporting transferred bytes while it runs. Null on success.
    Future<String?> open(int trial, String recordingId) async {
      final from = probe.records.length;
      final clock = Stopwatch()..start();
      String? failure;
      var done = false;
      controller.open(recordingId).then((_) {}, onError: (Object e) {
        failure = '$e';
      }).whenComplete(() => done = true);
      var next = 0;
      while (!done) {
        await tester.pump(const Duration(milliseconds: 250));
        if (clock.elapsedMilliseconds >= next) {
          next += 1000;
          final bytes = probe.records.skip(from).fold<int>(0, (s, r) => s + r.bytes);
          _log('PILOT_PROGRESS trial=$trial bytes=$bytes t=${clock.elapsed.inSeconds}');
        }
      }
      final fresh = probe.records.skip(from).toList();
      final total = fresh.fold<int>(0, (s, r) => s + r.bytes);
      _log('PILOT_OPEN trial=$trial ms=${clock.elapsedMilliseconds} requests=${fresh.length} bytes=$total '
          'stems=${[for (final r in fresh) '${r.stem}:${r.status}:${r.bytes}']} result=${failure ?? 'READY'}');
      return failure;
    }

    Future<void> playBriefly(int trial) async {
      await controller.play();
      for (var i = 0; i < 24; i++) {
        await tester.pump(const Duration(milliseconds: 250));
      }
      await controller.refresh();
      final s = container.read(ministryAudioPlaybackControllerProvider);
      _log('PILOT_PLAY trial=$trial phase=${s.phase.name} pos=${s.positionFrames}/${s.durationFrames} err=${s.errorCode ?? '-'}');
    }

    Future<void> waitOnline() async {
      while (true) {
        // A real handshake: a cached DNS answer would not prove the network is back.
        try {
          (await Socket.connect('1.1.1.1', 443, timeout: const Duration(seconds: 3))).destroy();
          break;
        } on SocketException {
          // still offline
        }
        await tester.pump(const Duration(seconds: 1));
      }
      await tester.pump(const Duration(seconds: 3));
      _log('PILOT_ONLINE');
    }

    // Three cold opens in a row, one call each: nothing is retried by the test.
    for (final trial in [1, 2, 3]) {
      expect(await controller.close(), isTrue);
      await clearLocal();
      await waitOnline();
      _log('PILOT_TRIAL $trial START');
      final failure = await open(trial, wavId);
      if (failure == null) await playBriefly(trial);
      _log('PILOT_TRIAL $trial END ok=${failure == null}');
    }

    // M1: leave in the middle of a download, then open the other recording.
    expect(await controller.close(), isTrue);
    await clearLocal();
    await waitOnline();
    final from = probe.records.length;
    var abandoned = 'pending';
    controller.open(wavId).then((_) {
      abandoned = 'READY';
    }, onError: (Object e) {
      abandoned = '$e';
    });
    await until('some bytes of the abandoned download',
        () => probe.records.skip(from).fold<int>(0, (s, r) => s + r.bytes) > 20000000);
    final clock = Stopwatch()..start();
    expect(await controller.close(), isTrue);
    await until('abandoned open ends', () => abandoned != 'pending');
    _log('PILOT_M1 abandoned ended after ${clock.elapsedMilliseconds}ms result=$abandoned');
    final before = probe.records.length;
    var started = -1;
    var finished = false;
    String? second;
    controller.open(mp3Id).then((_) {}, onError: (Object e) {
      second = '$e';
    }).whenComplete(() => finished = true);
    while (!finished) {
      await tester.pump(const Duration(milliseconds: 100));
      if (started < 0 && probe.records.length > before) started = clock.elapsedMilliseconds;
    }
    _log('PILOT_M1 next recording first transfer at ${started}ms, done at ${clock.elapsedMilliseconds}ms result=${second ?? 'READY'}');
    await controller.close();
    subscription.close();
  }, timeout: const Timeout(Duration(minutes: 60)));
}
