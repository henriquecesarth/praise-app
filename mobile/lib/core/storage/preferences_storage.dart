import 'package:shared_preferences/shared_preferences.dart';

/// Storage abstraction for non-authoritative local preferences.
///
/// Authentication tokens, credentials, and authorization roles must NEVER
/// be stored here.
abstract class PreferencesStorage {
  Future<void> setSelectedMinistryId(String? ministryId);
  String? getSelectedMinistryId();

  Future<void> setThemeMode(String? themeMode);
  String? getThemeMode();

  Future<void> clear();
}

/// Capability interface for local storage supporting user-scoped chord font preference caching.
abstract class UserChordFontPreferencesStorage {
  Future<void> setUserChordFontFamily(String userId, String? fontFamily);
  String? getUserChordFontFamily(String userId);
}

/// Capability interface for local storage supporting user-scoped chord line spacing preference caching.
abstract class UserChordLineSpacingPreferencesStorage {
  Future<void> setUserChordLineSpacingPx(String userId, int? spacingPx);
  int? getUserChordLineSpacingPx(String userId);
}

/// Capability interface for local storage supporting user-scoped PDF custom marker preferences.
abstract class UserPdfMarkerPreferencesStorage {
  Future<void> setUserPdfMarkerText(String userId, String? markerText);
  String? getUserPdfMarkerText(String userId);
  Future<void> setUserPdfMarkerEnabled(String userId, bool enabled);
  bool getUserPdfMarkerEnabled(String userId);
}

/// Capability interface for local storage supporting user-scoped vocal range preference caching.
abstract class UserVocalRangePreferencesStorage {
  Future<void> setUserVocalRange(String userId, int? minMidi, int? maxMidi);
  (int, int)? getUserVocalRange(String userId);
}

/// Capability interface for the multitrack last chosen on this device, per user
/// and song scope. It only highlights an option.
abstract class UserMultitrackChoiceStorage {
  Future<void> setUserMultitrackChoice(
      String userId, String scope, String recordingId);
  String? getUserMultitrackChoice(String userId, String scope);
}

/// Capability interface for local storage supporting internal vocal player volume.
abstract class VocalPlayerVolumePreferencesStorage {
  Future<void> setVocalPlayerVolume(double volume, {String? userId});
  double? getVocalPlayerVolume({String? userId});
}

/// Optional capability for keeping ministry context preferences per account.
abstract class UserMinistrySelectionStorage {
  Future<void> setSelectedMinistryIdForUser(String userId, String? ministryId);
  String? getSelectedMinistryIdForUser(String userId);
}

/// Capability interface for the chord spelling (sharps or flats) chosen on this
/// device. Non-authoritative and local: it only changes how chords are written.
abstract class ChordSpellingPreferenceStorage {
  Future<void> setChordSpelling(String? value);
  String? getChordSpelling();
}

/// Capability interface for showing or hiding the {{...}} annotations of a chord sheet
/// while reading, chosen on this device. Non-authoritative and local.
abstract class AnnotationVisibilityPreferenceStorage {
  Future<void> setShowAnnotations(bool show);
  bool getShowAnnotations();
}

/// Capability interface for remembering, per user, when this device invited
/// them to turn notifications on.
abstract class UserNotificationInviteStorage {
  Future<void> setNotificationInvite(String userId, String record);
  String? getNotificationInvite(String userId);
}

/// Safe extension providing default non-throwing access to chord font preferences
/// on any [PreferencesStorage] instance.
extension UserChordFontPreferencesStorageExtension on PreferencesStorage {
  Future<void> setNotificationInvite(String userId, String record) async {
    final self = this;
    if (self is UserNotificationInviteStorage) {
      await (self as UserNotificationInviteStorage)
          .setNotificationInvite(userId, record);
    }
  }

  String? getNotificationInvite(String userId) {
    final self = this;
    return self is UserNotificationInviteStorage
        ? (self as UserNotificationInviteStorage).getNotificationInvite(userId)
        : null;
  }

