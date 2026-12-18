import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart' as fb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/ministry_context/data/ministry_repository.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/features/schedules/data/schedule_repository.dart';
import 'package:louvaio_mobile/features/schedules/domain/prep_event.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule_participant.dart';
import 'package:louvaio_mobile/features/schedules/presentation/controllers/schedule_detail_controller.dart';
import 'package:louvaio_mobile/features/schedules/presentation/views/schedule_detail_view.dart';

/// Detail repository with the preparation-event capability.
class _PrepRepo implements ScheduleRepository, SchedulePrepEventsCapable {
  late ScheduleDetail detail;
  final List<({String type, bool confirmed, String date, String time})>
      answers = [];
  List<PrepEventDraft>? saved;
  AppFailure? answerError;
  Completer<void>? answerGate;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<ScheduleDetail> getScheduleDetail(String m, String s) async => detail;

  @override
  Future<ScheduleDetail> confirmParticipation(
      String m, String s, bool confirmed) async {
    detail = _copy(participants: [
      for (final p in detail.participants)
        p.id == 'p1'
            ? ScheduleParticipant(
                id: p.id,
                userId: p.userId,
                name: p.name,
                role: p.role,
                confirmed: confirmed)
            : p,
    ]);
    return detail;
  }

  @override
  Future<ScheduleDetail> answerPrepEvent(
      String m, String s, PrepEvent event, bool confirmed) async {
    answers.add((
      type: event.type.wire,
      confirmed: confirmed,
      date: event.date,
      time: event.time,
    ));
    if (answerGate != null) await answerGate!.future;
    if (answerError != null) throw answerError!;
    detail = _copy(prepEvents: [
      for (final e in detail.prepEvents)
        e.type == event.type
            ? PrepEvent(
                type: e.type,
                date: e.date,
                time: e.time,
                location: e.location,
                responses: {
                  ...e.responses,
                  'p1': confirmed ? PrepAnswer.confirmed : PrepAnswer.declined,
                },
              )
            : e,
    ]);
    return detail;
  }

  @override
  Future<ScheduleDetail> savePrepEvents(
      String m, String s, List<PrepEventDraft> events) async {
    saved = events;
    detail = _copy(prepEvents: [
      for (final d in events)
        PrepEvent(
            type: d.type, date: d.date, time: d.time, location: d.location),
    ]);
    return detail;
  }

  ScheduleDetail _copy({
    List<ScheduleParticipant>? participants,
    List<PrepEvent>? prepEvents,
  }) =>
      ScheduleDetail(
        id: detail.id,
        ministryId: detail.ministryId,
        title: detail.title,
        date: detail.date,
        time: detail.time,
        participants: participants ?? detail.participants,
        prepEvents: prepEvents ?? detail.prepEvents,
        updatedAt: DateTime.now().microsecondsSinceEpoch.toString(),
      );

  @override
  Future<List<ScheduleSummary>> listSchedules(String ministryId) async => [];
}

class _MinistryRepo implements MinistryRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<List<Ministry>> getMyMinistries() async => [];
}

class _Prefs implements PreferencesStorage {
  @override
  Future<void> clear() async {}
  @override
  String? getSelectedMinistryId() => null;
  @override
  String? getThemeMode() => null;
  @override
  Future<void> setSelectedMinistryId(String? ministryId) async {}
  @override
  Future<void> setThemeMode(String? themeMode) async {}
}

class _Ctx extends MinistryContextNotifier {
  _Ctx(String role)
      : super(repository: _MinistryRepo(), preferencesStorage: _Prefs()) {
    final ministry = Ministry(id: 'min_1', name: 'Min 1', role: role);
    state = MinistryContextState(
      status: MinistryBootstrapStatus.ready,
      selectedMinistry: ministry,
      availableMinistries: [ministry],
    );
  }
}

