import '../../../core/utils/date_utils.dart';
import 'schedule_participant.dart';

/// The signed-in user's answer for a schedule.
enum PresenceStatus {
  confirmed('Confirmado'),
  declined('Recusado'),
  pending('Pendente');

  final String label;
  const PresenceStatus(this.label);

  static PresenceStatus of(bool? answer) => switch (answer) {
        true => PresenceStatus.confirmed,
        false => PresenceStatus.declined,
        null => PresenceStatus.pending,
      };
}

/// Strict match: user id (or participant id), then exact name only when no
/// other user id contradicts it.
ScheduleParticipant? findUserParticipant(
  Iterable<ScheduleParticipant> participants, {
  String? userId,
  String? userName,
}) {
  final id = userId?.trim() ?? '';
  if (id.isEmpty) return null;
  for (final p in participants) {
    if (p.userId == id || p.id == id) return p;
  }
  final name = userName?.trim().toLowerCase() ?? '';
  if (name.isEmpty) return null;
  for (final p in participants) {
    if (p.userId == null && p.name.trim().toLowerCase() == name) return p;
  }
  return null;
}

/// Stored participant roles that are account roles, not a musical function.
const _genericRoles = {
  'Líder / Administrador',
  'admin',
  'member',
  'Integrante',
  'Integrante do Louvor',
};

/// Musical function to show beside a participant, or an empty string.
String participantFunction(
  ScheduleParticipant participant, [
  Map<String, String> memberFunctions = const {},
]) {
  final assigned = memberFunctions[participant.id] ??
      memberFunctions[participant.userId ?? ''] ??
      memberFunctions[participant.name.trim().toLowerCase()];
  if (assigned != null && assigned.isNotEmpty) return assigned;
  final role = participant.role.trim();
  return _genericRoles.contains(role) ? '' : role;
}

const _weekdays = [
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
  'Domingo',
];

const _months = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

DateTime? _civilDate(String date) {
  final match = RegExp(r'^(\d{4})-(\d{2})-(\d{2})').firstMatch(date.trim());
  if (match == null) return null;
  return DateTime(
    int.parse(match.group(1)!),
    int.parse(match.group(2)!),
    int.parse(match.group(3)!),
  );
}

/// "Domingo, 6 de dezembro · 18:00"; the year appears only when it is not the
/// current one.
String formatLongScheduleDate(String date, String time, {DateTime? now}) {
  final day = _civilDate(date);
  if (day == null) return date;
  final year = day.year == (now ?? DateTime.now()).year ? '' : ' de ${day.year}';
  final label =
      '${_weekdays[day.weekday - 1]}, ${day.day} de ${_months[day.month - 1]}$year';
  final clock = AppDateUtils.formatTimePtBR(time);
  return clock.isEmpty ? label : '$label · $clock';
}

/// Parts of the date block on schedule cards.
({String weekday, String day, String month}) dateBlockParts(String date) {
  final value = _civilDate(date);
  if (value == null) return (weekday: '', day: '', month: '');
  return (
    weekday: _weekdays[value.weekday - 1].substring(0, 3),
    day: value.day.toString().padLeft(2, '0'),
    month: _months[value.month - 1].substring(0, 3),
  );
}

String daysUntilLabel(String date, {DateTime? now}) {
  final value = _civilDate(date);
  if (value == null) return '';
  final reference = now ?? DateTime.now();
  // UTC civil dates, so a daylight saving change never shortens a day.
  final days = DateTime.utc(value.year, value.month, value.day)
      .difference(
        DateTime.utc(reference.year, reference.month, reference.day),
      )
      .inDays;
  if (days < 0) return 'Encerrada';
  if (days == 0) return 'Hoje';
  if (days == 1) return 'Amanhã';
  return 'em $days dias';
}

String greetingFor([DateTime? now]) {
  final hour = (now ?? DateTime.now()).hour;
  if (hour >= 5 && hour < 12) return 'Bom dia';
  if (hour >= 12 && hour < 18) return 'Boa tarde';
  return 'Boa noite';
}
