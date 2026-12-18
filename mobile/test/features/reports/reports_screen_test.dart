import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/ministry_context/data/ministry_repository.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/features/reports/data/report_repository.dart';
import 'package:louvaio_mobile/features/reports/domain/report_models.dart';
import 'package:louvaio_mobile/features/reports/presentation/report_providers.dart';
import 'package:louvaio_mobile/features/reports/presentation/reports_screen.dart';
import 'package:mocktail/mocktail.dart';

class _MinistryRepo extends Mock implements MinistryRepository {}

class _Storage extends Mock implements PreferencesStorage {}

const _admin = Ministry(id: 'min_1', name: 'Louvor', role: 'admin');
const _member = Ministry(id: 'min_1', name: 'Louvor', role: 'member');
const _other = Ministry(id: 'min_2', name: 'Outro', role: 'admin');

LeaderReport _report(ReportQuery query, {String suffix = ''}) =>
    LeaderReport.fromJson({
      'from': query.from,
      'to': query.to,
      'totalSchedules': 4,
      'confirmations': [
        {
          'id': 'u1',
          'name': 'Ana$suffix',
          'roles': ['Vocal'],
          'schedule': {'confirmed': 2, 'declined': 1, 'total': 4},
          'rehearsal': {'confirmed': 1, 'declined': 0, 'total': 2},
          'run_through': {'confirmed': 0, 'declined': 0, 'total': 0},
          'alignment': {'confirmed': 0, 'declined': 0, 'total': 0},
        },
        {'id': 'g1', 'name': 'Convidado', 'noAccount': true},
      ],
      'participation': [
        {'name': 'Ana'},
        {'name': 'Convidado'},
      ],
      'songs': [
        {'title': 'Oceanos', 'artist': 'Hillsong', 'count': 3},
      ],
      'artists': [
        {'name': 'Hillsong', 'count': 3},
      ],
      'classifications': [
        {'name': 'Adoração', 'count': 3},
      ],
    });

class _Repo implements ReportRepository {
  final queries = <ReportQuery>[];
  final people = <PersonQuery>[];

  /// Answers held back, by the start of their period.
  final held = <String, Completer<LeaderReport>>{};
  bool hold = false;
  bool fail = false;
  bool failPerson = false;
  bool empty = false;

  @override
  Future<LeaderReport> getReport(
    String ministryId, {
    required String from,
    required String to,
  }) {
    final query = (ministryId: ministryId, from: from, to: to);
    queries.add(query);
    if (fail) return Future.error(const AppFailure(message: 'Sem conexão.'));
    if (hold) {
      return (held['$ministryId $from'] = Completer<LeaderReport>()).future;
    }
    if (empty) {
      return Future.value(
        LeaderReport.fromJson({'from': from, 'to': to, 'truncated': true}),
      );
    }
    return Future.value(_report(query));
  }

  @override
  Future<PersonReport> getPersonReport(
    String ministryId,
    String personId, {
    required String from,
    required String to,
  }) async {
    people.add((
      ministryId: ministryId,
      personId: personId,
      from: from,
      to: to,
    ));
    if (failPerson) throw const AppFailure(message: 'Ficha indisponível.');
    return PersonReport.fromJson({
      'person': {
        'id': personId,
        'name': personId == 'g1' ? 'Convidado' : 'Ana',
        'noAccount': personId == 'g1',
      },
      'timesScheduled': 1,
      'schedule': {'confirmed': 1, 'declined': 0, 'total': 1},
      'history': [
        {
          'scheduleId': 's1',
          'title': 'Culto de domingo',
          'date': '2026-12-06',
          'roles': ['Vocal'],
          'status': 'confirmed',
          'events': [
            {'type': 'rehearsal', 'status': 'declined'},
          ],
        },
      ],
      'songs': [
        {'title': 'Oceanos', 'artist': 'Hillsong', 'count': 1},
      ],
    });
  }
}