class _AuthRepo implements AuthRepository {
  @override
  Stream<fb.User?> authStateChanges() => const Stream.empty();
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Auth extends AuthNotifier {
  _Auth() : super(_AuthRepo()) {
    state = const AuthState.authenticated(
        AuthUser(id: 'user_1', email: 't@example.com', name: 'Membro Teste'));
  }
}

const _future = '2099-10-02';

PrepEvent _event(PrepEventType type,
        {String date = _future,
        String time = '19:00',
        String location = 'Sala 2',
        Map<String, PrepAnswer> responses = const {}}) =>
    PrepEvent(
        type: type,
        date: date,
        time: time,
        location: location,
        responses: responses);

ScheduleDetail _schedule({
  bool? confirmed,
  List<PrepEvent> events = const [],
}) =>
    ScheduleDetail(
      id: 'sch_1',
      ministryId: 'min_1',
      title: 'Culto de Domingo',
      date: '2099-10-04',
      time: '19:30',
      requireConfirmation: true,
      participants: [
        ScheduleParticipant(
            id: 'p1',
            userId: 'user_1',
            name: 'Membro Teste',
            role: 'Vocal',
            confirmed: confirmed),
        const ScheduleParticipant(
            id: 'p2', name: 'Ana Teclado', role: 'Teclado', confirmed: true),
      ],
      prepEvents: events,
    );

void main() {
  late _PrepRepo repo;

  Widget subject({String role = 'member'}) => ProviderScope(
        overrides: [
          authNotifierProvider.overrideWith((ref) => _Auth()),
          appEnvironmentProvider.overrideWithValue(const AppEnvironment(
              env: AppEnv.development,
              apiBaseUrl: 'http://localhost:3000/api/v1')),
          preferencesStorageProvider.overrideWithValue(_Prefs()),
          ministryRepositoryProvider.overrideWithValue(_MinistryRepo()),
          scheduleRepositoryProvider.overrideWithValue(repo),
          scheduleDetailNotifierProvider.overrideWith(
              (ref) => ScheduleDetailNotifier(repository: repo)),
          commentsNotifierProvider
              .overrideWith((ref) => CommentsNotifier(repository: repo)),
          ministryContextNotifierProvider.overrideWith((ref) => _Ctx(role)),
        ],
        child: MaterialApp(
          theme: AppTheme.lightTheme,
          home: const ScheduleDetailView(
              ministryId: 'min_1', scheduleId: 'sch_1'),
        ),
      );

  Future<void> pump(
    WidgetTester tester, {
    String role = 'member',
    Size size = const Size(1024, 2400),
  }) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(subject(role: role));
    await tester.pumpAndSettle();
  }

  setUp(() => repo = _PrepRepo());

  group('PrepEvent parsing and rules', () {
    test('parses type, answers and drops unknown or malformed events', () {
      final events = PrepEvent.parseList([
        {
          'type': 'run_through',
          'date': '2099-10-02',
          'time': '19:00',
          'location': ' Sala ',
          'responses': {
            'p1': {'status': 'confirmed'},
            'p2': {'status': 'declined'},
            'p3': {'status': 'weird'},
          },
        },
        {'type': 'party', 'date': '2099-10-02', 'time': '19:00'},
        {'type': 'rehearsal', 'date': 3, 'time': '19:00'},
        'nope',
      ]);
      expect(events, hasLength(1));
      expect(events.single.type, PrepEventType.runThrough);
      expect(events.single.location, 'Sala');
      expect(events.single.responses,
          {'p1': PrepAnswer.confirmed, 'p2': PrepAnswer.declined});
      expect(PrepEvent.parseList(null), isEmpty);
    });

    test('shortDay, isPast and pending only for a confirmed participant', () {
      final upcoming = _event(PrepEventType.rehearsal, date: '2026-12-12');
      expect(upcoming.shortDay, 'Sáb, 12/12');
      final now = DateTime(2026, 12, 12, 19, 30);
      expect(upcoming.isPast(now), isTrue);
      expect(upcoming.isPast(DateTime(2026, 12, 12, 18)), isFalse);

      const confirmed = ScheduleParticipant(
          id: 'p1', name: 'A', role: 'x', confirmed: true);
      const unconfirmed = ScheduleParticipant(id: 'p1', name: 'A', role: 'x');
      final events = [
        _event(PrepEventType.rehearsal),
        _event(PrepEventType.runThrough, date: '2020-01-01'),
        _event(PrepEventType.alignment,
            responses: {'p1': PrepAnswer.declined}),
      ];
      expect(pendingPrepEvents(events, confirmed).map((e) => e.type),
          [PrepEventType.rehearsal]);
      expect(pendingPrepEvents(events, unconfirmed), isEmpty);
      expect(pendingPrepEvents(events, null), isEmpty);
    });

    test('ScheduleDetail.fromJson reads prep_events', () {
      final json = <String, dynamic>{
        'id': 's',
        'prep_events': [
          {'type': 'alignment', 'date': '2099-01-01', 'time': '08:00'},
        ],
      };
      final bare = <String, dynamic>{'id': 's'};
      expect(ScheduleDetail.fromJson(json).prepEvents.single.type,
          PrepEventType.alignment);
      expect(ScheduleDetail.fromJson(bare).prepEvents, isEmpty);
    });
  });

