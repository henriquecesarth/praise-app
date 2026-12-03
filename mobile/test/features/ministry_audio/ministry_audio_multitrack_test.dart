import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/core/audio/rehearsal_package_validator.dart'
    show IncrementalSha256;
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_download_manager.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_player_port.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_repository.dart';
import 'package:louvaio_mobile/features/ministry_audio/domain/ministry_audio_models.dart';

import 'data/ministry_audio_download_manager_test.dart'
    show FakeStorage, FakeTransport;
import 'ministry_audio_fixtures.dart';

// Imported multitracks (manifest schema 3): contract, private cache and the
// message handed to the native engine.

const _rate = 44100;
const _size = 4000;

List<int> _payload(String id) =>
    List<int>.generate(_size, (i) => (i * 11 + id.codeUnitAt(1) * 5) & 0xFF);

Map<String, dynamic> _track(
  int n, {
  bool mp3 = true,
  int? frames,
  Map<String, dynamic>? override,
}) {
  final f = frames ?? (mp3 ? 1152 * 40 : 989);
  return {
    'id': 't$n',
    'name': 'Faixa $n',
    'codec': mp3 ? 'mp3' : 'pcm_s16le',
    'sampleRate': _rate,
    'channels': mp3 && n == 2 ? 1 : 2,
    'frames': f,
    'durationSeconds': f / _rate,
    'sizeBytes': _size,
    'sha256': IncrementalSha256.computeHex(_payload('t$n')),
    if (!mp3) 'dataOffset': 44,
    ...?override,
  };
}

Map<String, dynamic> _manifest(List<Map<String, dynamic>> tracks) =>
    manifestJson(
      stems: tracks,
      override: {
        'schemaVersion': 3,
        'model': {'id': 'imported', 'version': '1'},
      },
    );

Map<String, dynamic> _playback(List<Map<String, dynamic>> tracks) => {
      'manifest': _manifest(tracks),
      'expiresAt': 4000000000000,
      'transfer': 'direct',
      'tracks': [
        for (final t in tracks.reversed)
          {'id': t['id'], 'url': 'https://r2.example.test/o/${t['id']}?s=1'},
      ],
    };

List<Map<String, dynamic>> _eight({bool mp3 = true}) => [
      for (var n = 1; n <= 8; n++)
        _track(n, mp3: mp3, frames: mp3 ? 1152 * (40 + n % 2) : 980 + n),
    ];

class _Repo implements MinistryAudioRepository {
  _Repo(this.playback);
  MinistryAudioPlayback playback;

  @override
  Future<MinistryAudioPlayback> getPlayback({
    required String ministryId,
    required String recordingId,
    CancelToken? cancelToken,
  }) async =>
      playback;

  @override
  Future<MinistryAudioPage> listRecordings({
    required String ministryId,
    String query = '',
    int? limit,
    String? cursor,
    CancelToken? cancelToken,
  }) =>
      throw UnimplementedError();
}

