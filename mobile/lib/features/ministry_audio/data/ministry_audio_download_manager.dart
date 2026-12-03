import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:isolate';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart' show visibleForTesting;

import '../../../core/audio/rehearsal_package_validator.dart'
    show IncrementalSha256;
import '../../../core/errors/app_failure.dart';
import '../domain/ministry_audio_models.dart';
import 'ministry_audio_repository.dart';
import 'ministry_audio_storage_info.dart';
import 'ministry_audio_transport.dart';

// The cache shares this library's process-wide gate and local validation
// (private by design), so it lives in the same library.
part 'ministry_audio_cache.dart';

/// Immutable identity of the context a download belongs to.
///
/// Compared with `==` at every checkpoint: user, session generation, ministry
/// and the ministry-context epoch (generation stamp). Any difference means the
/// work is stale (logout, account switch, A -> B -> A, notifier rebuild).
final class MinistryAudioDownloadContext {
  const MinistryAudioDownloadContext({
    required this.userId,
    required this.sessionGeneration,
    required this.ministryId,
    required this.epoch,
  });

  final String userId;
  final int sessionGeneration;
  final String ministryId;
  final Object? epoch;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is MinistryAudioDownloadContext &&
          userId == other.userId &&
          sessionGeneration == other.sessionGeneration &&
          ministryId == other.ministryId &&
          epoch == other.epoch;

  @override
  int get hashCode => Object.hash(userId, sessionGeneration, ministryId, epoch);
}

typedef MinistryAudioDownloadContextProvider = MinistryAudioDownloadContext?
    Function();

/// Verified local copy of one recording. Existence of these files does NOT
/// authorize playback: the next module must revalidate access online.
final class MinistryAudioLocalRecording {
  const MinistryAudioLocalRecording({
    required this.recordingId,
    required this.recordingVersion,
    required this.directoryPath,
    required this.stemPaths,
    this.codec = MinistryAudioCodec.pcm,
    this.sampleRate,
    this.frames,
    this.mp3Alignment,
  });

  final String recordingId;
  final String recordingVersion;
  final String directoryPath;
  final Map<MinistryStemId, String> stemPaths;

  /// Codec of the stored files (`stem_<id>.wav` or `stem_<id>.mp3`).
  final MinistryAudioCodec codec;

  /// Timeline of the LOCAL manifest (set for sets this manager wrote or
  /// verified); the native side re-checks it against the online manifest.
  final int? sampleRate;
  final int? frames;

  /// Only for a v2 MP3 set; identical for the six stems.
  final MinistryAudioMp3Alignment? mp3Alignment;
}

/// SHA-256 of the file at [path], computed off the UI isolate.
Future<String> _hashInBackground(String path) =>
    Isolate.run(() => _hashFileSync(path));

String _hashFileSync(String path) {
  final input = File(path).openSync();
  try {
    final sha = IncrementalSha256();
    final buffer = Uint8List(1 << 18);
    for (var n = input.readIntoSync(buffer);
        n > 0;
        n = input.readIntoSync(buffer)) {
      sha.update(Uint8List.sublistView(buffer, 0, n));
    }
    return sha.digestHex();
  } finally {
    input.closeSync();
  }
}

/// File-system operations, injectable so tests can force failures.
class MinistryAudioFileOps {
  const MinistryAudioFileOps();

  Future<IOSink> openSink(File file) async => file.openWrite();
  Future<void> renameFile(File file, String to) async {
    await file.rename(to);
  }

  Future<void> renameDirectory(Directory dir, String to) async {
    await dir.rename(to);
  }

  /// Reads used by validation/recovery. They must THROW on failure (a missing
  /// file raises [PathNotFoundException]; any other [FileSystemException] is an
  /// access/I/O error): `File.exists()` swallows errors and cannot tell an
  /// absent file from an unreadable one.
  Future<String> readString(File file) => file.readAsString();
  Future<int> length(File file) => file.length();
  Stream<List<int>> openRead(File file) => file.openRead();
}

enum _CheckStatus { valid, invalid, unreadable }

/// Outcome of validating a recording directory. `unreadable` (I/O error) is
/// distinct from `invalid` (definitively not a complete, intact recording) so
/// that a transient read error never leads to deleting a possibly good copy.
final class _Check {
  const _Check(
    this.status, [
    this.recording,
    this.manifestDigest,
    this.totalBytes = 0,
  ]);

  final _CheckStatus status;
  final MinistryAudioLocalRecording? recording;

  /// Identity of the LOCAL manifest (see [_digestOfParts]); only for `valid`.
  final String? manifestDigest;

  /// Sum of the stem sizes declared by the local manifest.
  final int totalBytes;
}

abstract final class MinistryAudioDownloadCodes {
  static const String insufficientSpace = 'AUDIO_STORAGE_INSUFFICIENT';
  static const String writeFailed = 'AUDIO_STORAGE_WRITE_FAILED';
  static const String sizeMismatch = 'AUDIO_SIZE_MISMATCH';
  static const String integrityFailed = 'AUDIO_INTEGRITY_FAILED';
  static const String manifestChanged = 'AUDIO_MANIFEST_CHANGED';
  static const String renewalLimit = 'AUDIO_RENEWAL_LIMIT';
  static const String promotionFailed = 'AUDIO_PROMOTION_FAILED';
  static const String busy = 'AUDIO_DOWNLOAD_BUSY';
}

