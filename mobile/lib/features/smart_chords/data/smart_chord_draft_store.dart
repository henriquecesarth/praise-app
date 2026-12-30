import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

/// Unsaved edits of one cifra. Kept on this device, per account, so that a
/// system kill, a crash or a dead battery never loses what was typed.
class SmartChordDraft {
  final String title;
  final String artist;
  final String key;
  final String content;

  const SmartChordDraft({
    required this.title,
    required this.artist,
    required this.key,
    required this.content,
  });

  Map<String, Object> toJson() => {
    'title': title,
    'artist': artist,
    'key': key,
    'content': content,
  };

  static SmartChordDraft? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final title = raw['title'];
    final artist = raw['artist'];
    final key = raw['key'];
    final content = raw['content'];
    if (title is! String ||
        artist is! String ||
        key is! String ||
        content is! String) {
      return null;
    }
    return SmartChordDraft(
      title: title,
      artist: artist,
      key: key,
      content: content,
    );
  }
}

/// A draft is best effort: every call swallows storage errors, because losing
/// the draft must never block editing or saving.
abstract class SmartChordDraftStore {
  Future<SmartChordDraft?> load(String userId, String chordId);
  Future<void> save(String userId, String chordId, SmartChordDraft draft);
  Future<void> clear(String userId, String chordId);
}

class SharedPrefsSmartChordDraftStore implements SmartChordDraftStore {
  const SharedPrefsSmartChordDraftStore();

  static String _key(String userId, String chordId) =>
      'louvaio_chord_draft_user_${userId}_$chordId';

  @override
  Future<SmartChordDraft?> load(String userId, String chordId) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_key(userId, chordId));
      if (raw == null) return null;
      return SmartChordDraft.fromJson(jsonDecode(raw));
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> save(
    String userId,
    String chordId,
    SmartChordDraft draft,
  ) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(_key(userId, chordId), jsonEncode(draft.toJson()));
    } catch (_) {
      // Best effort.
    }
  }

  @override
  Future<void> clear(String userId, String chordId) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.remove(_key(userId, chordId));
    } catch (_) {
      // Best effort.
    }
  }
}

/// For tests and previews.
class InMemorySmartChordDraftStore implements SmartChordDraftStore {
  final Map<String, SmartChordDraft> drafts = {};

  String _key(String userId, String chordId) => '$userId|$chordId';

  @override
  Future<SmartChordDraft?> load(String userId, String chordId) async =>
      drafts[_key(userId, chordId)];

  @override
  Future<void> save(
    String userId,
    String chordId,
    SmartChordDraft draft,
  ) async {
    drafts[_key(userId, chordId)] = draft;
  }

  @override
  Future<void> clear(String userId, String chordId) async {
    drafts.remove(_key(userId, chordId));
  }
}
