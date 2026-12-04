import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_download_manager.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_player_port.dart';
import 'package:louvaio_mobile/features/ministry_audio/presentation/controllers/ministry_audio_playback_controller.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_repository.dart';
import 'package:louvaio_mobile/features/ministry_audio/domain/ministry_audio_models.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/ministry_audio/presentation/widgets/song_multitrack_section.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/main_preview.dart';

import '../data/ministry_audio_download_manager_test.dart' show FakeStorage, FakeTransport;
import '../ministry_audio_fixtures.dart';

const _rehearse = ValueKey('song_multitrack_rehearse');

MinistryAudioRecording _recording(String id, String title) =>
    MinistryAudioPage.fromJson({
      'items': [
        {...recordingJson(id: id), 'title': title}
      ],
      'nextCursor': null,
    }).items.single;

class _Source implements SongMultitrackSource {
  _Source(this.answer);

  Future<MinistryAudioPage> Function(String? versionId, String? cursor) answer;
  final List<(String, String, String?)> calls = [];
  final List<CancelToken?> tokens = [];

  @override
  Future<MinistryAudioPage> listSongRecordings({
    required String ministryId,
    required String songId,
    String? versionId,
    String? cursor,
    CancelToken? cancelToken,
  }) {
    calls.add((ministryId, songId, versionId));
    tokens.add(cancelToken);
    return answer(versionId, cursor);
  }
}

MinistryAudioPage _pageOf(List<MinistryAudioRecording> items, [String? next]) =>
    MinistryAudioPage.fromJson({
      'items': [
        for (final item in items) {...recordingJson(id: item.id), 'title': item.title}
      ],
      'nextCursor': next,
    });

Future<MinistryAudioPage> _page(List<MinistryAudioRecording> items, [String? next]) async =>
    _pageOf(items, next);

class _Auth extends PreviewAuthNotifier {
  _Auth(super.repository, super.user);
  void become(AuthState next) => state = next;
}

class _Ministries extends PreviewMinistryContextNotifier {
  _Ministries({required super.repository, required super.preferencesStorage, required super.ministry});
  void leave() => state = const MinistryContextState(status: MinistryBootstrapStatus.ready);
}

class _NoPort implements MinistryAudioPlayerPort {
  @override
  Stream<MinistryAudioNativeEvent> get events => const Stream.empty();
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _NoRepo implements MinistryAudioRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Never asked for anything: the fake below does not open through it.
MinistryAudioCache _unusedCache() => MinistryAudioCache(
      manager: MinistryAudioDownloadManager(
        repository: _NoRepo(),
        transport: FakeTransport(behavior: (_, __, ___) => const Stream.empty()),
        storage: FakeStorage('unused'),
        context: () => null,
      ),
    );

/// The playback as the views see it; the real controller has its own tests.
class _Playback extends MinistryAudioPlaybackController {
  _Playback() : super(cache: _unusedCache(), port: _NoPort(), context: () => null);

  final List<String> calls = [];

  @override
  Future<void> open(String recordingId) async {
    calls.add('open:$recordingId');
    state = MinistryAudioPlaybackState(
      phase: MinistryAudioPlaybackPhase.ready,
      recordingId: recordingId,
      durationFrames: 80000,
      sampleRate: 8000,
      channels: [
        (id: MinistryStemId.values[0], name: 'Click'),
        (id: MinistryStemId.values[1], name: 'Voz'),
      ],
      gains: const [1, 1],
      muted: const [false, false],
      solo: const [false, false],
    );
  }

  @override
  Future<void> play() async {
    calls.add('play');
    state = state.copyWith(phase: MinistryAudioPlaybackPhase.playing);
  }

  @override
  Future<void> setTrackMuted(MinistryStemId stem, bool value) async {
    calls.add('mute:${stem.index}:$value');
    state = state.copyWith(muted: [value, false]);
  }

  @override
  Future<void> refresh() async {}

  @override
  Future<bool> close() async {
    calls.add('close');
    if (mounted) state = const MinistryAudioPlaybackState();
    return true;
  }

  /// What the player does on its own when the app goes to the background.
  void endOnItsOwn() => state = const MinistryAudioPlaybackState();

  void reachEnd() =>
      state = state.copyWith(phase: MinistryAudioPlaybackPhase.completed);

