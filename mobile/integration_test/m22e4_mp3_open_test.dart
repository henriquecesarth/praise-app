// ignore_for_file: deprecated_member_use
// Plan 2026-12-01, step 2a: how long each stretch of opening one long MP3 recording takes on a real device, decoding
// everything first against decoding while playing. Local only: Auth/Firestore EMULATORS and the signed-object simulator
// of `backend/scripts/m22e4-mp3-open-server.ts` through `adb reverse`, so the two authorizations measured here do NOT
// include object-storage latency. Real providers, repository, Dio transport, cache, channel and native engine; the
// timing is taken by wrappers around the repository and the channel. Prints `E4 ...` lines only.
//
//   flutter test integration_test/m22e4_mp3_open_test.dart --flavor qa -d <device>
//     --dart-define=MINISTRY_AUDIO_LIBRARY=true --dart-define=LOUVAIO_EXPERIMENTAL_MP3_AUDIO=true
//     --dart-define=E1_MEMBER_EMAIL=... --dart-define=E1_PASSWORD=... --dart-define=E1_MIN_A=...
//     --dart-define=E4_RECORDING=... [--dart-define=E4_OPENINGS=6] [--dart-define=E4_PLAY_THROUGH=true]
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:louvaio_mobile/app/app.dart';
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_download_manager.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_player_port.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_repository.dart';
import 'package:louvaio_mobile/features/ministry_audio/domain/ministry_audio_models.dart';
import 'package:louvaio_mobile/features/ministry_audio/presentation/controllers/ministry_audio_playback_controller.dart';

const _backendPort = int.fromEnvironment('E1_BACKEND_PORT', defaultValue: 3107);
const _authPort = int.fromEnvironment('E1_AUTH_PORT', defaultValue: 9098);
const _memberEmail = String.fromEnvironment('E1_MEMBER_EMAIL');
const _password = String.fromEnvironment('E1_PASSWORD');
const _ministry = String.fromEnvironment('E1_MIN_A');
const _recording = String.fromEnvironment('E4_RECORDING');
const _openings = int.fromEnvironment('E4_OPENINGS', defaultValue: 6);
const _playThrough = bool.fromEnvironment('E4_PLAY_THROUGH');

final _clock = Stopwatch()..start();
final _marks = <(String, int, int)>[];
Map<Object?, Object?> _nativeReport = const {};

Future<T> _timed<T>(String name, Future<T> Function() work) async {
  final start = _clock.elapsedMilliseconds;
  try {
    return await work();
  } finally {
    _marks.add((name, start, _clock.elapsedMilliseconds));
  }
}

class _TimedRepository implements MinistryAudioRepository {
  _TimedRepository(this._inner);
  final MinistryAudioRepository _inner;

  @override
  Future<MinistryAudioPage> listRecordings({
    required String ministryId,
    String query = '',
    int? limit,
    String? cursor,
    CancelToken? cancelToken,
  }) => _inner.listRecordings(
    ministryId: ministryId,
    query: query,
    limit: limit,
    cursor: cursor,
    cancelToken: cancelToken,
  );

  @override
  Future<MinistryAudioPlayback> getPlayback({
    required String ministryId,
    required String recordingId,
    CancelToken? cancelToken,
  }) => _timed(
    'authorization',
    () => _inner.getPlayback(ministryId: ministryId, recordingId: recordingId, cancelToken: cancelToken),
  );
}

class _TimedChannel extends MethodChannel {
  const _TimedChannel(super.name);

  @override
  Future<T?> invokeMethod<T>(String method, [dynamic arguments]) async {
    if (method != 'prepare') return super.invokeMethod<T>(method, arguments);
    final result = await _timed('prepare', () => super.invokeMethod<T>(method, arguments));
    if (result is Map) _nativeReport = Map<Object?, Object?>.from(result as Map);
    return result;
  }
}