  Future<void> setUserChordFontFamily(String userId, String? fontFamily) async {
    final self = this;
    if (self is UserChordFontPreferencesStorage) {
      final storage = self as UserChordFontPreferencesStorage;
      await storage.setUserChordFontFamily(userId, fontFamily);
    }
  }

  String? getUserChordFontFamily(String userId) {
    final self = this;
    if (self is UserChordFontPreferencesStorage) {
      final storage = self as UserChordFontPreferencesStorage;
      return storage.getUserChordFontFamily(userId);
    }
    return null;
  }

  Future<void> setUserChordLineSpacingPx(String userId, int? spacingPx) async {
    final self = this;
    if (self is UserChordLineSpacingPreferencesStorage) {
      final storage = self as UserChordLineSpacingPreferencesStorage;
      await storage.setUserChordLineSpacingPx(userId, spacingPx);
    }
  }

  int? getUserChordLineSpacingPx(String userId) {
    final self = this;
    if (self is UserChordLineSpacingPreferencesStorage) {
      final storage = self as UserChordLineSpacingPreferencesStorage;
      return storage.getUserChordLineSpacingPx(userId);
    }
    return null;
  }

  Future<void> setUserPdfMarkerText(String userId, String? markerText) async {
    final self = this;
    if (self is UserPdfMarkerPreferencesStorage) {
      final storage = self as UserPdfMarkerPreferencesStorage;
      await storage.setUserPdfMarkerText(userId, markerText);
    }
  }

  String? getUserPdfMarkerText(String userId) {
    final self = this;
    if (self is UserPdfMarkerPreferencesStorage) {
      final storage = self as UserPdfMarkerPreferencesStorage;
      return storage.getUserPdfMarkerText(userId);
    }
    return null;
  }

  Future<void> setUserPdfMarkerEnabled(String userId, bool enabled) async {
    final self = this;
    if (self is UserPdfMarkerPreferencesStorage) {
      final storage = self as UserPdfMarkerPreferencesStorage;
      await storage.setUserPdfMarkerEnabled(userId, enabled);
    }
  }

  bool getUserPdfMarkerEnabled(String userId) {
    final self = this;
    if (self is UserPdfMarkerPreferencesStorage) {
      final storage = self as UserPdfMarkerPreferencesStorage;
      return storage.getUserPdfMarkerEnabled(userId);
    }
    return false;
  }

  Future<void> setUserVocalRange(
    String userId,
    int? minMidi,
    int? maxMidi,
  ) async {
    final self = this;
    if (self is UserVocalRangePreferencesStorage) {
      final storage = self as UserVocalRangePreferencesStorage;
      await storage.setUserVocalRange(userId, minMidi, maxMidi);
    }
  }

  (int, int)? getUserVocalRange(String userId) {
    final self = this;
    if (self is UserVocalRangePreferencesStorage) {
      final storage = self as UserVocalRangePreferencesStorage;
      return storage.getUserVocalRange(userId);
    }
    return null;
  }

  Future<void> setChordSpelling(String? value) async {
    final self = this;
    if (self is ChordSpellingPreferenceStorage) {
      await (self as ChordSpellingPreferenceStorage).setChordSpelling(value);
    }
  }

  String? getChordSpelling() {
    final self = this;
    return self is ChordSpellingPreferenceStorage
        ? (self as ChordSpellingPreferenceStorage).getChordSpelling()
        : null;
  }

  Future<void> setShowAnnotations(bool show) async {
    final self = this;
    if (self is AnnotationVisibilityPreferenceStorage) {
      await (self as AnnotationVisibilityPreferenceStorage).setShowAnnotations(show);
    }
  }

  /// Annotations are shown unless the reader chose to hide them.
  bool getShowAnnotations() {
    final self = this;
    return self is AnnotationVisibilityPreferenceStorage
        ? (self as AnnotationVisibilityPreferenceStorage).getShowAnnotations()
        : true;
  }

  Future<void> setVocalPlayerVolume(double volume, {String? userId}) async {
    final self = this;
    if (self is VocalPlayerVolumePreferencesStorage) {
      final storage = self as VocalPlayerVolumePreferencesStorage;
      await storage.setVocalPlayerVolume(volume, userId: userId);
    }
  }