  /// Someone else, such as the library mixer, opens another recording.
  void takenBy(String recordingId) => state = state.copyWith(recordingId: recordingId);
}

void main() {
  late InMemoryPreferencesStorage prefs;
  late _Playback playback;

  setUp(() {
    prefs = InMemoryPreferencesStorage();
    playback = _Playback();
  });

  Widget app(_Source source,
      {bool enabled = true,
      String? version = 'v-a',
      String ministry = 'preview-ministry-1',
      ValueNotifier<String?>? versions}) {
    final auth = PreviewAuthRepository(initialUser: mockUser);
    final ministries = PreviewMinistryRepository(ministry: mockMinistry);
    final router = GoRouter(routes: [
      GoRoute(
        path: '/',
        builder: (_, __) => Scaffold(
          body: ValueListenableBuilder<String?>(
            valueListenable: versions ?? ValueNotifier<String?>(version),
            builder: (_, current, __) => SongMultitrackSection(
                ministryId: ministry, songId: 'song-1', versionId: current),
          ),
        ),
      ),
    ]);
    return ProviderScope(
      overrides: [
        preferencesStorageProvider.overrideWithValue(prefs),
        authRepositoryProvider.overrideWithValue(auth),
        authNotifierProvider.overrideWith((ref) => _Auth(auth, mockUser)),
        ministryRepositoryProvider.overrideWithValue(ministries),
        ministryContextNotifierProvider.overrideWith((ref) => _Ministries(
              repository: ministries,
              preferencesStorage: prefs,
              ministry: mockMinistry,
            )),
        ministryAudioLibraryEnabledProvider.overrideWithValue(enabled),
        songMultitrackSourceProvider.overrideWithValue(source),
        ministryAudioPlaybackControllerProvider.overrideWith((ref) => playback),
      ],
      child: MaterialApp.router(routerConfig: router),
    );
  }

  testWidgets('stays out of builds without the library and of other ministries', (tester) async {
    final source = _Source((_, __) => _page([_recording(recordingId, 'Única')]));
    await tester.pumpWidget(app(source, enabled: false));
    await tester.pumpAndSettle();
    await tester.pumpWidget(const SizedBox());
    await tester.pumpWidget(app(source, ministry: 'another-ministry'));
    await tester.pumpAndSettle();
    expect(find.byKey(_rehearse), findsNothing);
    expect(source.calls, isEmpty);
  });

  testWidgets('shows nothing when the version has no multitrack', (tester) async {
    final source = _Source((_, __) => _page(const []));
    await tester.pumpWidget(app(source));
    await tester.pumpAndSettle();
    expect(source.calls, [
      ('preview-ministry-1', 'song-1', 'v-a'),
      ('preview-ministry-1', 'song-1', null),
    ]);
    expect(find.byKey(_rehearse), findsNothing);
  });

  testWidgets('opens the only multitrack directly', (tester) async {
    await tester.pumpWidget(app(_Source((version, _) =>
        _page(version == null ? [_recording(recordingId, 'Única')] : const []))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
    expect(playback.calls, ['open:$recordingId']);
    expect(find.byKey(const ValueKey('rehearsal_sheet')), findsOneWidget);
  });

  testWidgets('lists the version first and then the whole song, identified', (tester) async {
    final source = _Source((version, _) => version == null
        ? _page([_recording(otherRecordingId, 'Abertura')])
        : _page([_recording(recordingId, 'Zimbro')]));
    await tester.pumpWidget(app(source));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
    expect(source.calls.map((call) => call.$3), ['v-a', null]);
    expect(tester.getTopLeft(find.text('Zimbro')).dy,
        lessThan(tester.getTopLeft(find.text('Abertura')).dy));
    expect(
        find.descendant(
            of: find.byKey(ValueKey('song_multitrack_option_$otherRecordingId')),
            matching: find.textContaining('Música inteira')),
        findsOneWidget);
    expect(find.textContaining('Música inteira'), findsOneWidget);
  });

  for (final change in ['user', 'ministry', 'logout']) {
    testWidgets('an open list is closed when the $change changes', (tester) async {
      final source = _Source((version, cursor) => version == null
          ? _page(const [])
          : _page([_recording(recordingId, 'Zimbro'), _recording(otherRecordingId, 'Abertura')]));
      await tester.pumpWidget(app(source));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(_rehearse));
      await tester.pumpAndSettle();
      expect(find.text('Zimbro'), findsOneWidget);
      source.answer = (_, __) => _page(const []);
      final container = ProviderScope.containerOf(tester.element(find.byType(SongMultitrackSection)));
      switch (change) {
        case 'user':
          (container.read(authNotifierProvider.notifier) as _Auth)
              .become(AuthState.authenticated(mockUser.copyWith(id: 'another-user')));
        case 'logout':
          (container.read(authNotifierProvider.notifier) as _Auth)
              .become(const AuthState.unauthenticated());
        case 'ministry':
          (container.read(ministryContextNotifierProvider.notifier) as _Ministries).leave();
      }
      await tester.pumpAndSettle();
      expect(find.text('Zimbro'), findsNothing);
      expect(find.byType(BottomSheet), findsNothing);
      expect(find.byKey(_rehearse), findsNothing);
      expect(playback.calls, isEmpty);
    });
  }

  testWidgets('an open list is closed when the version changes', (tester) async {
    final versions = ValueNotifier<String?>('v-a');
    final source = _Source((version, _) => _page(version == 'v-a'
        ? [_recording(recordingId, 'Zimbro'), _recording(otherRecordingId, 'Abertura')]
        : const []));
    await tester.pumpWidget(app(source, versions: versions));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsOneWidget);
    versions.value = 'v-b';
    await tester.pumpAndSettle();
    expect(find.byType(BottomSheet), findsNothing);
    expect(find.byKey(_rehearse), findsNothing);
  });

  testWidgets('orders numbers as numbers and shows a relinked recording once', (tester) async {
    await tester.pumpWidget(app(_Source((version, _) => _page(version == null
        ? [_recording(recordingId, 'Base 10')]
        : [_recording(recordingId, 'Base 10'), _recording(otherRecordingId, 'Base 2')]))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
    expect(find.byType(ListTile), findsNWidgets(2));
    expect(tester.getTopLeft(find.text('Base 2')).dy,
        lessThan(tester.getTopLeft(find.text('Base 10')).dy));
  });

  testWidgets('lists several by title and marks the last choice', (tester) async {
    final source = _Source((version, cursor) => version == null
        ? _page(const [])
        : cursor == null
            ? _page([_recording(recordingId, 'Zimbro')], 'next')
            : _page([_recording(otherRecordingId, 'Água')]));
    await tester.pumpWidget(app(source));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.text('Água')).dy,
        lessThan(tester.getTopLeft(find.text('Zimbro')).dy));
    expect(find.textContaining('Última escolha'), findsNothing);
    await tester.tap(find.text('Zimbro'));
    await tester.pumpAndSettle();
    expect(playback.calls, ['open:$recordingId']);

    await tester.pumpWidget(const SizedBox());
    playback = _Playback();
    await tester.pumpWidget(app(source));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
    final marked = tester.widget<ListTile>(find.byKey(ValueKey('song_multitrack_option_$recordingId')));
    expect(marked.selected, isTrue);
    expect(find.textContaining('Última escolha'), findsOneWidget);
  });

  testWidgets('a late answer of the previous version is dropped', (tester) async {
    final old = Completer<MinistryAudioPage>();
    final source = _Source((version, _) => version == 'v-a' ? old.future : _page(const []));
    await tester.pumpWidget(app(source));
    await tester.pump();
    await tester.pumpWidget(app(source, version: 'v-b'));
    await tester.pumpAndSettle();
    old.complete(_pageOf([_recording(recordingId, 'Antiga')]));
    await tester.pumpAndSettle();
    expect(find.byKey(_rehearse), findsNothing);
  });

  testWidgets('a failed query can be retried', (tester) async {
    final source = _Source((_, __) async => throw const AppFailure(message: 'sem rede'));
    await tester.pumpWidget(app(source));
    await tester.pumpAndSettle();
    source.answer = (version, _) =>
        _page(version == null ? const [] : [_recording(recordingId, 'Única')]);
    await tester.tap(find.byKey(const ValueKey('song_multitrack_retry')));
    await tester.pumpAndSettle();
    expect(find.byKey(_rehearse), findsOneWidget);
  });

  Future<void> rehearse(WidgetTester tester, {ValueNotifier<String?>? versions}) async {
    await tester.pumpWidget(app(
        _Source((version, _) =>
            _page(version == 'v-a' ? [_recording(recordingId, 'Única')] : const [])),
        versions: versions));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(_rehearse));
    await tester.pumpAndSettle();
  }