void _log(String line) {
  // ignore: avoid_print
  print('E4 $line');
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('M22-E4 time to open a long MP3 recording', (tester) async {
    expect(
      _memberEmail.isNotEmpty && _ministry.isNotEmpty && _recording.isNotEmpty,
      isTrue,
      reason: 'E1_* and E4_RECORDING dart-defines are required',
    );
    final app = await Firebase.initializeApp(
      name: 'm22-e4-open',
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
        ministryAudioRepositoryProvider.overrideWith((ref) {
          final notifier = ref.watch(ministryContextNotifierProvider.notifier);
          return _TimedRepository(
            HttpMinistryAudioRepository(
              apiClient: ref.watch(apiClientProvider),
              activeMinistryId: () => notifier.contextStamp?.ministryId,
              contextEpoch: () => notifier.contextStamp,
            ),
          );
        }),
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
    await until('ministry list', () => find.text('Ministério E1 A').evaluate().isNotEmpty);
    await tester.tap(find.text('Ministério E1 A'));
    await until('ministry ready', () {
      final s = container.read(ministryContextNotifierProvider);
      return s.isReady && s.selectedMinistry?.id == _ministry;
    });

    final notifier = container.read(ministryContextNotifierProvider.notifier);
    final apiClient = container.read(apiClientProvider);
    final cache = container.read(ministryAudioCacheProvider);
    final port = MethodChannelMinistryAudioPlayerPort(
      channel: const _TimedChannel(MethodChannelMinistryAudioPlayerPort.channelName),
    );
    addTearDown(port.dispose);
    MinistryAudioPlaybackController controllerFor(bool incremental) => MinistryAudioPlaybackController(
      cache: cache,
      port: port,
      incrementalMp3: incremental,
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

    Future<void> open(MinistryAudioPlaybackController controller, String label) async {
      _marks.clear();
      _nativeReport = const {};
      final start = _clock.elapsedMilliseconds;
      Object? failure;
      try {
        await controller.open(_recording);
      } catch (e) {
        failure = e;
      }
      final total = _clock.elapsedMilliseconds - start;
      final auth = _marks.where((m) => m.$1 == 'authorization').toList();
      final prepare = _marks.where((m) => m.$1 == 'prepare').toList();
      final cacheMs = auth.isNotEmpty && prepare.isNotEmpty ? prepare.first.$2 - auth.first.$3 : -1;
      final report = [
        for (final e in _nativeReport.entries)
          if (e.key != 'sessionId' && e.key != 'sampleRate' && e.key != 'frames') '${e.key}=${e.value}',
      ].join(' ');
      _log(
        'OPEN $label totalMs=$total auth1Ms=${auth.isEmpty ? -1 : auth.first.$3 - auth.first.$2} '
        'cacheMs=$cacheMs prepareMs=${prepare.isEmpty ? -1 : prepare.first.$3 - prepare.first.$2} '
        'auth2Ms=${auth.length < 2 ? -1 : auth.last.$3 - auth.last.$2} phase=${controller.debugState.phase.name} '
        'error=${controller.debugState.errorCode ?? (failure == null ? '-' : failure.runtimeType)} '
        'rssMB=${(ProcessInfo.currentRss / 1048576).round()} $report',
      );
    }

    // The first opening downloads; it is reported apart from the cached ones.
    final full = controllerFor(false);
    await open(full, 'download');
    await full.close();
    for (final incremental in [false, true]) {
      final current = incremental ? controllerFor(true) : full;
      for (var i = 1; i <= _openings; i++) {
        await open(current, '${incremental ? 'incremental' : 'full'}#$i');
        expect(current.debugState.phase, MinistryAudioPlaybackPhase.ready);
        // Time until the position actually advances.
        final start = _clock.elapsedMilliseconds;
        await current.play();
        while (current.debugState.positionFrames <= 0 && _clock.elapsedMilliseconds - start < 15000) {
          await Future<void>.delayed(const Duration(milliseconds: 20));
          await current.refresh();
        }
        _log(
          'PLAY ${incremental ? 'incremental' : 'full'}#$i firstAdvanceMs=${_clock.elapsedMilliseconds - start} '
          'pos=${current.debugState.positionFrames}',
        );
        await current.close();
      }
      // The end of the recording must be reached without a late decoding error.
      await open(current, '${incremental ? 'incremental' : 'full'}#end');
      {
        final rate = current.debugState.sampleRate;
        if (!(incremental && _playThrough)) await current.seek(current.debugState.durationFrames - 8 * rate);
        await current.play();
        final start = _clock.elapsedMilliseconds;
        var lastTick = start;
        while (current.debugState.phase != MinistryAudioPlaybackPhase.completed &&
            current.debugState.phase != MinistryAudioPlaybackPhase.error &&
            _clock.elapsedMilliseconds - start < 600000) {
          await Future<void>.delayed(const Duration(milliseconds: 250));
          await current.refresh();
          if (_clock.elapsedMilliseconds - lastTick > 60000) {
            lastTick = _clock.elapsedMilliseconds;
            _log('TICK pos=${current.debugState.positionFrames} phase=${current.debugState.phase.name}');
          }
        }
        _log(
          'END ${incremental ? 'incremental' : 'full'} playThrough=${incremental && _playThrough} '
          'phase=${current.debugState.phase.name} error=${current.debugState.errorCode ?? '-'} '
          'pos=${current.debugState.positionFrames}/${current.debugState.durationFrames} '
          'tookMs=${_clock.elapsedMilliseconds - start}',
        );
      }
      await current.close();
      expect(MinistryAudioCache.debugActiveLeases, 0);
    }
    _log('DONE');
  }, timeout: const Timeout(Duration(minutes: 30)));
}
