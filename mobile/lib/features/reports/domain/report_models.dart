/// Leader reports, mirroring `web/src/types.ts` and `ReportsView.tsx`.
library;

/// `total - confirmed - declined` is "sem resposta".
class ReportRate {
  final int confirmed;
  final int declined;
  final int total;

  const ReportRate({this.confirmed = 0, this.declined = 0, this.total = 0});

  factory ReportRate.fromJson(Object? json) {
    final map = _map(json);
    return ReportRate(
      confirmed: _int(map['confirmed']),
      declined: _int(map['declined']),
      total: _int(map['total']),
    );
  }

  int get unanswered {
    final rest = total - confirmed - declined;
    return rest < 0 ? 0 : rest;
  }
}

/// The four things a participant is asked about, in the order the web shows them.
enum ReportType {
  schedule('schedule', 'Escala'),
  rehearsal('rehearsal', 'Ensaio'),
  runThrough('run_through', 'Repasse/Som'),
  alignment('alignment', 'Reunião');

  const ReportType(this.wire, this.label);

  final String wire;
  final String label;
}

Map<ReportType, ReportRate> _rates(Map<String, dynamic> json) => {
  for (final type in ReportType.values)
    type: ReportRate.fromJson(json[type.wire]),
};

class ConfirmationRow {
  final String id;
  final String name;
  final bool noAccount;
  final List<String> roles;
  final Map<ReportType, ReportRate> rates;

  const ConfirmationRow({
    required this.id,
    required this.name,
    this.noAccount = false,
    this.roles = const [],
    this.rates = const {},
  });

  ReportRate rate(ReportType type) => rates[type] ?? const ReportRate();

  factory ConfirmationRow.fromJson(Map<String, dynamic> json) =>
      ConfirmationRow(
        id: _text(json['id']),
        name: _text(json['name']),
        noAccount: json['noAccount'] == true,
        roles: _strings(json['roles']),
        rates: _rates(json),
      );
}

class ReportSong {
  final String title;
  final String artist;
  final int count;

  const ReportSong({required this.title, this.artist = '', this.count = 0});

  factory ReportSong.fromJson(Map<String, dynamic> json) => ReportSong(
    title: _text(json['title']),
    artist: _text(json['artist']),
    count: _int(json['count']),
  );
}

class ReportCount {
  final String name;
  final int count;

  const ReportCount(this.name, this.count);

  factory ReportCount.fromJson(Map<String, dynamic> json) =>
      ReportCount(_text(json['name']), _int(json['count']));
}

class LeaderReport {
  final String from;
  final String to;
  final bool truncated;
  final int totalSchedules;
  final List<ConfirmationRow> confirmations;

  /// How many people took part in a schedule of the period.
  final int people;
  final List<ReportSong> songs;
  final List<ReportCount> artists;
  final List<ReportCount> classifications;

  const LeaderReport({
    required this.from,
    required this.to,
    this.truncated = false,
    this.totalSchedules = 0,
    this.confirmations = const [],
    this.people = 0,
    this.songs = const [],
    this.artists = const [],
    this.classifications = const [],
  });

  factory LeaderReport.fromJson(Map<String, dynamic> json) => LeaderReport(
    from: _text(json['from']),
    to: _text(json['to']),
    truncated: json['truncated'] == true,
    totalSchedules: _int(json['totalSchedules']),
    confirmations: _list(json['confirmations'], ConfirmationRow.fromJson),
    people: _list(json['participation'], (e) => e).length,
    songs: _list(json['songs'], ReportSong.fromJson),
    artists: _list(json['artists'], ReportCount.fromJson),
    classifications: _list(json['classifications'], ReportCount.fromJson),
  );

  /// The headline rates. People without an account never answer, so they stay
  /// out of them.
  ReportRate answered(ReportType type) {
    var confirmed = 0;
    var declined = 0;
    var total = 0;
    for (final row in confirmations.where((row) => !row.noAccount)) {
      final rate = row.rate(type);
      confirmed += rate.confirmed;
      declined += rate.declined;
      total += rate.total;
    }
    return ReportRate(confirmed: confirmed, declined: declined, total: total);
  }
}

/// `notAsked`: the schedule did not ask this person to confirm anything.
enum ReportStatus {
  confirmed('Confirmou', '✓'),
  declined('Recusou', '✕'),
  pending('Sem resposta', '…'),
  notAsked('Não solicitado', '—');

