import '../../../core/errors/app_failure.dart';

/// Build-time switches of the ministry audio library.
abstract final class MinistryAudioFeatureFlags {
  /// Reading, caching and playing MP3: imported multitracks (schema v3) and
  /// `mp3_cbr256` v2 manifests. On by default (the flag keeps its original
  /// name): `--dart-define=LOUVAIO_EXPERIMENTAL_MP3_AUDIO=false` turns it off.
  static const bool experimentalMp3 = bool.fromEnvironment(
      'LOUVAIO_EXPERIMENTAL_MP3_AUDIO',
      defaultValue: true);

  /// EXPERIMENTAL (M22-S4.2): play MP3 while it is being decoded instead of
  /// decoding it whole first. Off by default and independent of the flag above:
  /// pass `--dart-define=LOUVAIO_EXPERIMENTAL_MP3_INCREMENTAL=true` too. The
  /// full length is then only confirmed during and at the end of playback.
  static const bool experimentalMp3Incremental =
      bool.fromEnvironment('LOUVAIO_EXPERIMENTAL_MP3_INCREMENTAL');

  /// Imported MP3 multitracks are played while they decode (no temporary PCM):
  /// `--dart-define=LOUVAIO_MP3_IMPORTED_INCREMENTAL=false` decodes them whole
  /// first. The separated v2 stems stay under the flag above.
  static const bool importedMp3Incremental = bool.fromEnvironment(
      'LOUVAIO_MP3_IMPORTED_INCREMENTAL',
      defaultValue: true);
}

/// What the native side needs to verify one stored stem byte by byte.
typedef MinistryAudioStemIntegrity = ({int sizeBytes, String sha256});

/// Codec of a recording's stems. A recording never mixes codecs.
enum MinistryAudioCodec {
  pcm,
  mp3;

  /// Name in a separated recording (v1 / v2); an imported MP3 track says
  /// [MinistryAudioContract.codecImportedMp3] instead.
  String get wireName => this == pcm ? 'pcm_s16le' : 'mp3_cbr256';
  String get extension => this == pcm ? 'wav' : 'mp3';
}

/// What the native side needs to open one track of an imported multitrack.
typedef MinistryAudioImportedTrack = ({
  MinistryStemId id,
  int frames,
  int? dataOffset,
});

/// An imported multitrack as handed to the native engine.
typedef MinistryAudioImportedSet = ({
  MinistryAudioCodec codec,
  List<MinistryAudioImportedTrack> tracks,
});

/// Read-only contract models for the ministry audio library.
///
/// Mirrors `backend/src/features/ministry_audio/ministry-audio.schema.ts` and
/// `web/src/audio/ministry-audio-contract.ts`. Parsing is strict and fails
/// closed: six separated WAV stems (v1) and imported WAV multitracks (v3) are
/// always accepted; MP3 (v2 `mp3_cbr256`, v3 `mp3`) only when the caller allows
/// it (see [MinistryAudioFeatureFlags]); anything else, including mixed codecs,
/// is rejected.
class MinistryAudioContract {
  MinistryAudioContract._();

  static const int mp3BitrateKbps = 256;
  static const int mp3SamplesPerFrame = 1152;
  static const int mp3MaxAlignmentFrames = 4 * 1152;
  static const List<int> mp3SampleRates = [44100, 48000];
  static const int mp3MaxFrames = 48000 * 600;

  /// Bytes of one CBR 256 kbps MPEG-1 Layer III frame, without / with padding.
  static int mp3FrameBytesMin(int sampleRate) => (144 * 256000) ~/ sampleRate;
  static int mp3FrameBytesMax(int sampleRate) =>
      (144 * 256000) % sampleRate == 0
          ? mp3FrameBytesMin(sampleRate)
          : mp3FrameBytesMin(sampleRate) + 1;
  static final int mp3MaxMpegFrames =
      ((mp3MaxFrames + 2 * mp3MaxAlignmentFrames) / mp3SamplesPerFrame).ceil();

  static const int maxSeconds = 600;
  static const int minSampleRate = 8000;
  static const int maxSampleRate = 48000;
  static const int wavHeaderBytes = 44;
  static const int bytesPerFrame = 4; // 2 channels x 16-bit PCM
  static const String codecPcm = 'pcm_s16le';
  static const String codecMp3 = 'mp3_cbr256';

  // Imported multitracks (schema v3).
  static const String codecImportedMp3 = 'mp3';
  static const int minTracks = 2;
  static const int maxTracks = 10;
  static const int maxTrackNameLength = 40;