/// Downloads the six WAV v1 stems of a recording into app-private storage and
/// promotes them transactionally.
///
/// Layout under the ministry root (see [MinistryAudioStorageStatus]):
/// `partial/<recordingId>/` (work area, kept when a run fails),
/// `recordings/<recordingId>/` (promoted, verified), `trash/<tx>/` (replaced
/// copy, deleted after promotion). `staging/` is only a leftover of older builds.
/// Only `recordings/<recordingId>/` is ever "ready", and it only appears via a
/// single directory rename after all six stems are complete and verified, so an
/// interrupted run can never look ready. Nothing outside the ministry root is
/// touched, and no server value is used as a local path.
///
/// Stems are streamed to `*.part` files with a hard byte cap and incremental
/// SHA-256 (O(1) RAM per chunk). Resume is per stem: a later run reuses a
/// completed stem only after its size and SHA-256 match the online manifest.
/// A partially received stem is discarded and restarted; no HTTP Range is used.
/// At most one partial set exists per scope.
final class MinistryAudioDownloadManager {
  MinistryAudioDownloadManager({
    required MinistryAudioRepository repository,
    required MinistryAudioStemTransport transport,
    required MinistryAudioStorageInfoSource storage,
    required MinistryAudioDownloadContextProvider context,
    MinistryAudioFileOps fileOps = const MinistryAudioFileOps(),
    int Function()? nowMillis,
    int reserveBytes = 256 * 1024 * 1024,
    int expirySkewMillis = 20 * 1000,
    // Default: one per stem (at least six). A 600 s WAV stem (~115 MB) can
    // outlive its own grant on a slow link.
    int? maxRenewals,
    int flushThresholdBytes = 1024 * 1024,
    String Function()? transactionId,
    List<Duration> retryDelays = const [
      Duration(seconds: 2),
      Duration(seconds: 8),
    ],
  })  : _retryDelays = retryDelays,
        _repository = repository,
        _transport = transport,
        _storage = storage,
        _context = context,
        _ops = fileOps,
        _now = nowMillis ?? (() => DateTime.now().millisecondsSinceEpoch),
        _reserveBytes = reserveBytes,
        _expirySkewMillis = expirySkewMillis,
        _maxRenewals = maxRenewals,
        _flushThreshold = flushThresholdBytes,
        _txId = transactionId;

  final MinistryAudioRepository _repository;
  final MinistryAudioStemTransport _transport;
  final MinistryAudioStorageInfoSource _storage;
  final MinistryAudioDownloadContextProvider _context;
  final MinistryAudioFileOps _ops;
  final int Function() _now;
  final int _reserveBytes;
  final int _expirySkewMillis;
  final int? _maxRenewals;
  final int _flushThreshold;
  final String Function()? _txId;

  /// Waits before re-trying a playback request or a stem after a transient
  /// failure.
  final List<Duration> _retryDelays;

  static final RegExp _txPattern = RegExp(r'^[A-Za-z0-9_-]{4,64}$');
  int _txCounter = 0;
  bool _disposed = false;
  final Set<CancelToken> _tokens = {};

  /// Process-wide gate: every library operation (download, inspect, recovery)
  /// runs one at a time, across managers, users and ministries. This keeps one
  /// operation from deleting another's staging/backup, prevents two versions of
  /// a recording from being promoted at once, and makes the free-space check
  /// race-free. It is an in-process guarantee only: crash safety never depends
  /// on it (see [_recover], which works purely from the on-disk state).
  static Future<void> _gateTail = Future<void>.value();

  static Future<T> _serialized<T>(Future<T> Function() action) {
    final previous = _gateTail;
    // Created in the root zone: the gate is process-wide, so its future must
    // not be bound to a short-lived zone (e.g. a widget test's FakeAsync),
    // whose microtask queue stops running once that zone ends.
    final done = Zone.root.run(() => Completer<void>());
    _gateTail = done.future;
    return previous.then((_) => action()).whenComplete(done.complete);
  }

  /// Cancels any running download; later calls fail closed.
  void dispose() {
    _disposed = true;
    cancel();
  }

  /// Cancels queued and running downloads of this manager (each run cleans its
  /// own staging).
  void cancel() {
    for (final token in List<CancelToken>.of(_tokens)) {
      if (!token.isCancelled) token.cancel('cancelled');
    }
  }

  // ---------------------------------------------------------------- public

  Future<MinistryAudioLocalRecording> download({
    required String ministryId,
    required String recordingId,
  }) async {
    final token = CancelToken();
    _tokens.add(token);
    try {
      final captured = _context();
      if (captured == null || captured.ministryId != ministryId || _disposed) {
        throw _contextChanged();
      }
      if (!MinistryAudioContract.recordingIdPattern.hasMatch(recordingId)) {
        throw const AppFailure(
          message: 'Identificador de gravação inválido.',
          statusCode: 400,
          code: MinistryAudioContract.invalidCode,
        );
      }
      return await _serialized(
        () => _downloadLocked(ministryId, recordingId, captured, token),
      );
    } finally {
      _tokens.remove(token);
    }
  }