  const ReportStatus(this.text, this.mark);

  final String text;
  final String mark;

  static ReportStatus parse(Object? value) => switch (value) {
    'confirmed' => confirmed,
    'declined' => declined,
    'not_asked' => notAsked,
    _ => pending,
  };
}

class PersonHistoryItem {
  final String scheduleId;
  final String title;
  final String date;
  final List<String> roles;
  final ReportStatus status;

  /// Only the events this schedule had.
  final Map<ReportType, ReportStatus> events;

  const PersonHistoryItem({
    required this.scheduleId,
    this.title = '',
    required this.date,
    this.roles = const [],
    this.status = ReportStatus.pending,
    this.events = const {},
  });

  factory PersonHistoryItem.fromJson(Map<String, dynamic> json) {
    final events = <ReportType, ReportStatus>{};
    for (final event in _list(json['events'], (e) => e)) {
      for (final type in ReportType.values) {
        // The first event of a type wins, as on the web.
        if (type.wire == event['type']) {
          events.putIfAbsent(type, () => ReportStatus.parse(event['status']));
        }
      }
    }
    return PersonHistoryItem(
      scheduleId: _text(json['scheduleId']),
      title: _text(json['title']),
      date: _text(json['date']),
      roles: _strings(json['roles']),
      status: ReportStatus.parse(json['status']),
      events: events,
    );
  }
}

class PersonReport {
  final String name;
  final bool noAccount;
  final List<String> roles;
  final bool truncated;
  final int timesScheduled;
  final Map<ReportType, ReportRate> rates;

  /// Oldest first.
  final List<PersonHistoryItem> history;
  final List<ReportSong> songs;

  const PersonReport({
    required this.name,
    this.noAccount = false,
    this.roles = const [],
    this.truncated = false,
    this.timesScheduled = 0,
    this.rates = const {},
    this.history = const [],
    this.songs = const [],
  });

  ReportRate rate(ReportType type) => rates[type] ?? const ReportRate();

  factory PersonReport.fromJson(Map<String, dynamic> json) {
    final person = _map(json['person']);
    return PersonReport(
      name: _text(person['name']),
      noAccount: person['noAccount'] == true,
      roles: _strings(person['roles']),
      truncated: json['truncated'] == true,
      timesScheduled: _int(json['timesScheduled']),
      rates: _rates(json),
      history: _list(json['history'], PersonHistoryItem.fromJson),
      songs: _list(json['songs'], ReportSong.fromJson),
    );
  }
}

/// A period ends today; this many days ahead are added only when asked for.
const reportAheadDays = 30;

/// The API accepts at most 366 days.
const _maxSpanDays = 365;

enum ReportPeriod {
  month('30 dias', 30),
  quarter('3 meses', 90),
  year('12 meses', 365);

  const ReportPeriod(this.label, this.days);

  final String label;
  final int days;

  ({String from, String to}) range(
    DateTime today, {
    bool includeUpcoming = false,
  }) {
    final ahead = includeUpcoming ? reportAheadDays : 0;
    final back = days < _maxSpanDays - ahead ? days : _maxSpanDays - ahead;
    return (from: _shifted(today, -back), to: _shifted(today, ahead));
  }
}

/// Calendar arithmetic on the day number, so a clock change cannot move the date.
String _shifted(DateTime today, int days) {
  final date = DateTime(today.year, today.month, today.day + days);
  String pad(int n) => n.toString().padLeft(2, '0');
  return '${date.year}-${pad(date.month)}-${pad(date.day)}';
}

String brDate(String iso) => iso.split('-').reversed.join('/');

int? percentOf(int part, int total) =>
    total == 0 ? null : (part / total * 100).round();

Map<String, dynamic> _map(Object? value) =>
    value is Map ? Map<String, dynamic>.from(value) : const {};

List<T> _list<T>(Object? value, T Function(Map<String, dynamic>) parse) =>
    value is List
    ? [for (final item in value.whereType<Map>()) parse(_map(item))]
    : const [];

List<String> _strings(Object? value) =>
    value is List ? value.whereType<String>().toList() : const [];

String _text(Object? value) => value?.toString() ?? '';

int _int(Object? value) => value is num ? value.toInt() : 0;