  /// Largest difference allowed between track lengths, in milliseconds.
  static const int maxTrackSkewMillis = 200;
  static const int maxImportedMp3Bytes = 32 * 1024 * 1024;

  /// Whole MPEG frames may declare this much more than the real audio.
  static const int importedMp3ExtraFrames = 4 * 1152;

  /// Bytes of a WAV allowed before and after the audio data.
  static const int maxWavExtraBytes = 1024 * 1024;

  static const int maxTextLength = 160;
  static const int maxVersionLength = 120;

  static const String invalidCode = 'AUDIO_CONTRACT_INVALID';
  static const String unsupportedCodecCode = 'AUDIO_CODEC_UNSUPPORTED';
  static const String unsupportedSchemaCode = 'AUDIO_SCHEMA_UNSUPPORTED';

  static final RegExp recordingIdPattern = RegExp(r'^[a-f0-9]{64}$');
  static final RegExp sha256Pattern = RegExp(r'^[a-f0-9]{64}$');
  static final RegExp ministryIdPattern = RegExp(r'^[A-Za-z0-9_-]{1,128}$');
  static final RegExp cursorPattern = RegExp(r'^[A-Za-z0-9_-]{1,300}$');
}

Never _invalid(String what) => throw AppFailure(
      message: 'Resposta inválida da biblioteca de áudio ($what).',
      statusCode: 500,
      code: MinistryAudioContract.invalidCode,
    );

Map<String, dynamic> _asMap(Object? value, String what) {
  if (value is Map) {
    try {
      return Map<String, dynamic>.from(value);
    } catch (_) {
      _invalid(what);
    }
  }
  _invalid(what);
}

void _exactKeys(Map<String, dynamic> map, Set<String> allowed, String what) {
  for (final key in map.keys) {
    if (!allowed.contains(key)) _invalid('$what: campo desconhecido');
  }
}

int _asInt(Object? value, String what) {
  if (value is int) return value;
  _invalid(what);
}

String _asString(
  Object? value,
  String what, {
  int maxLength = MinistryAudioContract.maxTextLength,
  bool allowEmpty = false,
}) {
  if (value is! String) _invalid(what);
  if ((!allowEmpty && value.isEmpty) || value.length > maxLength) {
    _invalid(what);
  }
  return value;
}

/// Identity of one track: a canonical stem of a separated recording, or a
/// position (`t1`..`t10`) of an imported multitrack. Only the constants below
/// exist, so identity is equality.
final class MinistryStemId {
  const MinistryStemId._(this.name, this.index);

  final String name;

  /// Position in the recording's track list.
  final int index;

  static const vocals = MinistryStemId._('vocals', 0);
  static const drums = MinistryStemId._('drums', 1);
  static const bass = MinistryStemId._('bass', 2);
  static const guitar = MinistryStemId._('guitar', 3);
  static const piano = MinistryStemId._('piano', 4);
  static const other = MinistryStemId._('other', 5);

  static const t1 = MinistryStemId._('t1', 0);
  static const t2 = MinistryStemId._('t2', 1);
  static const t3 = MinistryStemId._('t3', 2);
  static const t4 = MinistryStemId._('t4', 3);
  static const t5 = MinistryStemId._('t5', 4);
  static const t6 = MinistryStemId._('t6', 5);
  static const t7 = MinistryStemId._('t7', 6);
  static const t8 = MinistryStemId._('t8', 7);
  static const t9 = MinistryStemId._('t9', 8);
  static const t10 = MinistryStemId._('t10', 9);

  /// The six canonical stems of a separated recording, in canonical order.
  static const List<MinistryStemId> values = [
    vocals, drums, bass, guitar, piano, other, //
  ];

  /// The positions of an imported multitrack, in order.
  static const List<MinistryStemId> tracks = [
    t1, t2, t3, t4, t5, t6, t7, t8, t9, t10, //
  ];

  static const List<MinistryStemId> all = [...values, ...tracks];

  String get wireName => name;

  static MinistryStemId parse(
    Object? value,
    String what, [
    List<MinistryStemId> from = values,
  ]) {
    if (value is String) {
      for (final id in from) {
        if (id.name == value) return id;
      }
    }
    _invalid(what);
  }

  @override
  String toString() => 'MinistryStemId.$name';
}

/// Gapless alignment of an MP3 stem, as declared by the manifest:
/// `encoderDelayFrames + frames + paddingFrames == mpegAudioFrames * 1152`.
class MinistryAudioMp3Alignment {
  final int encoderDelayFrames;
  final int paddingFrames;

  /// MPEG audio frames, excluding the Info frame.
  final int mpegAudioFrames;