Matcher _code(String code) =>
    isA<AppFailure>().having((f) => f.code, 'code', code);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('contract', () {
    test('accepts the tracks the backend derived from real files', () {
      final cases = jsonDecode(File(
              '../shared/fixtures/ministry-audio-multitrack-v3/real-cases.json')
          .readAsStringSync()) as List;
      expect(cases, isNotEmpty);
      for (final c in cases) {
        final stem =
            MinistryAudioStem.imported((c as Map)['manifest'], allowMp3: true);
        expect(stem.name, isNotNull);
      }
    });

    test('8 named tracks: order, longest length and targets', () {
      final playback =
          MinistryAudioPlayback.fromJson(_playback(_eight()), allowMp3: true);
      final m = playback.manifest;
      expect(m.stems.map((s) => s.id), MinistryStemId.tracks.take(8));
      expect(playback.tracks.map((t) => t.id), MinistryStemId.tracks.take(8));
      expect(m.frames, 1152 * 41);
      expect(m.stems[1].channels, 1);
      expect(m.codec, MinistryAudioCodec.mp3);
    });

    test('WAV tracks need no MP3 permission; MP3 tracks do', () {
      expect(
          MinistryAudioPlayback.fromJson(_playback(_eight(mp3: false)))
              .manifest
              .codec,
          MinistryAudioCodec.pcm);
      expect(() => MinistryAudioPlayback.fromJson(_playback(_eight())),
          throwsA(_code(MinistryAudioContract.unsupportedCodecCode)));
    });

    test('accepts ten tracks, the most a recording may carry', () {
      final playback = MinistryAudioPlayback.fromJson(
          _playback([for (var n = 1; n <= 10; n++) _track(n)]),
          allowMp3: true);
      expect(playback.manifest.stems.map((s) => s.id), MinistryStemId.tracks);
      expect(playback.tracks.last.id, MinistryStemId.t10);
    });

    test('rejects what the publication rules forbid', () {
      final bad = <String, List<Map<String, dynamic>>>{
        'one track': [_track(1)],
        'eleven tracks': [for (var n = 1; n <= 11; n++) _track(n)],
        'ids out of order': [_track(2), _track(1)],
        'repeated name': [
          _track(1),
          _track(2, override: {'name': 'FAIXA 1'}),
        ],
        'untrimmed name': [
          _track(1),
          _track(2, override: {'name': ' Voz'}),
        ],
        'mixed codecs': [_track(1), _track(2, mp3: false, frames: 1152 * 40)],
        'different rate': [
          _track(1),
          _track(2, override: {
            'sampleRate': 48000,
            'durationSeconds': 1152 * 40 / 48000,
          }),
        ],
        'lengths too far apart': [_track(1), _track(2, frames: 1152 * 48)],
        'partial MPEG frame': [_track(1), _track(2, frames: 1152 * 40 + 1)],
        'canonical id': [
          _track(1),
          _track(2, override: {'id': 'vocals'}),
        ],
      };
      for (final entry in bad.entries) {
        expect(
          () => MinistryAudioPlayback.fromJson(_playback(entry.value),
              allowMp3: true),
          throwsA(_code(MinistryAudioContract.invalidCode)),
          reason: entry.key,
        );
      }
      final legacy = _playback(_eight())..remove('transfer');
      expect(() => MinistryAudioPlayback.fromJson(legacy, allowMp3: true),
          throwsA(isA<AppFailure>()));
    });
  });

  group('private cache', () {
    late Directory temp;
    late FakeTransport transport;
    const ctx = MinistryAudioDownloadContext(
        userId: 'user_1', sessionGeneration: 1, ministryId: 'min_1', epoch: 'e');

    setUp(() {
      temp = Directory.systemTemp.createTempSync('louvaio_audio_tracks_');
      transport =
          FakeTransport(behavior: (s, a, t) => Stream.value(_payload(s.name)));
    });
    tearDown(() {
      try {
        temp.deleteSync(recursive: true);
      } catch (_) {}
    });

    for (final mp3 in [true, false]) {
      test('stores 8 ${mp3 ? 'MP3' : 'WAV'} tracks and reuses them', () async {
        final repo = _Repo(MinistryAudioPlayback.fromJson(
            _playback(_eight(mp3: mp3)),
            allowMp3: true));
        final manager = MinistryAudioDownloadManager(
          repository: repo,
          transport: transport,
          storage: FakeStorage(temp.path.replaceAll('\\', '/')),
          context: () => ctx,
          reserveBytes: 0,
        );
        final cache = MinistryAudioCache(manager: manager);
        addTearDown(cache.dispose);

        final first = await cache.ensureCached(
            ministryId: 'min_1', recordingId: recordingId);
        expect(first.fromCache, isFalse);
        expect(first.recording.stemPaths.keys, MinistryStemId.tracks.take(8));
        expect(first.recording.stemPaths[MinistryStemId.t8],
            endsWith('/stem_t8.${mp3 ? 'mp3' : 'wav'}'));
        expect(first.stems.map((s) => s.name).first, 'Faixa 1');
        expect(first.frames, repo.playback.manifest.frames);
        first.release();

        final second = await cache.ensureCached(
            ministryId: 'min_1', recordingId: recordingId);
        expect(second.fromCache, isTrue);
        expect(transport.opens.values.every((n) => n == 1), isTrue);
        second.release();

        final local = await manager.inspectReady(
            ministryId: 'min_1', recordingId: recordingId);
        expect(local!.codec,
            mp3 ? MinistryAudioCodec.mp3 : MinistryAudioCodec.pcm);
        expect(local.frames, repo.playback.manifest.frames);
        expect(local.mp3Alignment, isNull);
        final entry =
            (await cache.entries(ministryId: 'min_1')).single;
        expect(entry.totalBytes, 8 * _size);
        expect((entry.toJson()['files']! as List).length, 8);

        // A new name is a different manifest: the old copy is not served.
        final renamed = _eight(mp3: mp3);
        renamed[0]['name'] = 'Outro nome';
        repo.playback = MinistryAudioPlayback.fromJson(_playback(renamed),
            allowMp3: true);
        final third = await cache.ensureCached(
            ministryId: 'min_1', recordingId: recordingId);
        expect(third.fromCache, isFalse);
        third.release();
      });
    }
  });

  group('native message', () {
    const channel = MethodChannel('test/ministry_audio_tracks');
    final sent = <Map<Object?, Object?>>[];
    setUp(() {
      sent.clear();
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, (call) async {
        sent.add(call.arguments as Map<Object?, Object?>);
        return {'sampleRate': _rate, 'frames': 1000};
      });
    });
    tearDown(() => TestDefaultBinaryMessengerBinding
        .instance.defaultBinaryMessenger
        .setMockMethodCallHandler(channel, null));

    test('describes the tracks, with dataOffset only for WAV', () async {
      final port = MethodChannelMinistryAudioPlayerPort(channel: channel);
      addTearDown(port.dispose);
      for (final codec in MinistryAudioCodec.values) {
        final offset = codec == MinistryAudioCodec.pcm ? 44 : null;
        await port.prepare(
          sessionId: 'session-1',
          userId: 'u',
          ministryId: 'm',
          recordingId: recordingId,
          sampleRate: _rate,
          frames: 1000,
          imported: (
            codec: codec,
            tracks: [
              (id: MinistryStemId.t1, frames: 1000, dataOffset: offset),
              (id: MinistryStemId.t2, frames: 999, dataOffset: offset),
            ],
          ),
        );
      }
      expect(sent[0]['codec'], 'pcm_s16le');
      expect(sent[0]['tracks'], [
        {'id': 't1', 'frames': 1000, 'dataOffset': 44},
        {'id': 't2', 'frames': 999, 'dataOffset': 44},
      ]);
      expect(sent[1]['codec'], 'mp3');
      expect((sent[1]['tracks']! as List).first, {'id': 't1', 'frames': 1000});
      expect(sent[1].keys.toSet(), {
        'sessionId', 'userId', 'ministryId', 'recordingId', 'sampleRate', //
        'frames', 'codec', 'tracks',
      });
    });

    test('playing while decoding sends the size and SHA-256 of every track',
        () async {
      final port = MethodChannelMinistryAudioPlayerPort(channel: channel);
      addTearDown(port.dispose);
      await port.prepare(
        sessionId: 'session-1',
        userId: 'u',
        ministryId: 'm',
        recordingId: recordingId,
        sampleRate: _rate,
        frames: 1152,
        imported: (
          codec: MinistryAudioCodec.mp3,
          tracks: [
            (id: MinistryStemId.t1, frames: 1152, dataOffset: null),
            (id: MinistryStemId.t2, frames: 1152, dataOffset: null),
          ],
        ),
        incrementalStems: {
          MinistryStemId.t1: (sizeBytes: 10, sha256: 'a' * 64),
          MinistryStemId.t2: (sizeBytes: 11, sha256: 'b' * 64),
        },
      );
      expect(sent.single['strategy'], 'incremental');
      expect((sent.single['tracks']! as List).last,
          {'id': 't2', 'frames': 1152, 'sizeBytes': 11, 'sha256': 'b' * 64});
      expect(sent.single.containsKey('stems'), isFalse);
    });
  });
}
