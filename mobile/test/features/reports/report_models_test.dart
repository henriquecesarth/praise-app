import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/reports/domain/report_models.dart';

void main() {
  test('the periods match the web: N days back to today, at most 365', () {
    final today = DateTime(2026, 12, 14);
    expect(ReportPeriod.month.range(today), (
      from: '2026-11-14',
      to: '2026-12-14',
    ));
    expect(ReportPeriod.quarter.range(today), (
      from: '2026-09-15',
      to: '2026-12-14',
    ));
    expect(ReportPeriod.year.range(today), (
      from: '2025-12-14',
      to: '2026-12-14',
    ));
  });

  test('the next 30 days enter only when asked for', () {
    final today = DateTime(2026, 12, 14);
    expect(ReportPeriod.month.range(today, includeUpcoming: true), (
      from: '2026-11-14',
      to: '2027-01-13',
    ));
    // 335 days back, so the span stays inside the 366 days of the API.
    final year = ReportPeriod.year.range(today, includeUpcoming: true);
    expect(year, (from: '2026-01-13', to: '2027-01-13'));
    expect(
      DateTime.parse(
        '${year.to}T00:00:00Z',
      ).difference(DateTime.parse('${year.from}T00:00:00Z')).inDays,
      365,
    );
  });
  test('headline rates leave out people without an account', () {
    final report = LeaderReport.fromJson({
      'from': '2026-09-15',
      'to': '2027-01-13',
      'totalSchedules': 3,
      'confirmations': [
        {
          'id': 'u1',
          'name': 'Ana',
          'schedule': {'confirmed': 2, 'declined': 1, 'total': 3},
        },
        {
          'id': 'g1',
          'name': 'Convidado',
          'noAccount': true,
          'schedule': {'confirmed': 0, 'declined': 0, 'total': 3},
        },
      ],
      'participation': [
        {'name': 'Ana', 'total': 2},
        {'name': 'Convidado', 'total': 3},
      ],
    });

    final overall = report.answered(ReportType.schedule);
    expect((overall.confirmed, overall.total), (2, 3));
    expect(percentOf(overall.confirmed, overall.total), 67);
    expect(percentOf(0, 0), isNull);
    expect(report.people, 2);
    expect(report.answered(ReportType.rehearsal).total, 0);
  });

  test('the person sheet reads history, events and status', () {
    final sheet = PersonReport.fromJson({
      'person': {'id': 'u1', 'name': 'Ana', 'noAccount': false},
      'timesScheduled': 1,
      'run_through': {'confirmed': 1, 'declined': 0, 'total': 2},
      'history': [
        {
          'scheduleId': 's1',
          'title': 'Culto',
          'date': '2026-12-06',
          'status': 'confirmed',
          'events': [
            {'type': 'rehearsal', 'status': 'declined'},
            {'type': 'unknown', 'status': 'confirmed'},
          ],
        },
        {'scheduleId': 's2', 'date': '2026-12-13', 'status': 'not_asked'},
      ],
    });

    expect(sheet.rate(ReportType.runThrough).unanswered, 1);
    expect(sheet.history.first.events, {
      ReportType.rehearsal: ReportStatus.declined,
    });
    expect(sheet.history.last.status, ReportStatus.notAsked);
  });
}