  const MinistryAudioMp3Alignment({
    required this.encoderDelayFrames,
    required this.paddingFrames,
    required this.mpegAudioFrames,
  });

  @override
  bool operator ==(Object other) =>
      other is MinistryAudioMp3Alignment &&
      other.encoderDelayFrames == encoderDelayFrames &&
      other.paddingFrames == paddingFrames &&
      other.mpegAudioFrames == mpegAudioFrames;

  @override
  int get hashCode =>
      Object.hash(encoderDelayFrames, paddingFrames, mpegAudioFrames);

  static const _keys = {
    'encoderDelayFrames',
    'paddingFrames',
    'mpegAudioFrames',
    'infoFrame',
  };

  factory MinistryAudioMp3Alignment.fromJson(Object? json) {
    final map = _asMap(json, 'alinhamento');
    _exactKeys(map, _keys, 'alinhamento');
    if (map['infoFrame'] != true) _invalid('frame Info ausente');
    final delay = _asInt(map['encoderDelayFrames'], 'atraso do codificador');
    final padding = _asInt(map['paddingFrames'], 'corte final');
    final mpeg = _asInt(map['mpegAudioFrames'], 'frames MPEG');
    if (delay < 0 ||
        delay > MinistryAudioContract.mp3MaxAlignmentFrames ||
        padding < 0 ||
        padding > MinistryAudioContract.mp3MaxAlignmentFrames ||
        mpeg <= 0 ||
        mpeg > MinistryAudioContract.mp3MaxMpegFrames) {
      _invalid('alinhamento');
    }
    return MinistryAudioMp3Alignment(
      encoderDelayFrames: delay,
      paddingFrames: padding,
      mpegAudioFrames: mpeg,
    );
  }
}

/// Stem metadata: a WAV v1 stem (`pcm_s16le`, stereo), an MP3 v2 stem
/// (`mp3_cbr256`, stereo, CBR 256 kbps) or a named track of an imported
/// multitrack (v3), stored as the admin sent it.
class MinistryAudioStem {
  final MinistryStemId id;
  final MinistryAudioCodec codec;
  final int sampleRate;
  final double durationSeconds;

  /// Canonical frames of the (trimmed) timeline, for both codecs.
  final int frames;
  final int sizeBytes;
  final String sha256;

  /// Only for a v2 [MinistryAudioCodec.mp3] stem.
  final MinistryAudioMp3Alignment? mp3Alignment;

  /// Name given by the admin; only for an imported track.
  final String? name;

  /// 2, except for a mono imported MP3 track.
  final int channels;

  /// First audio byte; only for an imported WAV track.
  final int? dataOffset;

  const MinistryAudioStem({
    required this.id,
    required this.sampleRate,
    required this.durationSeconds,
    required this.frames,
    required this.sizeBytes,
    required this.sha256,
    this.codec = MinistryAudioCodec.pcm,
    this.mp3Alignment,
    this.name,
    this.channels = 2,
    this.dataOffset,
  });

  static const _importedMp3Keys = {
    'id',
    'name',
    'codec',
    'sampleRate',
    'channels',
    'durationSeconds',
    'frames',
    'sizeBytes',
    'sha256',
  };
  static const _importedWavKeys = {..._importedMp3Keys, 'dataOffset'};
  static final RegExp _controlChars = RegExp(r'[\x00-\x1F\x7F-\x9F]');

