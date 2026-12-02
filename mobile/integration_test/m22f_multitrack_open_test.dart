// ignore_for_file: deprecated_member_use
// Plan 2026-12-02: an imported multitrack on a real device. Opening time with the files cached, memory, CPU while
// playing and the alignment between tracks in the decoded audio. Local only: Auth/Firestore EMULATORS and the
// signed-object simulator of `backend/scripts/m22f-multitrack-open-server.ts` through `adb reverse`, so the
// authorizations measured here do NOT include object-storage latency. Real providers, repository, Dio transport,
// cache, channel and native engine. Prints `E5 ...` lines only.
//
//   flutter test integration_test/m22f_multitrack_open_test.dart --flavor qa -d <device>
//     --dart-define=MINISTRY_AUDIO_LIBRARY=true [--dart-define=E5_OPENINGS=5] [--dart-define=E5_PLAY_SECONDS=60]
import 'dart:io';
import 'dart:typed_data';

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
const _openings = int.fromEnvironment('E5_OPENINGS', defaultValue: 5);
const _playSeconds = int.fromEnvironment('E5_PLAY_SECONDS', defaultValue: 60);

void _log(String line) {
  // ignore: avoid_print
  print('E5 $line');
}

/// A `kB` value of a /proc file, in MB; -1 where the device does not expose it.
int _procMb(String file, String key) {
  try {
    for (final line in File(file).readAsLinesSync()) {
      if (line.startsWith(key)) return int.parse(line.split(RegExp(r'\s+'))[1]) ~/ 1024;
    }
  } catch (_) {}
  return -1;
}

String _memory() => 'rssMB=${(ProcessInfo.currentRss / 1048576).round()} peakRssMB=${_procMb('/proc/self/status', 'VmHWM:')} '
    'pssMB=${_procMb('/proc/self/smaps_rollup', 'Pss:')}';

/// utime + stime of this process, in clock ticks (100 per second on Android).
int _cpuTicks() {
  final stat = File('/proc/self/stat').readAsStringSync();
  final fields = stat.substring(stat.lastIndexOf(')') + 2).split(' ');
  return int.parse(fields[11]) + int.parse(fields[12]);
}

/// First frame of the click expected at [second] in a canonical WAV, or -1.
int _clickFrame(File wav, int rate, int second) {
  final file = wav.openSync();
  try {
    final from = second * rate - rate ~/ 2;
    file.setPositionSync(44 + from * 4);
    final bytes = file.readSync(rate * 4);
    final data = ByteData.sublistView(Uint8List.fromList(bytes));
    for (var i = 0; i * 4 + 1 < bytes.length; i++) {
      if (data.getInt16(i * 4, Endian.little).abs() > 1966) return from + i; // 6 % of full scale
    }
    return -1;
  } finally {
    file.closeSync();
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('M22-F open and play an 8 track imported multitrack', (tester) async {
    final app = await Firebase.initializeApp(
      name: 'm22-f-open',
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
    final recording = page.items.single.id;
    final filesDir = (await container.read(ministryAudioStorageInfoSourceProvider).query()).filesDirPath;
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

    Future<void> open(String label) async {
      final clock = Stopwatch()..start();
      Object? failure;
      try {
        await controller.open(recording);
      } catch (e) {
        failure = e;
      }
      _log('OPEN $label totalMs=${clock.elapsedMilliseconds} phase=${controller.debugState.phase.name} '
          'error=${controller.debugState.errorCode ?? (failure == null ? '-' : failure.runtimeType)} '
          'tracks=${controller.debugState.channels.length} ${_memory()}');
      expect(controller.debugState.phase, MinistryAudioPlaybackPhase.ready);
    }

    Future<void> playUntilAdvance(String label) async {
      final clock = Stopwatch()..start();
      await controller.play();
      while (controller.debugState.positionFrames <= 0 && clock.elapsedMilliseconds < 15000) {
        await Future<void>.delayed(const Duration(milliseconds: 20));
        await controller.refresh();
      }
      _log('PLAY $label firstAdvanceMs=${clock.elapsedMilliseconds} pos=${controller.debugState.positionFrames}');
    }

    // The first opening downloads; it is reported apart from the cached ones.
    await open('download');
    await controller.close();
    for (var i = 1; i <= _openings; i++) {
      await open('cached#$i');
      await playUntilAdvance('cached#$i');
      await controller.close();
    }

    await open('measure');
    final rate = controller.debugState.sampleRate;
    final session = controller.debugState.sessionId!;
    final decoded = <String, File>{};
    await for (final e in Directory('$filesDir/ministry_audio_library').list(recursive: true, followLinks: false)) {
      final name = e.uri.pathSegments.last;
      if (e is File && e.path.contains(session) && name.startsWith('stem_t') && name.endsWith('.wav')) {
        decoded[name.substring(5, name.length - 4)] = e;
      }
    }
    _log('DECODED files=${decoded.length}/${controller.debugState.channels.length}'); // not fatal: keep measuring
    for (final second in decoded.isEmpty ? <int>[] : [1, 300, 599]) {
      final frames = {for (final id in decoded.keys.toList()..sort()) id: _clickFrame(decoded[id]!, rate, second)};
      final found = frames.values.where((f) => f >= 0).toList()..sort();
      _log('CLICK second=$second found=${found.length}/${frames.length} '
          'spreadSamples=${found.isEmpty ? -1 : found.last - found.first} '
          'offsets=${frames.entries.map((e) => '${e.key}:${e.value < 0 ? '-' : e.value - second * rate}').join(',')}');
    }

    Future<void> measure(String label, int seconds) async {
      await controller.refresh();
      final startPosition = controller.debugState.positionFrames;
      final ticks = _cpuTicks();
      final clock = Stopwatch()..start();
      var buffering = 0;
      var peak = 0;
      while (clock.elapsed < Duration(seconds: seconds)) {
        await Future<void>.delayed(const Duration(seconds: 1));
        await controller.refresh();
        if (controller.debugState.phase == MinistryAudioPlaybackPhase.buffering) buffering++;
        final rss = ProcessInfo.currentRss;
        if (rss > peak) peak = rss;
      }
      final ms = clock.elapsedMilliseconds;
      final cpu = (_cpuTicks() - ticks) * 1000 / ms; // percent of one core
      _log('MEASURE $label seconds=${ms ~/ 1000} cpuPercentOfOneCore=${cpu.toStringAsFixed(1)} '
          'cores=${Platform.numberOfProcessors} playedMs=${(controller.debugState.positionFrames - startPosition) * 1000 ~/ rate} '
          'bufferingSamples=$buffering maxRssMB=${(peak / 1048576).round()} ${_memory()}');
    }

    await measure('idle-ready', 20);
    await playUntilAdvance('measure');
    await measure('playing-8-tracks', _playSeconds);

    await controller.seek(controller.debugState.durationFrames - 8 * rate);
    final clock = Stopwatch()..start();
    while (controller.debugState.phase != MinistryAudioPlaybackPhase.completed &&
        controller.debugState.phase != MinistryAudioPlaybackPhase.error &&
        clock.elapsed < const Duration(seconds: 60)) {
      await Future<void>.delayed(const Duration(milliseconds: 250));
      await controller.refresh();
    }
    _log('END phase=${controller.debugState.phase.name} error=${controller.debugState.errorCode ?? '-'} '
        'pos=${controller.debugState.positionFrames}/${controller.debugState.durationFrames}');
    await controller.close();
    expect(MinistryAudioCache.debugActiveLeases, 0);
    controller.dispose();
    _log('DONE');
  }, timeout: const Timeout(Duration(minutes: 30)));
}