void main() {
  late _Repo repo;
  late MinistryContextNotifier context;

  setUp(() {
    repo = _Repo();
    final storage = _Storage();
    when(() => storage.getSelectedMinistryId()).thenReturn('min_1');
    when(() => storage.setSelectedMinistryId(any())).thenAnswer((_) async {});
    context = MinistryContextNotifier(
      repository: _MinistryRepo(),
      preferencesStorage: storage,
    );
  });

  void select(Ministry ministry) {
    context.state = MinistryContextState(
      status: MinistryBootstrapStatus.ready,
      availableMinistries: const [_admin, _other],
      selectedMinistry: ministry,
    );
  }

  /// Opens the screen as a pushed route, the way the Ministério tab does.
  Future<void> open(
    WidgetTester tester, {
    Size size = const Size(400, 2400),
    Ministry ministry = _admin,
    bool settle = true,
  }) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    select(ministry);
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          ministryContextNotifierProvider.overrideWith((ref) => context),
          reportRepositoryProvider.overrideWithValue(repo),
          reportClockProvider.overrideWithValue(() => DateTime(2026, 12, 14)),
        ],
        child: MaterialApp(
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const ReportsScreen(
                    ministryId: 'min_1',
                    ministryName: 'Louvor',
                  ),
                ),
              ),
              child: const Text('abrir'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('abrir'));
    if (settle) {
      await tester.pumpAndSettle();
    } else {
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
    }
  }

  Finder bar(int person, String type) =>
      find.byKey(ValueKey('report_bar_${person}_$type'));

  testWidgets('shows the period, numbers, team and rankings', (tester) async {
    await open(tester);

    expect(repo.queries.single, (
      ministryId: 'min_1',
      from: '2026-09-15',
      to: '2026-12-14',
    ));
    expect(find.textContaining('15/09/2026 a 14/12/2026'), findsOneWidget);
    expect(find.text('Escalas no período'), findsOneWidget);
    expect(find.text('2 de 4 convites'), findsOneWidget);
    expect(find.text('Pessoas escaladas'), findsOneWidget);
    expect(find.text('sem conta'), findsOneWidget);
    // No account means no bars.
    expect(bar(1, 'schedule'), findsNothing);
    expect(find.textContaining('Oceanos'), findsOneWidget);
    expect(find.text('Adoração'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('tapping a bar shows its numbers, one line at a time', (
    tester,
  ) async {
    await open(tester);
    final values = find.byKey(const ValueKey('report_bar_values'));
    expect(values, findsNothing);
    expect(tester.getSize(bar(0, 'schedule')).height, greaterThanOrEqualTo(48));

    await tester.tap(bar(0, 'schedule'));
    await tester.pump();
    expect(
      find.text(
        'Escala: Confirmou 2 · Recusou 1 · Sem resposta 1 · '
        '50% confirmaram',
      ),
      findsOneWidget,
    );

    await tester.tap(bar(0, 'rehearsal'));
    await tester.pump();
    expect(values, findsOneWidget);
    expect(find.textContaining('Ensaio: Confirmou 1'), findsOneWidget);

    await tester.tap(bar(0, 'rehearsal'));
    await tester.pump();
    expect(values, findsNothing);
  });

  testWidgets('a late answer of another period never replaces the chosen one', (
    tester,
  ) async {
    repo.hold = true;
    await open(tester, settle: false);
    await tester.tap(find.text('30 dias'));
    await tester.pump();

    final month = repo.queries.last;
    repo.held['min_1 ${month.from}']!.complete(_report(month, suffix: ' (30)'));
    await tester.pumpAndSettle();
    final quarter = repo.queries.first;
    repo.held['min_1 ${quarter.from}']!.complete(
      _report(quarter, suffix: ' (90)'),
    );
    await tester.pumpAndSettle();

    expect(find.text('Ana (30)'), findsOneWidget);
    expect(find.text('Ana (90)'), findsNothing);
  });

  testWidgets('a late answer of the previous ministry is never shown', (
    tester,
  ) async {
    repo.hold = true;
    await open(tester, settle: false);
    final old = repo.queries.single;

    select(_other);
    await tester.pumpAndSettle();
    repo.held['min_1 ${old.from}']!.complete(_report(old, suffix: ' (antigo)'));
    await tester.pumpAndSettle();

    expect(find.text('abrir'), findsOneWidget);
    expect(find.textContaining('(antigo)'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('an admin who becomes a member loses the report', (tester) async {
    await open(tester);
    expect(find.text('Ana'), findsOneWidget);

    select(_member);
    await tester.pumpAndSettle();

    expect(find.text('Ana'), findsNothing);
    expect(find.textContaining('só para administradores'), findsOneWidget);
    expect(repo.queries, hasLength(1));
  });

  testWidgets('an empty and truncated report says so', (tester) async {
    repo.empty = true;
    await open(tester);
    expect(find.textContaining('Relatório truncado'), findsOneWidget);
    expect(find.text('Sem dados no período.'), findsNWidgets(4));
    expect(find.text('—'), findsNWidgets(2));
  });

  testWidgets('a failed sheet can be retried', (tester) async {
    repo.failPerson = true;
    await open(tester);
    await tester.tap(find.text('Ana'));
    await tester.pumpAndSettle();
    expect(find.text('Ficha indisponível.'), findsOneWidget);

    repo.failPerson = false;
    await tester.tap(find.text('Tentar novamente'));
    await tester.pumpAndSettle();
    expect(find.text('Histórico de escalas'), findsOneWidget);
  });

  testWidgets('two columns start at a 840 dp screen', (tester) async {
    await open(tester, size: const Size(840, 800));
    expect(find.byKey(const ValueKey('report_two_columns')), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a long name uses the whole row', (tester) async {
    await open(tester);
    final row = find.byKey(const ValueKey('report_person_0'));
    final name = find.descendant(of: row, matching: find.text('Ana'));
    // The name box may take up to the chevron, not half of the row.
    final box = tester.renderObject<RenderBox>(name);
    expect(
      box.constraints.maxWidth,
      greaterThan(tester.getSize(row).width * 0.8),
    );
  });

  testWidgets('a failure offers a retry that asks again', (tester) async {
    repo.fail = true;
    await open(tester);
    expect(find.text('Sem conexão.'), findsOneWidget);

    repo.fail = false;
    await tester.tap(find.text('Tentar novamente'));
    await tester.pumpAndSettle();
    expect(find.text('Ana'), findsOneWidget);
    expect(repo.queries, hasLength(2));
  });

  testWidgets('a member sees nothing and nothing is asked', (tester) async {
    await open(tester, ministry: _member);
    expect(find.textContaining('só para administradores'), findsOneWidget);
    expect(repo.queries, isEmpty);
  });

  testWidgets('switching ministry closes the report and the sheet', (
    tester,
  ) async {
    await open(tester);
    await tester.tap(find.text('Ana'));
    await tester.pumpAndSettle();
    expect(find.text('Histórico de escalas'), findsOneWidget);

    select(_other);
    await tester.pumpAndSettle();

    expect(find.text('abrir'), findsOneWidget);
    expect(find.byType(ReportsScreen), findsNothing);
    expect(find.text('Histórico de escalas'), findsNothing);
    expect(repo.queries.map((q) => q.ministryId).toSet(), {'min_1'});
    expect(tester.takeException(), isNull);
  });

  testWidgets('the sheet keeps the period and folds its history', (
    tester,
  ) async {
    await open(tester);
    await tester.tap(find.text('Ana'));
    await tester.pumpAndSettle();

    expect(repo.people.single, (
      ministryId: 'min_1',
      personId: 'u1',
      from: '2026-09-15',
      to: '2026-12-14',
    ));
    expect(find.text('Confirmação nas escalas'), findsOneWidget);
    expect(find.text('Escala: ✓ Confirmou'), findsOneWidget);
    expect(find.text('Ensaio: ✕ Recusou'), findsOneWidget);
    expect(find.text('Repasse/Som: —'), findsOneWidget);
    // On a phone the songs come after the history.
    expect(
      tester.getTopLeft(find.text('Músicas que tocou')).dy,
      greaterThan(tester.getTopLeft(find.text('Histórico de escalas')).dy),
    );

    await tester.tap(find.byKey(const ValueKey('report_history_toggle')));
    await tester.pumpAndSettle();
    expect(find.text('Escala: ✓ Confirmou'), findsNothing);
  });

  testWidgets('the sheet of someone without account has no rates', (
    tester,
  ) async {
    await open(tester);
    await tester.tap(find.text('Convidado'));
    await tester.pumpAndSettle();

    expect(find.text('Confirmação nas escalas'), findsNothing);
    expect(find.textContaining('não há taxas'), findsOneWidget);
    expect(find.textContaining('Escala: ✓'), findsNothing);
  });

  for (final (size, columns) in [
    (const Size(400, 2400), 0),
    (const Size(1280, 800), 1),
  ]) {
    testWidgets('width ${size.width}: report and sheet columns', (
      tester,
    ) async {
      await open(tester, size: size);
      final two = find.byKey(const ValueKey('report_two_columns'));
      expect(two, findsNWidgets(columns));
      expect(tester.takeException(), isNull);

      await tester.tap(find.text('Ana'));
      await tester.pumpAndSettle();
      expect(two, findsNWidgets(columns));
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('a small phone with large fonts does not overflow', (
    tester,
  ) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await open(tester, size: const Size(320, 3000));
    expect(tester.takeException(), isNull);
    await tester.tap(find.text('Ana'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });
}