  /// One track of a v3 manifest.
  factory MinistryAudioStem.imported(Object? json, {bool allowMp3 = false}) {
    final map = _asMap(json, 'faixa');
    final rawCodec = map['codec'];
    final MinistryAudioCodec codec;
    if (rawCodec == MinistryAudioContract.codecPcm) {
      codec = MinistryAudioCodec.pcm;
    } else if (rawCodec == MinistryAudioContract.codecImportedMp3) {
      if (!allowMp3) {
        throw const AppFailure(
          message: 'Este formato de áudio (MP3) ainda não é suportado no app.',
          statusCode: 422,
          code: MinistryAudioContract.unsupportedCodecCode,
        );
      }
      codec = MinistryAudioCodec.mp3;
    } else {
      _invalid('codec da faixa');
    }
    final mp3 = codec == MinistryAudioCodec.mp3;
    _exactKeys(map, mp3 ? _importedMp3Keys : _importedWavKeys, 'faixa');
    final id = MinistryStemId.parse(
        map['id'], 'id da faixa', MinistryStemId.tracks);
    final name = _asString(map['name'], 'nome da faixa',
        maxLength: MinistryAudioContract.maxTrackNameLength);
    if (name.trim() != name || _controlChars.hasMatch(name)) {
      _invalid('nome da faixa');
    }
    final sampleRate = _asInt(map['sampleRate'], 'taxa de amostragem');
    if (mp3
        ? !MinistryAudioContract.mp3SampleRates.contains(sampleRate)
        : sampleRate < MinistryAudioContract.minSampleRate ||
            sampleRate > MinistryAudioContract.maxSampleRate) {
      _invalid('taxa de amostragem');
    }
    final channels = _asInt(map['channels'], 'canais');
    if (channels != 2 && !(mp3 && channels == 1)) _invalid('canais');
    final frames = _asInt(map['frames'], 'frames');
    final maxFrames = sampleRate * MinistryAudioContract.maxSeconds +
        (mp3 ? MinistryAudioContract.importedMp3ExtraFrames : 0);
    if (frames <= 0 ||
        frames > maxFrames ||
        (mp3 && frames % MinistryAudioContract.mp3SamplesPerFrame != 0)) {
      _invalid('frames');
    }
    final rawDuration = map['durationSeconds'];
    if (rawDuration is! num ||
        !rawDuration.isFinite ||
        (rawDuration - frames / sampleRate).abs() > 1e-8) {
      _invalid('duração');
    }
    final sizeBytes = _asInt(map['sizeBytes'], 'tamanho');
    int? dataOffset;
    if (mp3) {
      if (sizeBytes <= 0 ||
          sizeBytes > MinistryAudioContract.maxImportedMp3Bytes) {
        _invalid('tamanho');
      }
    } else {
      dataOffset = _asInt(map['dataOffset'], 'início do áudio');
      if (dataOffset < MinistryAudioContract.wavHeaderBytes ||
          dataOffset > MinistryAudioContract.maxWavExtraBytes ||
          dataOffset.isOdd) {
        _invalid('início do áudio');
      }
      final trailing = sizeBytes -
          dataOffset -
          frames * MinistryAudioContract.bytesPerFrame;
      if (trailing < 0 || trailing > MinistryAudioContract.maxWavExtraBytes) {
        _invalid('tamanho incompatível com os frames');
      }
    }
    final sha = map['sha256'];
    if (sha is! String || !MinistryAudioContract.sha256Pattern.hasMatch(sha)) {
      _invalid('sha256');
    }
    return MinistryAudioStem(
      id: id,
      codec: codec,
      name: name,
      channels: channels,
      sampleRate: sampleRate,
      durationSeconds: rawDuration.toDouble(),
      frames: frames,
      sizeBytes: sizeBytes,
      sha256: sha,
      dataOffset: dataOffset,
    );
  }

  static const _keys = {
    'id',
    'codec',
    'sampleRate',
    'channels',
    'durationSeconds',
    'frames',
    'sizeBytes',
    'sha256',
  };
  static const _mp3Keys = {..._keys, 'bitrateKbps', 'alignment'};

  static MinistryAudioStem _parseMp3(Map<String, dynamic> map) {
    _exactKeys(map, _mp3Keys, 'faixa');
    final id = MinistryStemId.parse(map['id'], 'id da faixa');
    final sampleRate = _asInt(map['sampleRate'], 'taxa de amostragem');
    if (!MinistryAudioContract.mp3SampleRates.contains(sampleRate)) {
      _invalid('taxa de amostragem');
    }
    if (map['channels'] != 2) _invalid('canais');
    if (map['bitrateKbps'] != MinistryAudioContract.mp3BitrateKbps) {
      _invalid('taxa de bits');
    }
    final rawDuration = map['durationSeconds'];
    if (rawDuration is! num || !rawDuration.isFinite) _invalid('duração');
    final duration = rawDuration.toDouble();
    if (duration <= 0 || duration > MinistryAudioContract.maxSeconds) {
      _invalid('duração');
    }
    final frames = _asInt(map['frames'], 'frames');
    if (frames <= 0 ||
        frames > sampleRate * MinistryAudioContract.maxSeconds ||
        (duration - frames / sampleRate).abs() > 1e-8) {
      _invalid('frames');
    }
    final alignment = MinistryAudioMp3Alignment.fromJson(map['alignment']);
    if (alignment.encoderDelayFrames + frames + alignment.paddingFrames !=
        alignment.mpegAudioFrames * MinistryAudioContract.mp3SamplesPerFrame) {
      _invalid('atraso, frames e corte não fecham com os frames MPEG');
    }
    final sizeBytes = _asInt(map['sizeBytes'], 'tamanho');
    final infoPlusAudio = alignment.mpegAudioFrames + 1;
    if (sizeBytes <
            infoPlusAudio * MinistryAudioContract.mp3FrameBytesMin(sampleRate) ||
        sizeBytes >
            infoPlusAudio * MinistryAudioContract.mp3FrameBytesMax(sampleRate)) {
      _invalid('tamanho incompatível com MP3 CBR 256');
    }
    final sha = map['sha256'];
    if (sha is! String || !MinistryAudioContract.sha256Pattern.hasMatch(sha)) {
      _invalid('sha256');
    }
    return MinistryAudioStem(
      id: id,
      codec: MinistryAudioCodec.mp3,
      sampleRate: sampleRate,
      durationSeconds: duration,
      frames: frames,
      sizeBytes: sizeBytes,
      sha256: sha,
      mp3Alignment: alignment,
    );
  }