  Future<MinistryAudioLocalRecording> _downloadLocked(
    String ministryId,
    String recordingId,
    MinistryAudioDownloadContext captured,
    CancelToken token, {
    MinistryAudioStorageStatus? knownStatus,
    MinistryAudioPlayback? knownPlayback,
    Future<int> Function(Directory root, int neededBytes, int availableBytes)?
        makeRoom,
  }) async {
    try {
      _assertCurrent(captured, token); // may have waited in the gate queue
      final status = knownStatus ?? await _storage.query();
      _assertCurrent(captured, token);
      final root = Directory(
        status.privateRootFor(userId: captured.userId, ministryId: ministryId),
      );
      await _recover(root);
      _assertCurrent(captured, token);

      var playback = knownPlayback ??
          await _requestPlayback(
            ministryId,
            recordingId,
            token,
            () => _assertCurrent(captured, token),
          );
      _assertCurrent(captured, token);
      final baseline = playback.manifest;

      final needed =
          baseline.stems.fold<int>(0, (sum, s) => sum + s.sizeBytes);
      var available = status.availableBytes;
      final hadPartial = await Directory('${root.path}/partial').exists();
      await _discardOtherPartials(root, recordingId);
      _assertCurrent(captured, token);
      final staging = Directory('${root.path}/partial/$recordingId');
      final kept = await _reusableStems(
        staging,
        baseline,
        () => _assertCurrent(captured, token),
      );
      _assertCurrent(captured, token);
      if (hadPartial) {
        // Cleaning up above may have freed space.
        available = (await _storage.query()).availableBytes;
        _assertCurrent(captured, token);
      }
      // Bytes already on disk belong to this set: they are not needed again.
      for (final stem in baseline.stems) {
        if (kept.contains(stem.id)) available += stem.sizeBytes;
      }
      if (makeRoom != null) {
        // Cache hook: enforce quota / evict LRU sets; returns bytes freed.
        available += await makeRoom(root, needed, available);
        _assertCurrent(captured, token);
      }
      if (available < needed + _reserveBytes) {
        throw const AppFailure(
          message: 'Espaço insuficiente para baixar a gravação.',
          code: MinistryAudioDownloadCodes.insufficientSpace,
        );
      }

      final tx = _newTx();
      await staging.create(recursive: true);

      var renewals = 0;
      final renewalLimit = _maxRenewals ?? math.max(6, baseline.stems.length);
      Future<void> renew() async {
        if (renewals >= renewalLimit) {
          throw const AppFailure(
            message: 'Limite de renovações da autorização de download atingido.',
            code: MinistryAudioDownloadCodes.renewalLimit,
          );
        }
        _assertCurrent(captured, token);
        final fresh = await _requestPlayback(
          ministryId,
          recordingId,
          token,
          () => _assertCurrent(captured, token),
        );
        renewals++; // a failed request is bounded by the retry budget instead
        _assertCurrent(captured, token);
        if (!_sameManifest(baseline, fresh.manifest)) {
          throw const AppFailure(
            message: 'A gravação mudou durante o download.',
            code: MinistryAudioDownloadCodes.manifestChanged,
          );
        }
        playback = fresh;
      }

      for (final stem in baseline.stems) {
        var done = kept.contains(stem.id);
        var retries = 0;
        var rejected = false;
        while (!done) {
          // Outside the try: the renewal request has its own bounded retries.
          if (rejected || playback.isExpired(_now() + _expirySkewMillis)) {
            await renew();
            rejected = false;
          }
          try {
            final target =
                playback.tracks.firstWhere((t) => t.id == stem.id);
            await _downloadStem(
              stem: stem,
              target: target,
              ministryId: ministryId,
              staging: staging,
              captured: captured,
              token: token,
            );
            done = true;
          } on AppFailure catch (e) {
            // The partial stem is already discarded; it restarts from zero.
            if (e.code == MinistryAudioTransferCodes.expired) {
              rejected = true;
              continue;
            }
            _assertCurrent(captured, token);
            if (!_isTransient(e) || retries >= _retryDelays.length) rethrow;
            await _backoff(_retryDelays[retries++], token);
            _assertCurrent(captured, token);
          }
        }
      }

      _assertCurrent(captured, token);
      await _writeLocalManifest(staging, baseline);
      _assertCurrent(captured, token);
      return await _promote(
        root: root,
        staging: staging,
        tx: tx,
        manifest: baseline,
        captured: captured,
        token: token,
      );
    } on AppFailure {
      rethrow;
    } on FileSystemException {
      throw const AppFailure(
        message: 'Falha ao gravar o áudio no armazenamento do aparelho.',
        code: MinistryAudioDownloadCodes.writeFailed,
      );
    }
  }

  /// Ends early when [token] is cancelled; the caller then re-checks.
  static Future<void> _backoff(Duration delay, CancelToken token) =>
      Future.any<void>([Future<void>.delayed(delay), token.whenCancel]);

  /// Playback authorization, asked again after a transient API failure with the
  /// same bounded waits as a stem. [checkpoint] throws once the caller's context
  /// is gone, so nothing is requested for a context that no longer exists.
  Future<MinistryAudioPlayback> _requestPlayback(
    String ministryId,
    String recordingId,
    CancelToken token,
    void Function() checkpoint,
  ) async {
    for (var retries = 0;; retries++) {
      try {
        return await _repository.getPlayback(
          ministryId: ministryId,
          recordingId: recordingId,
          cancelToken: token,
        );
      } on AppFailure catch (e) {
        // First: a request aborted by [token] looks like a network failure.
        checkpoint();
        if (!_isTransientRequest(e) || retries >= _retryDelays.length) rethrow;
        await _backoff(_retryDelays[retries], token);
        checkpoint();
      }
    }
  }

  /// Timeout/no connection (`NETWORK_ERROR`), 429 or 5xx. An invalid response is
  /// deterministic and is not asked again; 401/403/404 fail closed at once.
  static bool _isTransientRequest(AppFailure e) {
    if (e.code == 'NETWORK_ERROR') return true;
    final status = e.statusCode;
    return e.code != MinistryAudioContract.invalidCode &&
        status != null &&
        (status >= 500 || status == 429);
  }

