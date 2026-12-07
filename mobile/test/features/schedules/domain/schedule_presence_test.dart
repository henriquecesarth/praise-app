import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/dashboard/domain/dashboard_schedule_summary.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule_participant.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule_presence.dart';

void main() {
  const other = ScheduleParticipant(
    id: 'p1',
    userId: 'other',
    name: 'Marina',
    role: 'member',
  );
  const manual = ScheduleParticipant(id: 'p2', name: 'Marina', role: 'Violão');

  test('encontra o usuário por id; nome só sem outro userId', () {
    expect(
      findUserParticipant([other], userId: 'me', userName: 'Marina'),
      isNull,
    );
    expect(
      findUserParticipant([other, manual], userId: 'me', userName: 'marina'),
      manual,
    );
    expect(findUserParticipant([manual], userName: 'Marina'), isNull);
  });

  test('função musical ignora papéis de conta', () {
    expect(participantFunction(other), '');
    expect(participantFunction(other, {'other': 'Baixo'}), 'Baixo');
    expect(participantFunction(manual), 'Violão');
  });

  test('datas e saudação', () {
    final now = DateTime(2026, 12, 4, 15);
    expect(
      formatLongScheduleDate('2026-12-06', '18:00', now: now),
      'Domingo, 6 de dezembro · 18:00',
    );
    expect(daysUntilLabel('2026-12-06', now: now), 'em 2 dias');
    expect(daysUntilLabel('2026-12-04', now: now), 'Hoje');
    expect(greetingFor(now), 'Boa tarde');
    expect(dateBlockParts('2026-12-06'), (
      weekday: 'Dom',
      day: '06',
      month: 'dez',
    ));
  });

  test('próxima escala prefere a que tem o usuário', () {
    const ministry = DashboardScheduleSummary(
      id: 'a',
      ministryId: 'm',
      title: 'A',
      date: '2099-01-01',
    );
    const mine = DashboardScheduleSummary(
      id: 'b',
      ministryId: 'm',
      title: 'B',
      date: '2099-01-02',
      participants: [
        DashboardScheduleParticipant(
          id: 'p',
          userId: 'me',
          name: 'Eu',
          role: 'Voz',
        ),
      ],
    );
    expect(
      selectNextSchedule([ministry, mine], userId: 'me')!.schedule.id,
      'b',
    );
    final fallback = selectNextSchedule([ministry, mine], userId: 'x')!;
    expect(fallback.schedule.id, 'a');
    expect(fallback.participant, isNull);
    expect(selectNextSchedule(const []), isNull);
  });
}