  factory MinistryAudioStem.fromJson(Object? json, {bool allowMp3 = false}) {
    final map = _asMap(json, 'faixa');
    final codec = map['codec'];
    if (codec == MinistryAudioContract.codecMp3) {
      if (!allowMp3) {
        throw const AppFailure(
          message: 'Este formato de áudio (MP3) ainda não é suportado no app.',
          statusCode: 422,
          code: MinistryAudioContract.unsupportedCodecCode,
        );
      }
      return _parseMp3(map);
    }
    if (codec != MinistryAudioContract.codecPcm) _invalid('codec da faixa');
    _exactKeys(map, _keys, 'faixa');

    final id = MinistryStemId.parse(map['id'], 'id da faixa');
    final sampleRate = _asInt(map['sampleRate'], 'taxa de amostragem');
    if (sampleRate < MinistryAudioContract.minSampleRate ||
        sampleRate > MinistryAudioContract.maxSampleRate) {
      _invalid('taxa de amostragem');
    }
    if (map['channels'] != 2) _invalid('canais');

    final rawDuration = map['durationSeconds'];
    if (rawDuration is! num || !rawDuration.isFinite) _invalid('duração');
    final duration = rawDuration.toDouble();
    if (duration <= 0 || duration > MinistryAudioContract.maxSeconds) {
      _invalid('duração');
    }

    final frames = _asInt(map['frames'], 'frames');
    if (frames <= 0 ||
        frames > MinistryAudioContract.maxSampleRate * MinistryAudioContract.maxSeconds ||
        frames > sampleRate * MinistryAudioContract.maxSeconds) {
      _invalid('frames');
    }
    final sizeBytes = _asInt(map['sizeBytes'], 'tamanho');
    if (sizeBytes !=
        MinistryAudioContract.wavHeaderBytes +
            frames * MinistryAudioContract.bytesPerFrame) {
      _invalid('tamanho incompatível com os frames');
    }
    if ((duration - frames / sampleRate).abs() > 1e-8) {
      _invalid('duração incompatível com os frames');
    }
    final sha = map['sha256'];
    if (sha is! String || !MinistryAudioContract.sha256Pattern.hasMatch(sha)) {
      _invalid('sha256');
    }

    return MinistryAudioStem(
      id: id,
      sampleRate: sampleRate,
      durationSeconds: duration,
      frames: frames,
      sizeBytes: sizeBytes,
      sha256: sha,
    );
  }
}

/// Identifier of the separation model that produced the stems.
class MinistryAudioModel {
  final String id;
  final String version;

  const MinistryAudioModel({required this.id, required this.version});

  factory MinistryAudioModel.fromJson(Object? json) {
    final map = _asMap(json, 'modelo');
    _exactKeys(map, const {'id', 'version'}, 'modelo');
    return MinistryAudioModel(
      id: _asString(map['id'], 'id do modelo',
          maxLength: MinistryAudioContract.maxVersionLength),
      version: _asString(map['version'], 'versão do modelo',
          maxLength: MinistryAudioContract.maxVersionLength),
    );
  }
}

/// Manifest. WAV v1 and MP3 v2: exactly six unique stems sharing codec, sample
/// rate, frames and (for MP3) alignment. Imported v3: 2 to 10 named tracks
/// `t1`..`tN` sharing codec and sample rate, with lengths at most
/// [MinistryAudioContract.maxTrackSkewMillis] apart.
class MinistryAudioManifest {
  final int schemaVersion;
  final String recordingId;
  final String recordingVersion;
  final MinistryAudioModel model;

  /// Stems in canonical order (vocals, drums, bass, guitar, piano, other), or
  /// the imported tracks in order.
  final List<MinistryAudioStem> stems;