  static bool _isTransient(AppFailure e) {
    if (e.code == 'NETWORK_ERROR') return true;
    final status = e.statusCode;
    return e.code == MinistryAudioTransferCodes.failed &&
        status != null &&
        (status >= 500 || status == 429);
  }

  /// Keeps a single partial set per scope.
  Future<void> _discardOtherPartials(Directory root, String recordingId) async {
    final partial = Directory('${root.path}/partial');
    if (!await partial.exists()) return;
    for (final e in await partial.list(followLinks: false).toList()) {
      if (e.uri.pathSegments.lastWhere((s) => s.isNotEmpty) == recordingId) {
        continue;
      }
      if (e is Directory) {
        await _deleteQuietly(e);
      } else if (e is File) {
        await _deleteFileQuietly(e);
      }
    }
  }

  /// Stems of an earlier run that match [manifest] by size and SHA-256. Every
  /// other fixed name in [dir] is deleted.
  Future<Set<MinistryStemId>> _reusableStems(
    Directory dir,
    MinistryAudioManifest manifest,
    void Function() checkpoint,
  ) async {
    final kept = <MinistryStemId>{};
    if (!await dir.exists()) return kept;
    await _deleteFileQuietly(File('${dir.path}/manifest.json'));
    final wanted = {for (final s in manifest.stems) s.id: s};
    for (final id in MinistryStemId.all) {
      checkpoint(); // hashing large files must not outlive its context
      final stem = wanted[id];
      for (final codec in MinistryAudioCodec.values) {
        final path = '${dir.path}/${_stemFileName(id, codec)}';
        await _deleteFileQuietly(File('$path.part'));
        final file = File(path);
        if (!await file.exists()) continue;
        var intact = false;
        if (stem != null && codec == stem.codec) {
          try {
            intact = await _ops.length(file) == stem.sizeBytes &&
                await _sha256Of(file) == stem.sha256;
          } on FileSystemException {
            intact = false; // a partial copy: simply fetched again
          }
        }
        if (intact) {
          kept.add(id);
        } else {
          await _deleteFileQuietly(file);
        }
      }
    }
    return kept;
  }

  /// Returns the local copy only if it is complete AND intact: manifest, every
  /// file with the exact size and (by default) its SHA-256,
  /// streamed in bounded blocks. A same-size file with altered content is not
  /// ready. Also runs crash recovery first (under the process-wide gate), so a
  /// recording interrupted mid-replacement is restored before it is judged.
  /// Never proves authorization: playback must revalidate access online.
  ///
  /// Limitation: the check compares the files with the local `manifest.json`
  /// that this manager wrote; it detects corruption and accidental changes, not
  /// a deliberate rewrite of both. The online manifest remains the authority.
  ///
  /// `verifyContent: false` is a SUPERFICIAL check (presence and sizes only):
  /// it does not prove integrity and must never be used to authorize playback.
  ///
  /// Returns `null` when there is no valid local copy or when the context
  /// (user, session, ministry, context stamp) or this manager changed at any
  /// point, including while the call waited in the queue: paths of a previous
  /// account or ministry are never handed out.
  Future<MinistryAudioLocalRecording?> inspectReady({
    required String ministryId,
    required String recordingId,
    bool verifyContent = true,
  }) async {
    final captured = _context();
    if (_disposed ||
        captured == null ||
        captured.ministryId != ministryId ||
        !MinistryAudioContract.recordingIdPattern.hasMatch(recordingId)) {
      return null;
    }
    bool stale() => _disposed || _context() != captured;
    return _serialized(() async {
      if (stale()) return null; // waited in the queue: no side effects
      final status = await _storage.query();
      if (stale()) return null;
      final root = Directory(
        status.privateRootFor(userId: captured.userId, ministryId: ministryId),
      );
      await _recover(root);
      if (stale()) return null;
      final result = await _verifyRecording(
        Directory('${root.path}/recordings/$recordingId'),
        expectedRecordingId: recordingId,
        deep: verifyContent,
      );
      return stale() ? null : result;
    });
  }

  // --------------------------------------------------------------- helpers

  static const String _localSchema = 'louvaio-ministry-audio-local-v1';

  /// MP3 sets use their own schema: a WAV-only build never mistakes them for
  /// WAV sets, and existing WAV caches keep their schema and file names.
  static const String _localSchemaMp3 = 'louvaio-ministry-audio-local-mp3-v1';

  /// Imported multitracks (manifest schema 3), WAV or MP3.
  static const String _localSchemaTracks =
      'louvaio-ministry-audio-local-multitrack-v1';

  /// What identifies one imported track besides its id, rate, frames, size and
  /// SHA-256. The name is JSON-encoded: it may contain the separators.
  static String _trackPart(
    String id,
    Object? sampleRate,
    Object? frames,
    Object? size,
    Object? sha,
    Object? channels,
    Object? dataOffset,
    Object? name,
  ) =>
      '$id:$sampleRate:$frames:$size:$sha:$channels:${dataOffset ?? ''}:'
      '${jsonEncode(name)}';

  static String _stemFileName(
    MinistryStemId id, [
    MinistryAudioCodec codec = MinistryAudioCodec.pcm,
  ]) =>
      'stem_${id.name}.${codec.extension}';

  AppFailure _contextChanged() => const AppFailure(
        message: 'O ministério ou a sessão mudou durante o download.',
        code: HttpMinistryAudioRepository.contextChangedCode,
      );