  double? getVocalPlayerVolume({String? userId}) {
    final self = this;
    if (self is VocalPlayerVolumePreferencesStorage) {
      final storage = self as VocalPlayerVolumePreferencesStorage;
      return storage.getVocalPlayerVolume(userId: userId);
    }
    return null;
  }
}

/// SharedPreferences implementation of [PreferencesStorage].
class SharedPreferencesStorage
    implements
        PreferencesStorage,
        UserChordFontPreferencesStorage,
        UserChordLineSpacingPreferencesStorage,
        UserPdfMarkerPreferencesStorage,
        UserVocalRangePreferencesStorage,
        UserMultitrackChoiceStorage,
        VocalPlayerVolumePreferencesStorage,
        UserMinistrySelectionStorage,
        ChordSpellingPreferenceStorage,
        AnnotationVisibilityPreferenceStorage,
        UserNotificationInviteStorage {
  final SharedPreferences _prefs;

  static const _keyChordSpelling = 'louvaio_chord_spelling';
  static const _keyHideAnnotations = 'louvaio_chord_hide_annotations';
  static const _keySelectedMinistryId = 'louvaio_selected_ministry_id';
  static const _keyThemeMode = 'louvaio_theme_mode';
  static String _keyUserChordFont(String userId) =>
      'louvaio_chord_font_user_$userId';
  static String _keyUserChordLineSpacing(String userId) =>
      'louvaio_chord_line_spacing_user_$userId';
  static String _keyUserPdfMarkerText(String userId) =>
      'louvaio_pdf_marker_user_$userId';
  static String _keyUserPdfMarkerEnabled(String userId) =>
      'louvaio_pdf_marker_enabled_user_$userId';
  static String _keyUserVocalMinMidi(String userId) =>
      'louvaio_vocal_min_midi_user_$userId';
  static String _keyUserVocalMaxMidi(String userId) =>
      'louvaio_vocal_max_midi_user_$userId';
  static String _keyUserSelectedMinistry(String userId) =>
      'louvaio_selected_ministry_user_$userId';
  static String _keyVocalPlayerVolume(String? userId) =>
      userId != null && userId.isNotEmpty
          ? 'louvaio_vocal_player_volume_user_$userId'
          : 'louvaio_vocal_player_volume_default';

  SharedPreferencesStorage(this._prefs);

  @override
  Future<void> setSelectedMinistryId(String? ministryId) async {
    if (ministryId == null) {
      await _prefs.remove(_keySelectedMinistryId);
    } else {
      await _prefs.setString(_keySelectedMinistryId, ministryId);
    }
  }

  @override
  String? getSelectedMinistryId() {
    return _prefs.getString(_keySelectedMinistryId);
  }

  @override
  Future<void> setSelectedMinistryIdForUser(
      String userId, String? ministryId) async {
    final key = _keyUserSelectedMinistry(userId);
    if (ministryId == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setString(key, ministryId);
    }
  }

  @override
  String? getSelectedMinistryIdForUser(String userId) =>
      _prefs.getString(_keyUserSelectedMinistry(userId));

  @override
  Future<void> setThemeMode(String? themeMode) async {
    if (themeMode == null) {
      await _prefs.remove(_keyThemeMode);
    } else {
      await _prefs.setString(_keyThemeMode, themeMode);
    }
  }

  @override
  String? getThemeMode() {
    return _prefs.getString(_keyThemeMode);
  }

  @override
  Future<void> setUserChordFontFamily(String userId, String? fontFamily) async {
    final key = _keyUserChordFont(userId);
    if (fontFamily == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setString(key, fontFamily);
    }
  }

  @override
  String? getUserChordFontFamily(String userId) {
    return _prefs.getString(_keyUserChordFont(userId));
  }

  @override
  Future<void> setUserChordLineSpacingPx(String userId, int? spacingPx) async {
    final key = _keyUserChordLineSpacing(userId);
    if (spacingPx == null) {
      await _prefs.remove(key);
    } else {
      await _prefs.setInt(key, spacingPx);
    }
  }

  @override
  int? getUserChordLineSpacingPx(String userId) {
    return _prefs.getInt(_keyUserChordLineSpacing(userId));
  }

  @override
  Future<void> setUserPdfMarkerText(String userId, String? markerText) async {
    final key = _keyUserPdfMarkerText(userId);
    if (markerText == null || markerText.isEmpty) {
      await _prefs.remove(key);
    } else {
      await _prefs.setString(key, markerText);
    }
  }

  @override
  String? getUserPdfMarkerText(String userId) {
    return _prefs.getString(_keyUserPdfMarkerText(userId));
  }

  @override
  Future<void> setUserPdfMarkerEnabled(String userId, bool enabled) async {
    await _prefs.setBool(_keyUserPdfMarkerEnabled(userId), enabled);
  }

  @override
  bool getUserPdfMarkerEnabled(String userId) {
    return _prefs.getBool(_keyUserPdfMarkerEnabled(userId)) ?? false;
  }

  @override
  Future<void> setUserVocalRange(
    String userId,
    int? minMidi,
    int? maxMidi,
  ) async {
    final minKey = _keyUserVocalMinMidi(userId);
    final maxKey = _keyUserVocalMaxMidi(userId);
    if (minMidi == null || maxMidi == null) {
      await _prefs.remove(minKey);
      await _prefs.remove(maxKey);
    } else {
      await _prefs.setInt(minKey, minMidi);
      await _prefs.setInt(maxKey, maxMidi);
    }
  }

  @override
  Future<void> setUserMultitrackChoice(
      String userId, String scope, String recordingId) async {
    await _prefs.setString('louvaio_multitrack_user_${userId}_$scope', recordingId);
  }

  @override
  String? getUserMultitrackChoice(String userId, String scope) =>
      _prefs.getString('louvaio_multitrack_user_${userId}_$scope');

  @override
  (int, int)? getUserVocalRange(String userId) {
    final minVal = _prefs.getInt(_keyUserVocalMinMidi(userId));
    final maxVal = _prefs.getInt(_keyUserVocalMaxMidi(userId));
    if (minVal == null || maxVal == null) return null;
    return (minVal, maxVal);
  }

  @override
  Future<void> setVocalPlayerVolume(double volume, {String? userId}) async {
    final clamped = volume.isFinite ? volume.clamp(0.0, 1.0) : 1.0;
    await _prefs.setDouble(_keyVocalPlayerVolume(userId), clamped);
  }

  @override
  double? getVocalPlayerVolume({String? userId}) {
    final specific = _prefs.getDouble(_keyVocalPlayerVolume(userId));
    if (specific != null && specific.isFinite) {
      return specific.clamp(0.0, 1.0);
    }
    if (userId != null && userId.isNotEmpty) {
      final fallback = _prefs.getDouble(_keyVocalPlayerVolume(null));
      if (fallback != null && fallback.isFinite) {
        return fallback.clamp(0.0, 1.0);
      }
    }
    return null;
  }

  @override
  Future<void> setChordSpelling(String? value) async {
    if (value == null) {
      await _prefs.remove(_keyChordSpelling);
    } else {
      await _prefs.setString(_keyChordSpelling, value);
    }
  }

  @override
  String? getChordSpelling() => _prefs.getString(_keyChordSpelling);

  @override
  Future<void> setShowAnnotations(bool show) async {
    if (show) {
      await _prefs.remove(_keyHideAnnotations);
    } else {
      await _prefs.setBool(_keyHideAnnotations, true);
    }
  }

  @override
  bool getShowAnnotations() => !(_prefs.getBool(_keyHideAnnotations) ?? false);

  @override
  Future<void> setNotificationInvite(String userId, String record) async {
    await _prefs.setString('louvaio_push_invite_user_$userId', record);
  }

  @override
  String? getNotificationInvite(String userId) =>
      _prefs.getString('louvaio_push_invite_user_$userId');

  @override
  Future<void> clear() async {
    await _prefs.remove(_keySelectedMinistryId);
    await _prefs.remove(_keyThemeMode);
  }
}