  MinistryAudioManifest._({
    required this.schemaVersion,
    required this.recordingId,
    required this.recordingVersion,
    required this.model,
    required List<MinistryAudioStem> stems,
  }) : stems = List.unmodifiable(stems);

  bool get isImported => schemaVersion == 3;
  MinistryAudioCodec get codec => stems.first.codec;
  int get sampleRate => stems.first.sampleRate;

  /// Length of the recording: of the longest track when they differ.
  int get frames => stems.fold(0, (m, s) => s.frames > m ? s.frames : m);
  double get durationSeconds => isImported
      ? frames / sampleRate
      : stems.first.durationSeconds;

  static const _keys = {
    'schemaVersion',
    'recordingId',
    'recordingVersion',
    'model',
    'stems',
  };

  factory MinistryAudioManifest.fromJson(Object? json, {bool allowMp3 = false}) {
    final map = _asMap(json, 'manifesto');
    final schema = map['schemaVersion'];
    if (schema != 1 && schema != 3 && !(schema == 2 && allowMp3)) {
      throw AppFailure(
        message: schema == 2
            ? 'Este formato de áudio (schema v2) ainda não é suportado no app.'
            : 'Versão de manifesto de áudio desconhecida.',
        statusCode: 422,
        code: MinistryAudioContract.unsupportedSchemaCode,
      );
    }
    _exactKeys(map, _keys, 'manifesto');

    final recordingId = map['recordingId'];
    if (recordingId is! String ||
        !MinistryAudioContract.recordingIdPattern.hasMatch(recordingId)) {
      _invalid('id da gravação');
    }
    final version = _asString(map['recordingVersion'], 'versão da gravação',
        maxLength: MinistryAudioContract.maxVersionLength);
    final model = MinistryAudioModel.fromJson(map['model']);

    final rawStems = map['stems'];
    if (schema == 3) {
      return MinistryAudioManifest._(
        schemaVersion: 3,
        recordingId: recordingId,
        recordingVersion: version,
        model: model,
        stems: _importedTracks(rawStems, allowMp3),
      );
    }
    if (rawStems is! List || rawStems.length != MinistryStemId.values.length) {
      _invalid('seis faixas são obrigatórias');
    }
    final byId = <MinistryStemId, MinistryAudioStem>{};
    for (final raw in rawStems) {
      final stem = MinistryAudioStem.fromJson(raw, allowMp3: allowMp3 && schema == 2);
      if (byId.containsKey(stem.id)) _invalid('faixa duplicada');
      byId[stem.id] = stem;
    }
    final ordered = [for (final id in MinistryStemId.values) byId[id]!];
    final first = ordered.first;
    for (final stem in ordered) {
      if (stem.codec != first.codec) _invalid('codecs misturados');
      if (stem.sampleRate != first.sampleRate || stem.frames != first.frames) {
        _invalid('faixas com taxa ou frames diferentes');
      }
      if (stem.mp3Alignment != first.mp3Alignment) {
        _invalid('faixas MP3 com alinhamento diferente');
      }
    }
    if (schema == 2 && first.codec != MinistryAudioCodec.mp3) {
      throw const AppFailure(
        message: 'Este formato de áudio (schema v2) ainda não é suportado no app.',
        statusCode: 422,
        code: MinistryAudioContract.unsupportedSchemaCode,
      );
    }
    return MinistryAudioManifest._(
      schemaVersion: schema as int,
      recordingId: recordingId,
      recordingVersion: version,
      model: model,
      stems: ordered,
    );
  }

  static List<MinistryAudioStem> _importedTracks(Object? raw, bool allowMp3) {
    if (raw is! List ||
        raw.length < MinistryAudioContract.minTracks ||
        raw.length > MinistryAudioContract.maxTracks) {
      _invalid('a multitrack exige de 2 a 10 faixas');
    }
    final tracks = [
      for (final item in raw)
        MinistryAudioStem.imported(item, allowMp3: allowMp3),
    ];
    final first = tracks.first;
    final names = <String>{};
    var shortest = first.frames;
    var longest = first.frames;
    for (var i = 0; i < tracks.length; i++) {
      final t = tracks[i];
      if (t.id != MinistryStemId.tracks[i]) _invalid('ordem das faixas');
      if (!names.add(t.name!.toLowerCase())) _invalid('nome de faixa repetido');
      if (t.codec != first.codec) _invalid('codecs misturados');
      if (t.sampleRate != first.sampleRate) {
        _invalid('faixas com taxa diferente');
      }
      if (t.frames < shortest) shortest = t.frames;
      if (t.frames > longest) longest = t.frames;
    }
    if (longest - shortest >
        first.sampleRate * MinistryAudioContract.maxTrackSkewMillis ~/ 1000) {
      _invalid('faixas com durações diferentes');
    }
    return tracks;
  }
}