  void _assertCurrent(MinistryAudioDownloadContext captured, CancelToken token) {
    if (_disposed || token.isCancelled || _context() != captured) {
      if (!token.isCancelled) token.cancel('context changed');
      throw _contextChanged();
    }
  }

  String _newTx() {
    final generated = _txId?.call();
    if (generated != null) {
      if (!_txPattern.hasMatch(generated)) {
        throw ArgumentError.value(generated, 'transactionId');
      }
      return generated;
    }
    _txCounter++;
    return 'tx${DateTime.now().microsecondsSinceEpoch.toRadixString(36)}_$_txCounter';
  }

  bool _sameManifest(MinistryAudioManifest a, MinistryAudioManifest b) {
    if (a.recordingId != b.recordingId ||
        a.schemaVersion != b.schemaVersion ||
        a.codec != b.codec ||
        a.recordingVersion != b.recordingVersion ||
        a.model.id != b.model.id ||
        a.model.version != b.model.version ||
        a.stems.length != b.stems.length) {
      return false;
    }
    for (var i = 0; i < a.stems.length; i++) {
      final x = a.stems[i];
      final y = b.stems[i];
      if (x.id != y.id ||
          x.sampleRate != y.sampleRate ||
          x.frames != y.frames ||
          x.sizeBytes != y.sizeBytes ||
          x.sha256 != y.sha256 ||
          x.mp3Alignment != y.mp3Alignment ||
          x.name != y.name ||
          x.channels != y.channels ||
          x.dataOffset != y.dataOffset) {
        return false;
      }
    }
    return true;
  }

  Future<void> _downloadStem({
    required MinistryAudioStem stem,
    required MinistryAudioTransferTarget target,
    required String ministryId,
    required Directory staging,
    required MinistryAudioDownloadContext captured,
    required CancelToken token,
  }) async {
    final name = _stemFileName(stem.id, stem.codec);
    final part = File('${staging.path}/$name.part');
    if (await part.exists()) await part.delete();

    final response = await _transport.open(
      target,
      ministryId: ministryId,
      cancelToken: token,
    );
    _assertCurrent(captured, token);
    final declared = response.contentLength;
    if (declared != null && declared != stem.sizeBytes) {
      throw _sizeMismatch();
    }

    final sink = await _ops.openSink(part);
    var closed = false;
    try {
      final sha = IncrementalSha256();
      var received = 0;
      var pending = 0;
      // A dropped or stalled connection surfaces here as a raw Dio/IO error.
      final body = response.body.handleError((Object error) {
        _assertCurrent(captured, token);
        if (error is AppFailure) throw error;
        throw AppFailure.network(
          message: 'A transferência do áudio foi interrompida.',
        );
      });
      await for (final chunk in body) {
        _assertCurrent(captured, token);
        received += chunk.length;
        if (received > stem.sizeBytes) throw _sizeMismatch();
        sha.update(chunk);
        sink.add(chunk);
        pending += chunk.length;
        if (pending >= _flushThreshold) {
          await sink.flush();
          pending = 0;
        }
      }
      _assertCurrent(captured, token);
      if (received != stem.sizeBytes) throw _sizeMismatch();
      await sink.flush();
      closed = true;
      await sink.close();
      if (sha.digestHex() != stem.sha256) {
        await _deleteFileQuietly(part);
        throw const AppFailure(
          message: 'A integridade do arquivo de áudio não pôde ser confirmada.',
          code: MinistryAudioDownloadCodes.integrityFailed,
        );
      }
      await _ops.renameFile(part, '${staging.path}/$name');
    } on FileSystemException {
      throw const AppFailure(
        message: 'Falha ao gravar o áudio no armazenamento do aparelho.',
        code: MinistryAudioDownloadCodes.writeFailed,
      );
    } finally {
      if (!closed) {
        try {
          await sink.close();
        } catch (_) {}
      }
      if (await part.exists()) await _deleteFileQuietly(part);
    }
  }

  AppFailure _sizeMismatch() => const AppFailure(
        message: 'O tamanho do arquivo de áudio não confere com o manifesto.',
        code: MinistryAudioDownloadCodes.sizeMismatch,
      );

  Future<void> _writeLocalManifest(
    Directory staging,
    MinistryAudioManifest manifest,
  ) async {
    final file = File('${staging.path}/manifest.json');
    final imported = manifest.isImported;
    final mp3 = !imported && manifest.codec == MinistryAudioCodec.mp3;
    final json = jsonEncode({
      'schema': imported
          ? _localSchemaTracks
          : (mp3 ? _localSchemaMp3 : _localSchema),
      if (imported) 'codec': manifest.codec.name,
      'recordingId': manifest.recordingId,
      'recordingVersion': manifest.recordingVersion,
      'model': {'id': manifest.model.id, 'version': manifest.model.version},
      'stems': [
        for (final s in manifest.stems)
          {
            'id': s.id.name,
            'sampleRate': s.sampleRate,
            'frames': s.frames,
            'sizeBytes': s.sizeBytes,
            'sha256': s.sha256,
            if (imported) ...{
              'name': s.name,
              'channels': s.channels,
              if (s.dataOffset != null) 'dataOffset': s.dataOffset,
            },
            if (mp3)
              'alignment': {
                'encoderDelayFrames': s.mp3Alignment!.encoderDelayFrames,
                'paddingFrames': s.mp3Alignment!.paddingFrames,
                'mpegAudioFrames': s.mp3Alignment!.mpegAudioFrames,
              },
          },
      ],
    });
    final sink = await _ops.openSink(file);
    try {
      sink.add(utf8.encode(json));
      await sink.flush();
    } finally {
      await sink.close();
    }
  }