  group('ScheduleDetailNotifier prep requests', () {
    test('a reload during an answer neither drops it nor sticks busy',
        () async {
      repo.detail =
          _schedule(confirmed: true, events: [_event(PrepEventType.rehearsal)]);
      repo.answerGate = Completer<void>();
      final notifier = ScheduleDetailNotifier(repository: repo);
      await notifier.load('min_1', 'sch_1');

      final answer = notifier.answerPrepEvent(
          'min_1', 'sch_1', repo.detail.prepEvents.single, true);
      await Future<void>.delayed(Duration.zero);
      expect(notifier.state.isPrepBusy, isTrue);
      // Double tap while in flight is ignored.
      expect(
          await notifier.answerPrepEvent(
              'min_1', 'sch_1', repo.detail.prepEvents.single, false),
          isFalse);

      await notifier.load('min_1', 'sch_1');
      repo.answerGate!.complete();

      expect(await answer, isTrue);
      expect(notifier.state.isPrepBusy, isFalse);
      expect(repo.answers, hasLength(1));
      expect(notifier.state.schedule!.prepEvents.single.responses['p1'],
          PrepAnswer.confirmed);
    });

    test('a refusal without a confirmed schedule keeps the server message',
        () async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      repo.answerError = const AppFailure(
          message: 'Confirme a escala antes de responder.',
          statusCode: 409,
          code: 'SCHEDULE_NOT_CONFIRMED');
      final notifier = ScheduleDetailNotifier(repository: repo);
      await notifier.load('min_1', 'sch_1');

      expect(
          await notifier.answerPrepEvent(
              'min_1', 'sch_1', repo.detail.prepEvents.single, true),
          isFalse);
      expect(notifier.state.prepError, 'Confirme a escala antes de responder.');
      expect(notifier.state.isPrepBusy, isFalse);
    });
  });

  group('Prep section: minimize', () {
    final answered = {'p1': PrepAnswer.confirmed};

    testWidgets('open by default with a pending event; closes to a summary',
        (tester) async {
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal),
        _event(PrepEventType.runThrough, responses: answered),
      ]);
      await pump(tester);

      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsOneWidget);
      expect(find.byKey(const ValueKey('prep_summary')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('prep_toggle')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsNothing);
      expect(find.text('2 eventos · 1 pendente'), findsOneWidget);
    });

    testWidgets('closed by default when everything is answered',
        (tester) async {
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal, responses: answered),
        _event(PrepEventType.runThrough, responses: answered),
        _event(PrepEventType.alignment, responses: answered),
      ]);
      await pump(tester);

      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsNothing);
      expect(find.text('3 eventos · tudo confirmado'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('prep_toggle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsOneWidget);
      expect(find.byKey(const ValueKey('prep_summary')), findsNothing);
    });

    testWidgets('a declined answer reads "sem pendências", not confirmed',
        (tester) async {
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal,
            responses: {'p1': PrepAnswer.declined}),
      ]);
      await pump(tester);

      expect(find.text('1 evento · sem pendências'), findsOneWidget);
    });

    testWidgets('unconfirmed schedule: closed, summary asks to confirm',
        (tester) async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);

      expect(find.text('1 evento · confirme a escala para responder'),
          findsOneWidget);
    });

    testWidgets('answering the last pending event keeps it open',
        (tester) async {
      repo.detail =
          _schedule(confirmed: true, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);

      await tester.tap(find.byKey(const ValueKey('prep_going_rehearsal')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsOneWidget);
    });

    testWidgets('confirming the schedule opens a closed section',
        (tester) async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);
      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsNothing);

      await tester.tap(find.text('Confirmar'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('prep_pending_skip')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_going_rehearsal')), findsOneWidget);
    });

    testWidgets('a manual choice is not overridden', (tester) async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);
      // Member opens it, then closes it again before confirming.
      await tester.tap(find.byKey(const ValueKey('prep_toggle')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('prep_toggle')));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Confirmar'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('prep_pending_skip')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsNothing);
      expect(find.text('1 evento · 1 pendente'), findsOneWidget);
    });

    testWidgets('accessible: button with state, label and a 48 dp target',
        (tester) async {
      final handle = tester.ensureSemantics();
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal, responses: answered),
      ]);
      await pump(tester);

      final toggle = find.byKey(const ValueKey('prep_toggle'));
      expect(tester.getSize(toggle).height, greaterThanOrEqualTo(48));
      expect(
        tester.getSemantics(toggle),
        matchesSemantics(
          label: 'Preparação, 1 evento · tudo confirmado',
          hint: 'Toque para expandir',
          isButton: true,
          hasTapAction: true,
          hasExpandedState: true,
          isExpanded: false,
        ),
      );

      await tester.tap(toggle);
      await tester.pumpAndSettle();
      expect(
        tester.getSemantics(toggle),
        matchesSemantics(
          label: 'Preparação, 1 evento · tudo confirmado',
          hint: 'Toque para minimizar',
          isButton: true,
          hasTapAction: true,
          hasExpandedState: true,
          isExpanded: true,
        ),
      );
      handle.dispose();
    });
  });

  group('Schedule detail layout by width', () {
    final songs = [
      const ScheduleSong(id: 's1', title: 'Bondade de Deus'),
    ];

    ScheduleDetail wideSchedule() {
      final base = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal),
      ]);
      return ScheduleDetail(
        id: base.id,
        ministryId: base.ministryId,
        title: base.title,
        date: base.date,
        time: base.time,
        notes: 'Chegar cedo.',
        participants: base.participants,
        prepEvents: base.prepEvents,
        songs: songs,
      );
    }

    Future<void> expectColumns(
        WidgetTester tester, Size size, bool twoColumns) async {
      repo.detail = wideSchedule();
      await pump(tester, size: size);
      expect(find.byKey(const ValueKey('schedule_details_two_columns')),
          twoColumns ? findsOneWidget : findsNothing);
      expect(find.byKey(const ValueKey('schedule_details_one_column')),
          twoColumns ? findsNothing : findsOneWidget);
    }

    testWidgets('narrow (phone): one column in reading order', (tester) async {
      await expectColumns(tester, const Size(600, 3000), false);

      double top(String key) =>
          tester.getTopLeft(find.byKey(ValueKey(key))).dy;
      expect(top('prep_events_section'),
          lessThan(top('schedule_details_songs_card')));
      expect(top('schedule_details_songs_card'),
          lessThan(top('schedule_details_confirmed_card')));
      expect(top('schedule_details_confirmed_card'),
          lessThan(top('schedule_details_order_summary_card')));
    });

    testWidgets('wide (tablet landscape): two columns, left reads first',
        (tester) async {
      await expectColumns(tester, const Size(1280, 2400), true);

      Offset at(String key) => tester.getTopLeft(find.byKey(ValueKey(key)));
      final left = find.byKey(const ValueKey('schedule_details_column_left'));
      final right = find.byKey(const ValueKey('schedule_details_column_right'));
      // Left: preparation, songs, team. Right: roteiro (and the rest).
      for (final key in [
        'prep_events_section',
        'schedule_details_songs_card',
        'schedule_details_confirmed_card',
      ]) {
        expect(find.descendant(of: left, matching: find.byKey(ValueKey(key))),
            findsOneWidget,
            reason: key);
      }
      expect(
          find.descendant(
              of: right,
              matching: find.byKey(
                  const ValueKey('schedule_details_order_summary_card'))),
          findsOneWidget);
      expect(at('schedule_details_confirmed_card').dx,
          lessThan(at('schedule_details_order_summary_card').dx));
      // Same order inside the left column.
      expect(at('prep_events_section').dy,
          lessThan(at('schedule_details_songs_card').dy));
      expect(at('schedule_details_songs_card').dy,
          lessThan(at('schedule_details_confirmed_card').dy));
    });

    testWidgets('the width decides: 839 dp is one column, 840 dp is two',
        (tester) async {
      await expectColumns(tester, const Size(839, 3000), false);
      await expectColumns(tester, const Size(840, 3000), true);
    });

    testWidgets('portrait orientation with a wide width still gets two columns',
        (tester) async {
      await expectColumns(tester, const Size(900, 1600), true);
    });

    testWidgets('no overflow in two columns with the section closed',
        (tester) async {
      repo.detail = ScheduleDetail(
        id: 'sch_1',
        ministryId: 'min_1',
        title: 'Culto',
        date: '2099-10-04',
        participants: _schedule(confirmed: true).participants,
        prepEvents: [
          _event(PrepEventType.rehearsal, responses: {'p1': PrepAnswer.confirmed}),
        ],
      );
      await pump(tester, size: const Size(1280, 2400));

      expect(find.byKey(const ValueKey('prep_summary')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('Prep events on the schedule detail', () {
    testWidgets('shows compact rows and highlights pending ones',
        (tester) async {
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal),
        _event(PrepEventType.runThrough, responses: {'p1': PrepAnswer.confirmed}),
      ]);
      await pump(tester);

      expect(find.byKey(const ValueKey('prep_events_section')), findsOneWidget);
      expect(find.text('Ensaio'), findsOneWidget);
      expect(find.text('Repasse / Passagem de som'), findsOneWidget);
      expect(find.text('Sex, 02/10 · 19:00 · Sala 2'), findsNWidgets(2));
      expect(find.byKey(const ValueKey('prep_going_rehearsal')), findsOneWidget);

      Color? rowColor(String type) {
        final box = tester.widget<DecoratedBox>(find
            .descendant(
              of: find.byKey(ValueKey('prep_row_$type')),
              matching: find.byType(DecoratedBox),
            )
            .first);
        return (box.decoration as BoxDecoration).color;
      }

      expect(rowColor('rehearsal'), isNotNull);
      expect(rowColor('run_through'), isNull);
    });

    testWidgets('a past event reads "Sem resposta" and has no buttons',
        (tester) async {
      repo.detail = _schedule(
          confirmed: true,
          events: [_event(PrepEventType.rehearsal, date: '2020-03-01')]);
      await pump(tester);
      // Nothing to answer: closed by default.
      await tester.tap(find.byKey(const ValueKey('prep_toggle')));
      await tester.pumpAndSettle();

      expect(find.text('Sem resposta'), findsOneWidget);
      expect(find.byKey(const ValueKey('prep_going_rehearsal')), findsNothing);
    });

    testWidgets('without confirming the schedule there is no answer yet',
        (tester) async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);
      await tester.tap(find.byKey(const ValueKey('prep_toggle')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_confirm_first')), findsOneWidget);
      expect(find.byKey(const ValueKey('prep_going_rehearsal')), findsNothing);
    });

    testWidgets('Vou sends the date and time the member saw', (tester) async {
      repo.detail =
          _schedule(confirmed: true, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);

      await tester.tap(find.byKey(const ValueKey('prep_going_rehearsal')));
      await tester.pumpAndSettle();

      expect(repo.answers.single,
          (type: 'rehearsal', confirmed: true, date: _future, time: '19:00'));
      // Answered: stays chosen, no longer highlighted.
      expect(find.byKey(const ValueKey('prep_going_rehearsal')), findsOneWidget);
    });

    testWidgets('shows the server message when the answer is refused',
        (tester) async {
      repo.detail =
          _schedule(confirmed: true, events: [_event(PrepEventType.rehearsal)]);
      repo.answerError = const AppFailure(
          message: 'Não é possível alterar a confirmação de um evento que já passou.',
          statusCode: 400);
      await pump(tester);

      await tester.tap(find.byKey(const ValueKey('prep_not_going_rehearsal')));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_error')), findsOneWidget);
      expect(find.textContaining('já passou'), findsOneWidget);
    });

    testWidgets('after confirming the schedule, asks the pending events',
        (tester) async {
      repo.detail = _schedule(confirmed: null, events: [
        _event(PrepEventType.rehearsal),
        _event(PrepEventType.alignment, time: '10:00'),
      ]);
      await pump(tester);

      await tester.tap(find.text('Confirmar'));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_pending_sheet')), findsOneWidget);
      expect(find.byKey(const ValueKey('prep_pending_rehearsal')), findsOneWidget);

      await tester.tap(find.descendant(
          of: find.byKey(const ValueKey('prep_pending_rehearsal')),
          matching: find.byKey(const ValueKey('prep_going_rehearsal'))));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('prep_pending_rehearsal')), findsNothing);
      expect(find.byKey(const ValueKey('prep_pending_alignment')), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('prep_pending_skip')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('prep_pending_sheet')), findsNothing);
      // Skipped one stays highlighted in the detail (buttons still there).
      expect(find.byKey(const ValueKey('prep_going_alignment')), findsOneWidget);
    });

    testWidgets('the sheet closes once everything is answered',
        (tester) async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);

      await tester.tap(find.text('Confirmar'));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(
          of: find.byKey(const ValueKey('prep_pending_rehearsal')),
          matching: find.byKey(const ValueKey('prep_not_going_rehearsal'))));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_pending_sheet')), findsNothing);
      expect(repo.answers.single.confirmed, isFalse);
    });

    testWidgets('opening an already confirmed schedule does not ask',
        (tester) async {
      repo.detail =
          _schedule(confirmed: true, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);

      expect(find.byKey(const ValueKey('prep_pending_sheet')), findsNothing);
    });

    testWidgets('declining the schedule does not ask either', (tester) async {
      repo.detail =
          _schedule(confirmed: null, events: [_event(PrepEventType.rehearsal)]);
      await pump(tester);

      await tester.tap(find.widgetWithText(OutlinedButton, 'Não vou').first);
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('prep_pending_sheet')), findsNothing);
    });

    testWidgets('a member cannot edit; with no events nothing is shown',
        (tester) async {
      repo.detail = _schedule(confirmed: true);
      await pump(tester);

      expect(find.byKey(const ValueKey('prep_events_section')), findsNothing);
      expect(find.byKey(const ValueKey('prep_edit_button')), findsNothing);
    });

    testWidgets('an admin removes an event: the list is sent without it',
        (tester) async {
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal),
        _event(PrepEventType.runThrough, location: ''),
      ]);
      await pump(tester, role: 'admin');

      await tester.tap(find.byKey(const ValueKey('prep_edit_button')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('prep_toggle_rehearsal')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('prep_save_button')));
      await tester.pumpAndSettle();

      expect(repo.saved!.map((e) => e.type), [PrepEventType.runThrough]);
      expect(repo.saved!.single.toJson(), {
        'type': 'run_through',
        'date': _future,
        'time': '19:00',
        'location': '',
      });
      expect(find.byKey(const ValueKey('prep_editor_sheet')), findsNothing);
      expect(find.byKey(const ValueKey('prep_row_rehearsal')), findsNothing);
    });

    testWidgets('an admin adds an event with the schedule date and 19:00',
        (tester) async {
      repo.detail = _schedule(confirmed: true);
      await pump(tester, role: 'admin');

      await tester.tap(find.byKey(const ValueKey('prep_edit_button')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('prep_toggle_alignment')));
      await tester.pumpAndSettle();
      await tester.enterText(
          find.byKey(const ValueKey('prep_location_alignment')), ' Igreja ');
      await tester.tap(find.byKey(const ValueKey('prep_save_button')));
      await tester.pumpAndSettle();

      expect(repo.saved!.single.toJson(), {
        'type': 'alignment',
        'date': '2099-10-04',
        'time': '19:00',
        'location': 'Igreja',
      });
    });

    testWidgets('an admin sees how many are going', (tester) async {
      repo.detail = _schedule(confirmed: true, events: [
        _event(PrepEventType.rehearsal, responses: {'p2': PrepAnswer.confirmed}),
      ]);
      await pump(tester, role: 'admin');

      expect(find.text('1 vão · 0 não vão · 1 pendentes'), findsOneWidget);
    });

    testWidgets('a rescheduled-event 409 reloads and shows the message',
        (tester) async {
      repo.detail =
          _schedule(confirmed: true, events: [_event(PrepEventType.rehearsal)]);
      repo.answerError = const AppFailure(
          message: 'O evento mudou de data ou horário.',
          statusCode: 409,
          code: 'PREP_EVENT_CHANGED');
      await pump(tester);

      await tester.tap(find.byKey(const ValueKey('prep_going_rehearsal')));
      await tester.pumpAndSettle();

      expect(find.textContaining('O evento mudou'), findsOneWidget);
    });
  });
}
