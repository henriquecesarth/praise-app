import 'package:shared_preferences/shared_preferences.dart';

/// Auto-scroll speed as a multiplier, same rule as the web reader
/// (`autoScrollSpeed.ts`): 1x is 30 logical px/s on a 17px lyric.
const double readerSpeedMin = 0.25;
const double readerSpeedMax = 3;
const double readerSpeedStep = 0.05;
const double readerSpeedDefault = 1;
const List<double> readerSpeedPresets = [0.5, 0.75, 1, 1.25, 1.5, 2];

const double _basePxPerSec = 30;
const double _referenceLyricPx = 17;

/// Hundredths keep every step exact (0.05 * 3 is not 0.15 in floating point).
double clampReaderSpeed(double value) {
  if (!value.isFinite) return readerSpeedDefault;
  final hundredths = (value * 100 / 5).round() * 5;
  final clamped = hundredths / 100;
  return clamped < readerSpeedMin
      ? readerSpeedMin
      : clamped > readerSpeedMax
          ? readerSpeedMax
          : clamped;
}

double stepReaderSpeed(double value, int direction) =>
    clampReaderSpeed(clampReaderSpeed(value) + direction * readerSpeedStep);

/// "1x", "0,75x", "1,5x": a comma and no useless zeros.
String formatReaderSpeed(double value) {
  var text = clampReaderSpeed(value).toStringAsFixed(2);
  if (text.contains('.')) {
    text = text.replaceFirst(RegExp(r'0+$'), '').replaceFirst(RegExp(r'\.$'), '');
  }
  return '${text.replaceAll('.', ',')}x';
}

/// Logical pixels per second at [speed] for a lyric of [lyricPx]. The speed
/// scales with the lyric, so a bigger font never reads slower.
double readerSpeedToPxPerSec(double speed, double lyricPx) =>
    _basePxPerSec * clampReaderSpeed(speed) * (lyricPx / _referenceLyricPx);

/// Advance for [elapsed] time: scroll is driven by time, not by frames, so it
/// is the same at 60, 90 and 120 Hz.
double readerScrollDelta(double pxPerSec, Duration elapsed) =>
    pxPerSec * elapsed.inMicroseconds / Duration.microsecondsPerSecond;

/// Speed remembered per cifra and per account on this device; a cifra without
/// its own value starts at the last speed used.
class ReaderSpeedStore {
  final SharedPreferences _prefs;
  final String userId;

  const ReaderSpeedStore(this._prefs, {required this.userId});

  static Future<ReaderSpeedStore> open({required String userId}) async =>
      ReaderSpeedStore(await SharedPreferences.getInstance(), userId: userId);

  String _scoped(String key) => userId.isEmpty ? key : '${key}_user_$userId';
  static const _lastKey = 'louvaio_chord_scroll_speed_last';
  static String _sheetKey(String id) => 'louvaio_chord_scroll_speed_chord_$id';

  double? _read(String key) {
    final value = _prefs.get(_scoped(key));
    final number = value is num
        ? value.toDouble()
        : value is String
            ? double.tryParse(value)
            : null;
    return number == null || !number.isFinite ? null : clampReaderSpeed(number);
  }

  double load(String? sheetId) =>
      (sheetId == null || sheetId.isEmpty ? null : _read(_sheetKey(sheetId))) ??
      _read(_lastKey) ??
      readerSpeedDefault;

  Future<void> save(String? sheetId, double speed) async {
    final value = clampReaderSpeed(speed);
    if (sheetId != null && sheetId.isNotEmpty) {
      await _prefs.setString(_scoped(_sheetKey(sheetId)), value.toString());
    }
    await _prefs.setString(_scoped(_lastKey), value.toString());
  }
}