  Future<MinistryAudioLocalRecording> _promote({
    required Directory root,
    required Directory staging,
    required String tx,
    required MinistryAudioManifest manifest,
    required MinistryAudioDownloadContext captured,
    required CancelToken token,
  }) async {
    // Every verified file + manifest must be present before promotion.
    final ids = [for (final s in manifest.stems) s.id];
    for (final id in ids) {
      if (!await File('${staging.path}/${_stemFileName(id, manifest.codec)}')
          .exists()) {
        throw _promotionFailed();
      }
    }
    if (!await File('${staging.path}/manifest.json').exists()) {
      throw _promotionFailed();
    }
    final recordings = Directory('${root.path}/recordings');
    await recordings.create(recursive: true);
    final finalDir = Directory('${recordings.path}/${manifest.recordingId}');
    final trash = Directory('${root.path}/trash/$tx');
    var movedOld = false;
    try {
      _assertCurrent(captured, token);
      if (await finalDir.exists()) {
        await Directory('${root.path}/trash').create(recursive: true);
        await _ops.renameDirectory(finalDir, trash.path);
        movedOld = true;
      }
      _assertCurrent(captured, token);
      await _ops.renameDirectory(staging, finalDir.path);
    } catch (e) {
      if (movedOld && !await finalDir.exists()) {
        try {
          await _ops.renameDirectory(trash, finalDir.path); // restore previous
        } catch (_) {}
      }
      if (e is AppFailure) rethrow;
      throw _promotionFailed();
    }
    await _deleteQuietly(trash);
    return MinistryAudioLocalRecording(
      recordingId: manifest.recordingId,
      recordingVersion: manifest.recordingVersion,
      directoryPath: finalDir.path,
      stemPaths: {
        for (final id in ids)
          id: '${finalDir.path}/${_stemFileName(id, manifest.codec)}',
      },
      codec: manifest.codec,
      sampleRate: manifest.sampleRate,
      frames: manifest.frames,
      mp3Alignment: manifest.stems.first.mp3Alignment,
    );
  }

  AppFailure _promotionFailed() => const AppFailure(
        message: 'Não foi possível concluir o download do áudio.',
        code: MinistryAudioDownloadCodes.promotionFailed,
      );

  // -------------------------------------------------------------- recovery

  /// Crash recovery for ONE ministry root, derived purely from the on-disk
  /// state (no journal, no in-memory state). It must run inside the gate.
  ///
  /// * `staging/*` is never ready and never the only copy of anything (a
  ///   promotion is a single atomic rename), so it is discarded.
  /// * `trash/<tx>` holds a replaced recording moved there by a promotion. It
  ///   is self-describing (its own `manifest.json` names the recording), so:
  ///   - final present and intact -> the new version stands; the backup goes;
  ///   - final missing           -> the backup is restored (if intact);
  ///   - final present but damaged and the backup intact -> the damaged final
  ///     is set aside, the backup restored, then the damaged copy deleted.
  ///   A backup is deleted only after the final state is established, and an
  ///   unreadable backup (I/O error) is kept, never deleted on a guess.
  /// Every step is an atomic rename or an idempotent delete, so a crash during
  /// recovery leaves a state that the next recovery resolves the same way.
  Future<void> _recover(Directory root) async {
    final staging = Directory('${root.path}/staging');
    if (await staging.exists()) {
      await for (final e in staging.list(followLinks: false)) {
        if (e is Directory) {
          await _deleteQuietly(e);
        } else if (e is File) {
          await _deleteFileQuietly(e);
        }
      }
    }
    final trash = Directory('${root.path}/trash');
    if (!await trash.exists()) return;
    final entries = await trash.list(followLinks: false).toList();
    for (final entity in entries) {
      if (entity is File) {
        await _deleteFileQuietly(entity);
      } else if (entity is Directory) {
        await _recoverBackup(root, entity);
      }
    }
  }

  static const String _badPrefix = 'bad_';

  Future<void> _recoverBackup(Directory root, Directory backup) async {
    final name = backup.uri.pathSegments.lastWhere((s) => s.isNotEmpty);
    if (name.startsWith(_badPrefix)) {
      await _deleteQuietly(backup); // damaged copy set aside by a recovery
      return;
    }
    final saved = await _check(backup, deep: true);
    if (saved.status == _CheckStatus.unreadable) return; // keep, retry later
    if (saved.status == _CheckStatus.invalid) {
      await _deleteQuietly(backup); // no restorable content
      return;
    }
    final id = saved.recording!.recordingId;
    final recordings = Directory('${root.path}/recordings');
    final finalDir = Directory('${recordings.path}/$id');
    if (!await finalDir.exists()) {
      await recordings.create(recursive: true);
      await _ops.renameDirectory(backup, finalDir.path);
      return;
    }
    final current = await _check(finalDir, expectedRecordingId: id, deep: true);
    switch (current.status) {
      case _CheckStatus.valid:
        await _deleteQuietly(backup);
      case _CheckStatus.unreadable:
        return;
      case _CheckStatus.invalid:
        final aside = Directory('${root.path}/trash/$_badPrefix$name');
        await _ops.renameDirectory(finalDir, aside.path);
        await _ops.renameDirectory(backup, finalDir.path);
        await _deleteQuietly(aside);
    }
  }

  Future<MinistryAudioLocalRecording?> _verifyRecording(
    Directory dir, {
    required String expectedRecordingId,
    required bool deep,
  }) async =>
      (await _check(dir, expectedRecordingId: expectedRecordingId, deep: deep))
          .recording;