enum MinistryAudioStatus { published, archived }

/// Listing entry of a recording (metadata only).
class MinistryAudioRecording {
  final String id;
  final String title;
  final String artist;
  final String version;
  final MinistryAudioStatus status;
  final int updatedAt;

  const MinistryAudioRecording({
    required this.id,
    required this.title,
    required this.artist,
    required this.version,
    required this.status,
    required this.updatedAt,
  });

  factory MinistryAudioRecording.fromJson(Object? json) {
    final map = _asMap(json, 'gravação');
    _exactKeys(map,
        const {'id', 'title', 'artist', 'version', 'status', 'updatedAt'},
        'gravação');
    final id = map['id'];
    if (id is! String || !MinistryAudioContract.recordingIdPattern.hasMatch(id)) {
      _invalid('id da gravação');
    }
    final MinistryAudioStatus status;
    switch (map['status']) {
      case 'published':
        status = MinistryAudioStatus.published;
      case 'archived':
        status = MinistryAudioStatus.archived;
      default:
        _invalid('status da gravação');
    }
    final updatedAt = _asInt(map['updatedAt'], 'data de atualização');
    if (updatedAt < 0) _invalid('data de atualização');
    return MinistryAudioRecording(
      id: id,
      title: _asString(map['title'], 'título'),
      artist: _asString(map['artist'], 'artista', allowEmpty: true),
      version: _asString(map['version'], 'versão',
          maxLength: MinistryAudioContract.maxVersionLength),
      status: status,
      updatedAt: updatedAt,
    );
  }
}

/// One page of the recordings listing.
class MinistryAudioPage {
  final List<MinistryAudioRecording> items;
  final String? nextCursor;

  MinistryAudioPage._({
    required List<MinistryAudioRecording> items,
    required this.nextCursor,
  }) : items = List.unmodifiable(items);

  bool get hasMore => nextCursor != null;

  factory MinistryAudioPage.fromJson(Object? json) {
    final map = _asMap(json, 'página');
    _exactKeys(map, const {'items', 'nextCursor'}, 'página');
    final rawItems = map['items'];
    if (rawItems is! List) _invalid('itens');
    final cursor = map['nextCursor'];
    if (cursor != null &&
        (cursor is! String ||
            !MinistryAudioContract.cursorPattern.hasMatch(cursor))) {
      _invalid('cursor');
    }
    return MinistryAudioPage._(
      items: [for (final raw in rawItems) MinistryAudioRecording.fromJson(raw)],
      nextCursor: cursor as String?,
    );
  }
}

enum MinistryAudioTransfer { direct, legacy }

/// Temporary transfer target for one stem (signed URL + headers).
///
/// Memory-only: it has no serialization and must never be persisted or
/// logged. [toString] redacts everything.
class MinistryAudioTransferTarget {
  final MinistryStemId id;
  final MinistryAudioTransfer transfer;

  /// Absolute URL (`direct`) or API-relative path (`legacy`, relative to the
  /// ministry `audio-library` base). Contains a credential: do not log.
  final String url;
  final Map<String, String> headers;

  MinistryAudioTransferTarget._({
    required this.id,
    required this.transfer,
    required this.url,
    required Map<String, String> headers,
  }) : headers = Map.unmodifiable(headers);

  @override
  String toString() => 'MinistryAudioTransferTarget(${id.name}, ${transfer.name}, <redacted>)';
}

/// Response of `GET /:recordingId/playback`. No bytes are downloaded here.
class MinistryAudioPlayback {
  final MinistryAudioManifest manifest;
  final MinistryAudioTransfer transfer;

  /// Epoch milliseconds after which the temporary targets stop working.
  final int expiresAt;

  /// Targets in the order of the manifest's stems.
  final List<MinistryAudioTransferTarget> tracks;

  MinistryAudioPlayback._({
    required this.manifest,
    required this.transfer,
    required this.expiresAt,
    required List<MinistryAudioTransferTarget> tracks,
  }) : tracks = List.unmodifiable(tracks);

  bool isExpired(int nowMillis) => expiresAt <= nowMillis;

  @override
  String toString() =>
      'MinistryAudioPlayback(${manifest.recordingId}, ${transfer.name}, <redacted>)';

  static const _keys = {'manifest', 'tracks', 'expiresAt', 'transfer'};