  const sheet = ValueKey('rehearsal_sheet');
  const mini = ValueKey('rehearsal_mini');

  testWidgets('the sheet, the minimal bar and full screen share one playback', (tester) async {
    await rehearse(tester);
    await tester.tap(find.byKey(const ValueKey('rehearsal_play')));
    await tester.pump();
    await tester.tap(find.byTooltip('Mudo Click'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('rehearsal_minimize')));
    await tester.pumpAndSettle();
    expect(find.byKey(sheet), findsNothing);
    expect(find.byKey(mini), findsOneWidget);
    expect(find.text('2 faixas · click sem som'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('rehearsal_expand')));
    await tester.pumpAndSettle();
    expect(find.byKey(sheet), findsOneWidget);
    expect(find.byKey(mini), findsNothing);
    await tester.tap(find.byKey(const ValueKey('rehearsal_fullscreen')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('mixer_back_to_chords')), findsOneWidget);
    expect(find.byKey(const ValueKey('mixer_pause')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('mixer_back_to_chords')));
    await tester.pumpAndSettle();
    expect(find.byKey(sheet), findsOneWidget);
    expect(playback.calls, ['open:$recordingId', 'play', 'mute:0:true']);
    await tester.pumpWidget(const SizedBox());
    await tester.pumpAndSettle();
    expect(playback.calls.last, 'close');
  });