  /// Validates a recording directory against its own `manifest.json`: schema,
  /// exactly the six known stems (or the 2 to 10 imported tracks), exact sizes
  /// and (when [deep]) the SHA-256 of each file, read in bounded blocks.
  Future<_Check> _check(
    Directory dir, {
    String? expectedRecordingId,
    required bool deep,
  }) async {
    try {
      final manifestFile = File('${dir.path}/manifest.json');
      final String raw;
      try {
        raw = await _ops.readString(manifestFile);
      } on PathNotFoundException {
        return const _Check(_CheckStatus.invalid); // proven absent
      }
      final json = jsonDecode(raw); // other I/O errors -> unreadable below
      if (json is! Map ||
          (json['schema'] != _localSchema &&
              json['schema'] != _localSchemaMp3 &&
              json['schema'] != _localSchemaTracks)) {
        return const _Check(_CheckStatus.invalid);
      }
      final imported = json['schema'] == _localSchemaTracks;
      final isMp3 = json['schema'] == _localSchemaMp3;
      final MinistryAudioCodec codec;
      if (imported) {
        if (json['codec'] == MinistryAudioCodec.mp3.name) {
          codec = MinistryAudioCodec.mp3;
        } else if (json['codec'] == MinistryAudioCodec.pcm.name) {
          codec = MinistryAudioCodec.pcm;
        } else {
          return const _Check(_CheckStatus.invalid);
        }
      } else {
        codec = isMp3 ? MinistryAudioCodec.mp3 : MinistryAudioCodec.pcm;
      }
      final recordingId = json['recordingId'];
      final version = json['recordingVersion'];
      final stems = json['stems'];
      if (recordingId is! String ||
          !MinistryAudioContract.recordingIdPattern.hasMatch(recordingId) ||
          (expectedRecordingId != null && recordingId != expectedRecordingId) ||
          version is! String ||
          stems is! List ||
          (imported
              ? stems.length < MinistryAudioContract.minTracks ||
                  stems.length > MinistryAudioContract.maxTracks
              : stems.length != MinistryStemId.values.length)) {
        return const _Check(_CheckStatus.invalid);
      }
      final ids = imported
          ? MinistryStemId.tracks.sublist(0, stems.length)
          : MinistryStemId.values;
      final byId = <String, Map>{};
      final hashes = <(File, String)>[];
      for (final s in stems) {
        if (s is! Map || s['id'] is! String || byId.containsKey(s['id'])) {
          return const _Check(_CheckStatus.invalid);
        }
        byId[s['id'] as String] = s;
      }
      final paths = <MinistryStemId, String>{};
      final stemParts = <String>[];
      (int, int, MinistryAudioMp3Alignment)? mp3Timeline;
      int? trackRate;
      var trackFrames = 0;
      var total = 0;
      for (final id in ids) {
        final entry = byId[id.name];
        final size = entry?['sizeBytes'];
        final sha = entry?['sha256'];
        if (size is! int ||
            size <= 0 ||
            sha is! String ||
            !MinistryAudioContract.sha256Pattern.hasMatch(sha)) {
          return const _Check(_CheckStatus.invalid);
        }
        MinistryAudioMp3Alignment? alignment;
        if (isMp3) {
          alignment = _localMp3Alignment(entry, size);
          if (alignment == null) return const _Check(_CheckStatus.invalid);
          if (mp3Timeline == null) {
            mp3Timeline = (
              entry!['sampleRate'] as int,
              entry['frames'] as int,
              alignment,
            );
          } else if (mp3Timeline.$1 != entry!['sampleRate'] ||
              mp3Timeline.$2 != entry['frames'] ||
              mp3Timeline.$3 != alignment) {
            return const _Check(_CheckStatus.invalid); // inconsistent timeline
          }
        }
        final file = File('${dir.path}/${_stemFileName(id, codec)}');
        final int actual;
        try {
          actual = await _ops.length(file);
        } on PathNotFoundException {
          return const _Check(_CheckStatus.invalid); // proven absent
        }
        if (actual != size) return const _Check(_CheckStatus.invalid);
        if (deep) hashes.add((file, sha));
        paths[id] = file.path;
        total += size;
        if (imported) {
          final rate = entry?['sampleRate'];
          final frames = entry?['frames'];
          if (rate is! int ||
              frames is! int ||
              frames <= 0 ||
              entry?['name'] is! String ||
              (trackRate != null && trackRate != rate)) {
            return const _Check(_CheckStatus.invalid);
          }
          trackRate = rate;
          if (frames > trackFrames) trackFrames = frames;
          stemParts.add(_trackPart(id.name, rate, frames, size, sha,
              entry?['channels'], entry?['dataOffset'], entry?['name']));
        } else {
          stemParts.add(
            '${id.name}:${entry?['sampleRate']}:${entry?['frames']}:$size:$sha'
            '${alignment == null ? '' : ':${alignment.encoderDelayFrames}:${alignment.paddingFrames}:${alignment.mpegAudioFrames}'}',
          );
        }
      }
      if (!await _hashesMatch(hashes)) {
        return const _Check(_CheckStatus.invalid);
      }
      final model = json['model'];
      return _Check(
        _CheckStatus.valid,
        MinistryAudioLocalRecording(
          recordingId: recordingId,
          recordingVersion: version,
          directoryPath: dir.path,
          stemPaths: paths,
          codec: codec,
          sampleRate: imported ? trackRate : mp3Timeline?.$1,
          frames: imported ? trackFrames : mp3Timeline?.$2,
          mp3Alignment: mp3Timeline?.$3,
        ),
        _digestOfParts(
          recordingId: recordingId,
          version: version,
          modelId: model is Map ? '${model['id']}' : '',
          modelVersion: model is Map ? '${model['version']}' : '',
          stemParts: stemParts,
          codec: codec,
          imported: imported,
        ),
        total,
      );
    } on FormatException {
      return const _Check(_CheckStatus.invalid);
    } catch (_) {
      return const _Check(_CheckStatus.unreadable);
    }
  }

