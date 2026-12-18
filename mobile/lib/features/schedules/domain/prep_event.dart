import 'package:flutter/foundation.dart';
import '../../../core/utils/date_utils.dart';
import 'schedule_participant.dart';

/// Preparation event kinds. [wire] is the value the API uses as type and id.
enum PrepEventType {
  rehearsal('rehearsal', 'Ensaio'),
  runThrough('run_through', 'Repasse / Passagem de som'),
  alignment('alignment', 'Reunião de alinhamento');

  final String wire;
  final String label;
  const PrepEventType(this.wire, this.label);

  static PrepEventType? fromWire(Object? value) {
    for (final type in PrepEventType.values) {
      if (type.wire == value) return type;
    }
    return null;
  }
}

/// A member's answer to a preparation event. A missing entry means pending.
enum PrepAnswer { confirmed, declined }

/// One preparation event embedded in a schedule (`prep_events[]`).
@immutable
class PrepEvent {
  final PrepEventType type;

  /// Civil date 'YYYY-MM-DD' and local time 'HH:mm' (no UTC conversion).
  final String date;
  final String time;
  final String location;

  /// Keyed by participant id.
  final Map<String, PrepAnswer> responses;

  const PrepEvent({
    required this.type,
    required this.date,
    required this.time,
    this.location = '',
    this.responses = const {},
  });

  static PrepEvent? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final type = PrepEventType.fromWire(raw['type']);
    final date = raw['date'];
    final time = raw['time'];
    if (type == null || date is! String || time is! String) return null;
    final responses = <String, PrepAnswer>{};
    final rawResponses = raw['responses'];
    if (rawResponses is Map) {
      rawResponses.forEach((id, value) {
        final status = value is Map ? value['status'] : null;
        if (id is String && status == 'confirmed') {
          responses[id] = PrepAnswer.confirmed;
        } else if (id is String && status == 'declined') {
          responses[id] = PrepAnswer.declined;
        }
      });
    }
    return PrepEvent(
      type: type,
      date: date,
      time: time,
      location: (raw['location'] as String?)?.trim() ?? '',
      responses: responses,
    );
  }

  static List<PrepEvent> parseList(Object? raw) {
    if (raw is! List) return const [];
    return raw.map(tryParse).whereType<PrepEvent>().toList(growable: false);
  }

  /// True once the event's local date and time have passed.
  bool isPast([DateTime? now]) {
    final d = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(date);
    final t = RegExp(r'^(\d{2}):(\d{2})$').firstMatch(time);
    if (d == null || t == null) return false;
    final at = DateTime(
      int.parse(d.group(1)!),
      int.parse(d.group(2)!),
      int.parse(d.group(3)!),
      int.parse(t.group(1)!),
      int.parse(t.group(2)!),
    );
    return at.isBefore(now ?? DateTime.now());
  }

  /// "Sáb, 12/12": short enough to keep an event on one line.
  String get shortDay {
    final weekday = AppDateUtils.formatWeekdayPtBR(date);
    if (weekday.isEmpty || date.length < 10) return date;
    return '${weekday.substring(0, 3)}, ${date.substring(8, 10)}/${date.substring(5, 7)}';
  }

  PrepAnswer? answerOf(ScheduleParticipant? participant) =>
      participant == null ? null : responses[participant.id];

  @override
  bool operator ==(Object other) =>
      other is PrepEvent &&
      other.type == type &&
      other.date == date &&
      other.time == time &&
      other.location == location &&
      mapEquals(other.responses, responses);

  @override
  int get hashCode => Object.hash(type, date, time, location, responses.length);
}

/// Events the person still has to answer. Only whoever confirmed the schedule
/// is asked, and past events are never pending (they read "Sem resposta").
List<PrepEvent> pendingPrepEvents(
  List<PrepEvent> events,
  ScheduleParticipant? participant, [
  DateTime? now,
]) {
  if (participant == null || participant.confirmed != true) return const [];
  return events
      .where((e) => !e.responses.containsKey(participant.id) && !e.isPast(now))
      .toList(growable: false);
}

/// Admin draft for one event type, sent as the full list on save.
@immutable
class PrepEventDraft {
  final PrepEventType type;
  final String date;
  final String time;
  final String location;

  const PrepEventDraft({
    required this.type,
    required this.date,
    required this.time,
    this.location = '',
  });

  Map<String, dynamic> toJson() => {
        'type': type.wire,
        'date': date,
        'time': time,
        'location': location.trim(),
      };
}