  testWidgets('full screen can be opened from the song, without closing on the way back', (tester) async {
    await tester.pumpWidget(app(_Source((version, _) =>
        _page(version == 'v-a' ? [_recording(recordingId, 'Única')] : const []))));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('song_multitrack_fullscreen')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cifra'));
    await tester.pumpAndSettle();
    expect(playback.calls, ['open:$recordingId']);
    await tester.pumpWidget(const SizedBox());
  });

  for (final way in ['version', 'sheet', 'end']) {
    testWidgets('the playback ends once on $way', (tester) async {
      final versions = ValueNotifier<String?>('v-a');
      await rehearse(tester, versions: versions);
      if (way == 'end') {
        await tester.tap(find.byKey(const ValueKey('rehearsal_end')));
      } else {
        // With the sheet open or minimized, another version takes it away.
        if (way == 'version') {
          await tester.tap(find.byKey(const ValueKey('rehearsal_minimize')));
          await tester.pumpAndSettle();
        }
        versions.value = 'v-b';
      }
      await tester.pumpAndSettle();
      expect(find.byKey(sheet), findsNothing);
      expect(find.byKey(mini), findsNothing);
      expect(playback.calls, ['open:$recordingId', 'close']);
    });
  }

  for (final view in ['sheet', 'mini', 'full']) {
    testWidgets('a playback ended by the player leaves no waiting $view', (tester) async {
      await rehearse(tester);
      if (view == 'mini') await tester.tap(find.byKey(const ValueKey('rehearsal_minimize')));
      if (view == 'full') await tester.tap(find.byKey(const ValueKey('rehearsal_fullscreen')));
      await tester.pumpAndSettle();
      playback.endOnItsOwn();
      await tester.pumpAndSettle();
      expect(find.byKey(sheet), findsNothing);
      expect(find.byKey(mini), findsNothing);
      expect(find.byKey(const ValueKey('mixer_back_to_chords')), findsNothing);
      expect(find.text('A reprodução foi encerrada.'), findsOneWidget);
      await tester.tap(find.byKey(_rehearse));
      await tester.pumpAndSettle();
      expect(find.byKey(sheet), findsOneWidget);
      expect(playback.calls, ['open:$recordingId', 'open:$recordingId']);
      await tester.pumpWidget(const SizedBox());
    });
  }

  testWidgets('one tap plays again after the end', (tester) async {
    await rehearse(tester);
    playback.reachEnd();
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('rehearsal_play')));
    await tester.pumpAndSettle();
    expect(playback.calls, ['open:$recordingId', 'open:$recordingId', 'play']);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('no sheet follows a full screen that another destination replaced', (tester) async {
    await rehearse(tester);
    await tester.tap(find.byKey(const ValueKey('rehearsal_fullscreen')));
    await tester.pumpAndSettle();
    final navigator = tester.state<NavigatorState>(find.byType(Navigator).last);
    navigator.pop();
    navigator.push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('destino'))));
    await tester.pumpAndSettle();
    expect(find.text('destino'), findsOneWidget);
    expect(find.byKey(sheet), findsNothing);
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets('a playback taken by another screen is not closed by the song', (tester) async {
    await rehearse(tester);
    await tester.tap(find.byKey(const ValueKey('rehearsal_minimize')));
    await tester.pumpAndSettle();
    playback.takenBy(otherRecordingId);
    await tester.pumpAndSettle();
    expect(find.byKey(mini), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await tester.pumpAndSettle();
    expect(playback.calls, ['open:$recordingId']);
  });
}
