import 'package:flutter/foundation.dart';
import '../../../core/utils/date_utils.dart';

/// What the admin writes. The week is not sent: the API uses the current one on
/// a new study and keeps the stored one on an edit.
@immutable
class StudyDraft {
  final String title;
  final String bibleRef;
  final String linkUrl;

  /// Null keeps the stored text (edit only).
  final String? body;

  const StudyDraft({
    required this.title,
    this.bibleRef = '',
    this.linkUrl = '',
    this.body,
  });

  Map<String, dynamic> toJson() => {
        'title': title,
        'bible_ref': bibleRef,
        'link_url': linkUrl,
        if (body != null) 'body': body,
      };
}

/// A weekly study (`devotional` on the API).
@immutable
class Study {
  final String id;
  final String title;

  /// Markdown subset; see simple_markdown.dart.
  final String body;
  final String bibleRef;
  final String linkUrl;

  /// Monday of the study's week, civil date 'YYYY-MM-DD'.
  final String weekStart;

  const Study({
    required this.id,
    required this.title,
    required this.body,
    this.bibleRef = '',
    this.linkUrl = '',
    this.weekStart = '',
  });

  static Study? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    if (id is! String || id.isEmpty) return null;
    return Study(
      id: id,
      title: raw['title'] as String? ?? '',
      body: raw['body'] as String? ?? '',
      bibleRef: (raw['bible_ref'] as String?)?.trim() ?? '',
      linkUrl: (raw['link_url'] as String?)?.trim() ?? '',
      weekStart: raw['week_start'] as String? ?? '',
    );
  }

  /// "Semana de 7 de dezembro".
  String get weekLabel {
    final full = AppDateUtils.formatFullDatePtBR(weekStart);
    if (weekStart.length < 10 || full == weekStart) return '';
    final cut = full.lastIndexOf(' de ');
    return 'Semana de ${cut > 0 ? full.substring(0, cut) : full}';
  }

  @override
  bool operator ==(Object other) =>
      other is Study &&
      other.id == id &&
      other.title == title &&
      other.body == body &&
      other.bibleRef == bibleRef &&
      other.linkUrl == linkUrl &&
      other.weekStart == weekStart;

  @override
  int get hashCode => Object.hash(id, title, body, weekStart);
}

@immutable
class StudyPage {
  final List<Study> items;
  final String? nextCursor;

  const StudyPage({this.items = const [], this.nextCursor});

  factory StudyPage.fromJson(Map<String, dynamic> json) {
    final raw = json['items'];
    final cursor = json['nextCursor'];
    return StudyPage(
      items: raw is List
          ? raw.map(Study.tryParse).whereType<Study>().toList(growable: false)
          : const [],
      nextCursor: cursor is String && cursor.isNotEmpty ? cursor : null,
    );
  }
}

/// The study to feature: the most recent one whose week already started
/// (a study written ahead for a future week is not "da semana" yet). Falls
/// back to the first item when every study is scheduled ahead.
Study? studyOfTheWeek(List<Study> items, [DateTime? now]) {
  if (items.isEmpty) return null;
  final today = now ?? DateTime.now();
  final iso =
      '${today.year.toString().padLeft(4, '0')}-${today.month.toString().padLeft(2, '0')}-${today.day.toString().padLeft(2, '0')}';
  for (final study in items) {
    if (study.weekStart.isNotEmpty && study.weekStart.compareTo(iso) <= 0) {
      return study;
    }
  }
  return items.first;
}