  factory MinistryAudioPlayback.fromJson(Object? json, {bool allowMp3 = false}) {
    final map = _asMap(json, 'reprodução');
    _exactKeys(map, _keys, 'reprodução');
    final manifest =
        MinistryAudioManifest.fromJson(map['manifest'], allowMp3: allowMp3);

    final rawTransfer = map['transfer'];
    final MinistryAudioTransfer transfer;
    if (rawTransfer == null) {
      transfer = MinistryAudioTransfer.legacy;
    } else if (rawTransfer == 'direct') {
      transfer = MinistryAudioTransfer.direct;
    } else {
      _invalid('modo de transferência');
    }
    if (manifest.codec == MinistryAudioCodec.mp3 &&
        transfer != MinistryAudioTransfer.direct) {
      _invalid('MP3 exige transferência direta');
    }
    if (manifest.isImported && transfer != MinistryAudioTransfer.direct) {
      _invalid('multitrack importada exige transferência direta');
    }
    final expiresAt = _asInt(map['expiresAt'], 'expiração');
    if (expiresAt <= 0) _invalid('expiração');

    final rawTracks = map['tracks'];
    final ids = [for (final s in manifest.stems) s.id];
    if (rawTracks is! List || rawTracks.length != ids.length) {
      _invalid('uma URL por faixa é obrigatória');
    }
    final byId = <MinistryStemId, MinistryAudioTransferTarget>{};
    for (final raw in rawTracks) {
      final target = _parseTrack(raw, transfer, manifest.recordingId, ids);
      if (byId.containsKey(target.id)) _invalid('URL de faixa duplicada');
      byId[target.id] = target;
    }
    return MinistryAudioPlayback._(
      manifest: manifest,
      transfer: transfer,
      expiresAt: expiresAt,
      tracks: [for (final id in ids) byId[id]!],
    );
  }

  static MinistryAudioTransferTarget _parseTrack(
    Object? raw,
    MinistryAudioTransfer transfer,
    String recordingId,
    List<MinistryStemId> ids,
  ) {
    final map = _asMap(raw, 'URL de faixa');
    _exactKeys(map, const {'id', 'url', 'headers'}, 'URL de faixa');
    final id = MinistryStemId.parse(map['id'], 'id da URL de faixa', ids);
    final url = map['url'];
    if (url is! String || url.isEmpty || url.length > 4096) _invalid('URL');

    if (transfer == MinistryAudioTransfer.direct) {
      final uri = Uri.tryParse(url);
      final ok = uri != null &&
          uri.hasAuthority &&
          uri.host.isNotEmpty &&
          uri.userInfo.isEmpty &&
          (uri.scheme == 'https' || uri.scheme == 'http');
      if (!ok) _invalid('URL de transferência direta');
    } else {
      final prefix = '/$recordingId/stems/${id.name}?ticket=';
      if (!url.startsWith(prefix) ||
          url.length == prefix.length ||
          url.contains('..')) {
        _invalid('URL de transferência legada');
      }
    }

    final rawHeaders = map['headers'];
    final headers = <String, String>{};
    if (rawHeaders != null) {
      if (rawHeaders is! Map) _invalid('cabeçalhos');
      for (final entry in rawHeaders.entries) {
        final key = entry.key;
        final value = entry.value;
        if (key is! String || value is! String) _invalid('cabeçalhos');
        headers[key] = value;
      }
    }
    return MinistryAudioTransferTarget._(
      id: id,
      transfer: transfer,
      url: url,
      headers: headers,
    );
  }
}

/// A song with at least one multitrack. [versionId] is null when one of them
/// covers the whole song.
typedef MultitrackSong = ({
  String songId,
  String? versionId,
  String title,
  String artist,
  int count,
});

class MultitrackSongList {
  final List<MultitrackSong> items;
  final bool truncated;

  const MultitrackSongList({required this.items, this.truncated = false});

  factory MultitrackSongList.fromJson(Object? data) {
    const invalid = AppFailure(
      message: 'Resposta inválida da biblioteca de áudio.',
      statusCode: 500,
      code: MinistryAudioContract.invalidCode,
    );
    if (data is! Map || data['items'] is! List || data['truncated'] is! bool) {
      throw invalid;
    }
    return MultitrackSongList(
      truncated: data['truncated'] as bool,
      items: [
        for (final item in data['items'] as List)
          if (item case {
                'songId': final String songId,
                'title': final String title,
                'artist': final String artist,
                'count': final int count,
              } when songId.isNotEmpty && item['versionId'] is String?)
            (
              songId: songId,
              versionId: item['versionId'] as String?,
              title: title,
              artist: artist,
              count: count,
            )
          else
            throw invalid,
      ],
    );
  }
}