  /// Identity of a manifest (id, version, model and every stem's rate, frames,
  /// size and SHA-256), the same value whether derived from the online
  /// manifest or from the local `manifest.json`.
  static String _digestOfParts({
    required String recordingId,
    required String version,
    required String modelId,
    required String modelVersion,
    required List<String> stemParts,
    MinistryAudioCodec codec = MinistryAudioCodec.pcm,
    bool imported = false,
  }) {
    // The v1 and v2 prefixes are unchanged: existing caches keep their identity.
    final prefix = imported
        ? 'louvaio-ministry-audio-manifest-multitrack-v1-${codec.name}'
        : codec == MinistryAudioCodec.mp3
            ? 'louvaio-ministry-audio-manifest-mp3-v1'
            : 'louvaio-ministry-audio-manifest-v1';
    return IncrementalSha256.computeHex(utf8.encode(
      '$prefix|$recordingId|$version|$modelId|'
      '$modelVersion|${stemParts.join(';')}',
    ));
  }

  static String _digestOfManifest(MinistryAudioManifest m) {
    final parts = <String>[];
    for (final s in m.stems) {
      // Already in canonical (or track) order.
      if (m.isImported) {
        parts.add(_trackPart(s.id.name, s.sampleRate, s.frames, s.sizeBytes,
            s.sha256, s.channels, s.dataOffset, s.name));
        continue;
      }
      final a = s.mp3Alignment;
      parts.add('${s.id.name}:${s.sampleRate}:${s.frames}:${s.sizeBytes}:${s.sha256}'
          '${a == null ? '' : ':${a.encoderDelayFrames}:${a.paddingFrames}:${a.mpegAudioFrames}'}');
    }
    return _digestOfParts(
      recordingId: m.recordingId,
      version: m.recordingVersion,
      modelId: m.model.id,
      modelVersion: m.model.version,
      stemParts: parts,
      codec: m.codec,
      imported: m.isImported,
    );
  }

  /// Re-validates the timeline stored in a LOCAL MP3 manifest with the same
  /// rules as the online contract; `null` means the entry is not trustworthy.
  static MinistryAudioMp3Alignment? _localMp3Alignment(Map? entry, int size) {
    if (entry == null) return null;
    final rate = entry['sampleRate'];
    final frames = entry['frames'];
    final a = entry['alignment'];
    if (rate is! int ||
        !MinistryAudioContract.mp3SampleRates.contains(rate) ||
        frames is! int ||
        frames <= 0 ||
        frames > rate * MinistryAudioContract.maxSeconds ||
        a is! Map) {
      return null;
    }
    final d = a['encoderDelayFrames'];
    final p = a['paddingFrames'];
    final m = a['mpegAudioFrames'];
    const max = MinistryAudioContract.mp3MaxAlignmentFrames;
    if (d is! int ||
        p is! int ||
        m is! int ||
        d < 0 ||
        d > max ||
        p < 0 ||
        p > max ||
        m <= 0 ||
        m > MinistryAudioContract.mp3MaxMpegFrames ||
        d + frames + p != m * MinistryAudioContract.mp3SamplesPerFrame) {
      return null;
    }
    final units = m + 1;
    if (size < units * MinistryAudioContract.mp3FrameBytesMin(rate) ||
        size > units * MinistryAudioContract.mp3FrameBytesMax(rate)) {
      return null;
    }
    return MinistryAudioMp3Alignment(
      encoderDelayFrames: d,
      paddingFrames: p,
      mpegAudioFrames: m,
    );
  }

  /// True when every file has its expected SHA-256. On the real file system the
  /// files are hashed in background isolates, one per core up to
  /// [_maxHashWorkers] (a deep check of ten long tracks would otherwise take
  /// seconds on one core); a replaced [MinistryAudioFileOps] keeps reading
  /// through it, one by one.
  Future<bool> _hashesMatch(List<(File, String)> files) async {
    final background = _ops.runtimeType == MinistryAudioFileOps;
    final width = background
        ? math.max(1, math.min(_maxHashWorkers, Platform.numberOfProcessors))
        : 1;
    for (var from = 0; from < files.length; from += width) {
      final batch = files.skip(from).take(width).toList();
      final actual = await Future.wait([
        for (final f in batch)
          background ? _hashInBackground(f.$1.path) : _sha256Of(f.$1),
      ]);
      for (var i = 0; i < batch.length; i++) {
        if (actual[i] != batch[i].$2) return false;
      }
    }
    return true;
  }

  static const int _maxHashWorkers = 8;

  Future<String> _sha256Of(File file) async {
    final sha = IncrementalSha256();
    await for (final chunk in _ops.openRead(file)) {
      sha.update(chunk);
    }
    return sha.digestHex();
  }

  Future<void> _deleteQuietly(Directory dir) async {
    try {
      if (await dir.exists()) await dir.delete(recursive: true);
    } catch (_) {}
  }

  Future<void> _deleteFileQuietly(File file) async {
    try {
      if (await file.exists()) await file.delete();
    } catch (_) {}
  }
}
