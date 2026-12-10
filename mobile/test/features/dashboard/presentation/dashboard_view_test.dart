import 'package:flutter/material.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/logging/app_logger.dart';
import 'package:louvaio_mobile/features/push_notifications/data/push_device_repository.dart';
import 'package:louvaio_mobile/features/push_notifications/services/push_notification_service.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/dashboard/data/dashboard_repository.dart';
import 'package:louvaio_mobile/features/dashboard/domain/announcement.dart';
import 'package:louvaio_mobile/features/dashboard/domain/dashboard_schedule_summary.dart';
import 'package:louvaio_mobile/features/dashboard/presentation/dashboard_view.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/members/data/members_repository.dart';
import 'package:louvaio_mobile/features/schedules/data/schedule_repository.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_member.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_role.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule_participant.dart';

class _NoDevices implements PushDeviceRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// A device that currently blocks notifications.
class _BlockedPush extends PushNotificationService {
  _BlockedPush()
      : super(
          pushDeviceRepo: _NoDevices(),
          logger: const AppLogger(isDebug: false),
        );

  @override
  Future<bool?> hasPermission() async => false;
  @override
  void setNotificationTapHandler(NotificationTapCallback handler) {}
}

class FakeDashboardRepo implements DashboardRepository {
  List<DashboardScheduleSummary> schedules = [];
  List<Announcement> announcements = [];
  Exception? schedulesError;
  Exception? announcementsError;

  @override
  Future<List<DashboardScheduleSummary>> getSchedules(String ministryId) async {
    if (schedulesError != null) throw schedulesError!;
    return schedules;
  }

  @override
  Future<List<Announcement>> getAnnouncements(String ministryId,
      {int limit = 20}) async {
    if (announcementsError != null) throw announcementsError!;
    return announcements;
  }

  Map<String, dynamic>? lastCreatedData;
  String? lastCreatedMinistryId;
  Announcement? createdToReturn;
  Exception? createError;

  @override
  Future<Announcement> createAnnouncement(
    String ministryId,
    Map<String, dynamic> data,
  ) async {
    lastCreatedMinistryId = ministryId;
    lastCreatedData = data;
    if (createError != null) throw createError!;
    return createdToReturn ??
        Announcement(
          id: 'ann_new',
          ministryId: ministryId,
          title: data['title'] as String? ?? '',
          content: data['content'] as String? ?? '',
          important: data['important'] as bool? ?? false,
        );
  }
}

class FakeScheduleRepo implements ScheduleRepository {
  bool requireConfirmation = true;
  bool failDetail = false;
  bool? answer;
  final confirmations = <(String, String, bool)>[];

  ScheduleDetail _detail(String ministryId, String scheduleId) =>
      ScheduleDetail(
        id: scheduleId,
        ministryId: ministryId,
        title: 'Culto de Domingo',
        date: '2099-10-24',
        time: '19:00',
        requireConfirmation: requireConfirmation,
        participants: [
          ScheduleParticipant(
            id: 'p1',
            userId: 'user_1',
            name: 'Henrique Teixeira',
            role: 'member',
            confirmed: answer,
          ),
        ],
        songs: const [
          ScheduleSong(id: 's1', title: 'Bondade de Deus', key: 'G', rawJson: {}),
        ],
        createdAt: '',
        updatedAt: '',
      );

  @override
  Future<ScheduleDetail> getScheduleDetail(
      String ministryId, String scheduleId) async {
    if (failDetail) throw Exception('offline');
    return _detail(ministryId, scheduleId);
  }

  @override
  Future<ScheduleDetail> confirmParticipation(
      String ministryId, String scheduleId, bool confirmed) async {
    confirmations.add((ministryId, scheduleId, confirmed));
    answer = confirmed;
    return _detail(ministryId, scheduleId);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeMembersRepo implements MembersRepository {
  @override
  Future<List<MinistryMember>> getMembers(String ministryId) async => const [];

  @override
  Future<List<MinistryRole>> getRoles(String ministryId) async => const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class FakeAuthRepo implements AuthRepository {
  @override
  Stream<User?> authStateChanges() => const Stream.empty();
  @override
  User? get currentFirebaseUser => null;
  @override
  Future<String?> getIdToken({bool forceRefresh = false}) async => 'fake-token';
  @override
  Future<AuthUser> getMe() async => const AuthUser(
        id: 'user_1',
        email: 'henrique@louvaio.com',
        name: 'Henrique Teixeira',
      );
  @override
  Future<UserCredential> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) =>
      throw UnimplementedError();
  @override
  Future<AuthUser> signUp({
    required String name,
    required String email,
    required String password,
  }) =>
      throw UnimplementedError();
  @override
  Future<void> signOut() async {}
}

void main() {
  const testMinistry = Ministry(
    id: 'min_test_1',
    name: 'Ministério Central',
    slug: 'ministerio-central',
    role: 'admin',
    ownerUserId: 'user_1',
  );

  const testUser = AuthUser(
    id: 'user_1',
    email: 'henrique@louvaio.com',
    name: 'Henrique Teixeira',
  );

  Widget createWidget({
    required FakeDashboardRepo repo,
    Ministry? ministry = testMinistry,
    bool hasMultiple = true,
    ValueChanged<int>? onNavigateToTab,
    Size size = const Size(400, 800),
    bool dark = false,
    FakeScheduleRepo? schedules,
    PushNotificationService? push,
  }) {
    final authRepo = FakeAuthRepo();
    final authNotifier = AuthNotifier(authRepo)
      ..state = const AuthState.authenticated(testUser);

    return ProviderScope(
      overrides: [
        appEnvironmentProvider.overrideWithValue(
          const AppEnvironment(
            env: AppEnv.development,
            apiBaseUrl: 'http://127.0.0.1:3000/api/v1',
          ),
        ),
        authRepositoryProvider.overrideWithValue(authRepo),
        authNotifierProvider.overrideWith((ref) => authNotifier),
        dashboardRepositoryProvider.overrideWithValue(repo),
        scheduleRepositoryProvider
            .overrideWithValue(schedules ?? FakeScheduleRepo()),
        membersRepositoryProvider.overrideWithValue(FakeMembersRepo()),
        if (push != null) pushNotificationServiceProvider.overrideWithValue(push),
      ],
      child: MaterialApp(
        theme: dark ? AppTheme.darkTheme : AppTheme.lightTheme,
        home: MediaQuery(
          data: MediaQueryData(size: size),
          child: Scaffold(
            body: DashboardView(
              selectedMinistry: ministry,
              hasMultipleMinistries: hasMultiple,
              onNavigateToTab: onNavigateToTab ?? (_) {},
            ),
          ),
        ),
      ),
    );
  }

  group('DashboardView Presentation', () {
    late FakeDashboardRepo repo;

    setUp(() {
      repo = FakeDashboardRepo();
    });

    testWidgets(
        'renders greeting, ministry banner and empty states when no data exists',
        (tester) async {
      await tester.pumpWidget(createWidget(repo: repo));
      await tester.pumpAndSettle();

      expect(find.textContaining(', Henrique'), findsOneWidget);
      expect(find.text('Ministério Central'), findsOneWidget);
      expect(find.text('MINISTÉRIO CENTRAL'), findsOneWidget);
      expect(find.text('ADMINISTRADOR'), findsOneWidget);
      expect(find.text('Nenhuma próxima escala agendada.'), findsOneWidget);
      expect(find.text('Nenhum aviso publicado no momento.'), findsOneWidget);
    });

    testWidgets('renders upcoming schedules and announcements correctly',
        (tester) async {
      // add() rolls over month and year; summing to `day` did not.
      final future = DateTime.now().add(const Duration(days: 2));
      final futureDateStr =
          '${future.year}-${future.month.toString().padLeft(2, '0')}-${future.day.toString().padLeft(2, '0')}';

      repo.schedules = [
        DashboardScheduleSummary(
          id: 'sch_1',
          ministryId: 'min_test_1',
          title: 'Culto de Domingo',
          date: futureDateStr,
          time: '19:00',
          participants: const [
            DashboardScheduleParticipant(
                id: 'p1', name: 'Ana', role: 'Vocal', confirmed: true),
          ],
        ),
      ];
      repo.announcements = [
        const Announcement(
          id: 'ann_1',
          ministryId: 'min_test_1',
          title: 'Ensaio Extra',
          content: 'Quinta-feira às 20h.',
          author: 'Pr. Marcos',
          important: true,
        ),
      ];

      await tester.pumpWidget(createWidget(repo: repo));
      await tester.pumpAndSettle();

      expect(find.text('Culto de Domingo'), findsOneWidget);
      expect(find.text('Ensaio Extra'), findsOneWidget);
      expect(find.text('Quinta-feira às 20h.'), findsOneWidget);
      expect(find.text('IMPORTANTE'), findsOneWidget);
      expect(find.text('Pr. Marcos'), findsOneWidget);
    });

    testWidgets('tap "Ver todas as escalas" navigates to tab index 1',
        (tester) async {
      int? navigatedIndex;

      await tester.pumpWidget(createWidget(
        repo: repo,
        onNavigateToTab: (idx) => navigatedIndex = idx,
      ));
      await tester.pumpAndSettle();

      final verTodasBtn = find.text('Ver todas as escalas');
      expect(verTodasBtn, findsOneWidget);

      await tester.tap(verTodasBtn);
      await tester.pumpAndSettle();

      expect(navigatedIndex, equals(1));
    });

    testWidgets(
        'renders error alert with retry for schedules when announcements succeed',
        (tester) async {
      repo.schedulesError = Exception('Falha de rede nas escalas.');
      repo.announcements = [
        const Announcement(
          id: 'ann_1',
          ministryId: 'min_test_1',
          title: 'Aviso Funciona',
          content: 'Avisos carregaram perfeitamente.',
        ),
      ];

      await tester.pumpWidget(createWidget(repo: repo));
      await tester.pumpAndSettle();

      // Schedules section shows error
      expect(find.textContaining('Não foi possível carregar as escalas'),
          findsOneWidget);
      expect(find.text('Tentar novamente'), findsOneWidget);

      // Announcements section rendered successfully
      expect(find.text('Aviso Funciona'), findsOneWidget);
    });

    testWidgets(
        'renders responsive side-by-side layout on tablet width (>= 600dp)',
        (tester) async {
      tester.view.physicalSize = const Size(1200, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      repo.announcements = [
        const Announcement(
            id: 'a1',
            ministryId: 'min_test_1',
            title: 'Aviso Tablet',
            content: 'Conteúdo'),
      ];

      // Tablet size (1200 x 800)
      await tester.pumpWidget(createWidget(
        repo: repo,
        size: const Size(1200, 800),
      ));
      await tester.pumpAndSettle();

      expect(find.text('Aviso da liderança'), findsOneWidget);
      expect(find.text('Aviso Tablet'), findsOneWidget);
    });

    testWidgets('production UI contains NO raw UID or technical API URLs',
        (tester) async {
      await tester.pumpWidget(createWidget(repo: repo));
      await tester.pumpAndSettle();

      expect(find.textContaining('XnpmlGGY6PZCRT90U0hYlLrEwjf2'), findsNothing);
      expect(find.textContaining('http://'), findsNothing);
      expect(find.textContaining('https://'), findsNothing);
    });

    testWidgets('shows "Novo Aviso" button for admin role, hides for member role',
        (tester) async {
      // 1. Admin role -> button visible
      await tester.pumpWidget(createWidget(
        repo: repo,
        ministry: const Ministry(
          id: 'min_test_1',
          name: 'Ministério Admin',
          slug: 'min-admin',
          role: 'admin',
          ownerUserId: 'user_1',
        ),
      ));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('create_announcement_button')),
          findsOneWidget);
      expect(find.text('Novo Aviso'), findsOneWidget);

      // 2. Member role -> button hidden
      await tester.pumpWidget(createWidget(
        repo: repo,
        ministry: const Ministry(
          id: 'min_test_2',
          name: 'Ministério Membro',
          slug: 'min-membro',
          role: 'member',
          ownerUserId: 'user_other',
        ),
      ));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('create_announcement_button')),
          findsNothing);
    });

    testWidgets('admin can tap "Novo Aviso", fill form and publish announcement',
        (tester) async {
      await tester.pumpWidget(createWidget(
        repo: repo,
        ministry: testMinistry,
      ));
      await tester.pumpAndSettle();

      // Tap Novo Aviso
      final btn = find.byKey(const Key('create_announcement_button'));
      expect(btn, findsOneWidget);
      await tester.tap(btn);
      await tester.pumpAndSettle();

      // Dialog is open
      expect(find.text('Novo Comunicado'), findsOneWidget);
      expect(find.text('Publicar'), findsOneWidget);

      // Fill title and content
      await tester.enterText(
        find.byKey(const ValueKey('announcement_title_input')),
        'Reunião de Alinhamento',
      );
      await tester.enterText(
        find.byKey(const ValueKey('announcement_content_input')),
        'Domingo após o culto no auditório menor.',
      );

      // Toggle important switch
      await tester.tap(find.byKey(const ValueKey('announcement_important_switch')));
      await tester.pumpAndSettle();

      // Submit
      await tester.tap(find.text('Publicar'));
      await tester.pumpAndSettle();

      // Dialog should close
      expect(find.text('Novo Comunicado'), findsNothing);

      // Success message shown
      expect(find.textContaining('publicado com sucesso'), findsOneWidget);

      // Backend was called with expected data
      expect(repo.lastCreatedMinistryId, equals('min_test_1'));
      expect(repo.lastCreatedData?['title'], equals('Reunião de Alinhamento'));
      expect(repo.lastCreatedData?['content'],
          equals('Domingo após o culto no auditório menor.'));
      expect(repo.lastCreatedData?['important'], isTrue);

      // Announcement is visible on dashboard
      expect(find.text('Reunião de Alinhamento'), findsOneWidget);
    });

    testWidgets(
        'renders long ministry name, admin role badge, and cards without overflow at 320px, 360px, and 393px widths with 1.3x text scale',
        (tester) async {
      const longMinistry = Ministry(
        id: 'min_long',
        name:
            'Ministério de Louvor e Adoração Congregacional da Igreja Batista Central',
        slug: 'ministerio-longo',
        role: 'admin',
        ownerUserId: 'user_1',
      );

      repo.schedules = [
        const DashboardScheduleSummary(
          id: 'sch_long',
          ministryId: 'min_long',
          title: 'Culto Especial de Celebração e Santa Ceia do Senhor',
          date: '2099-10-24',
          time: '19:30',
          participants: [
            DashboardScheduleParticipant(
                id: 'p1', name: 'Henrique', role: 'Ministro', confirmed: true),
          ],
        ),
      ];
      repo.announcements = [
        const Announcement(
          id: 'ann_long',
          ministryId: 'min_long',
          title: 'Comunicado Importante de Ensaio Geral e Passagem de Som',
          content: 'Todos devem chegar no horário combinado.',
          author: 'Coordenação Musical',
          important: true,
        ),
      ];

      for (final width in [320.0, 360.0, 393.0]) {
        tester.view.physicalSize = Size(width, 800);
        tester.view.devicePixelRatio = 1.0;

        await tester.pumpWidget(
          MediaQuery(
            data: MediaQueryData(
              size: Size(width, 800),
              textScaler: width == 320.0
                  ? const TextScaler.linear(1.3)
                  : TextScaler.noScaling,
            ),
            child: createWidget(
              repo: repo,
              ministry: longMinistry,
              hasMultiple: true,
              size: Size(width, 800),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull,
            reason: 'No overflow on DashboardView at ${width}px');
      }

      addTearDown(tester.view.resetPhysicalSize);
    });
    DashboardScheduleSummary nextSchedule({String userId = 'user_1'}) =>
        DashboardScheduleSummary(
          id: 'sch_next',
          ministryId: 'min_test_1',
          title: 'Culto de Domingo',
          date: '2099-10-24',
          participants: [
            DashboardScheduleParticipant(
              id: 'p1',
              userId: userId,
              name: 'Pessoa',
              role: 'Violão',
            ),
          ],
          songsCount: 1,
        );

    testWidgets('próxima escala: confirma presença e mostra o repertório',
        (tester) async {
      tester.view.physicalSize = const Size(400, 1400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      repo.schedules = [nextSchedule()];
      final schedules = FakeScheduleRepo();

      await tester.pumpWidget(createWidget(repo: repo, schedules: schedules));
      await tester.pumpAndSettle();

      expect(find.text('SUA PRÓXIMA ESCALA'), findsOneWidget);
      expect(find.text('Repertório do culto'), findsOneWidget);
      expect(find.text('Bondade de Deus'), findsOneWidget);
      expect(find.text('com multitrack'), findsNothing);

      await tester.tap(find.text('Confirmar presença'));
      await tester.pumpAndSettle();

      expect(schedules.confirmations, [('min_test_1', 'sch_next', true)]);
      expect(find.text('Presença confirmada'), findsOneWidget);
    });

    testWidgets('confirmar pelo Início também convida a ativar as notificações',
        (tester) async {
      tester.view.physicalSize = const Size(400, 1400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      repo.schedules = [nextSchedule()];

      await tester.pumpWidget(createWidget(repo: repo, push: _BlockedPush()));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirmar presença'));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('push_invite_accept')), findsOneWidget);
    });

    testWidgets('próxima escala sem o usuário ou sem pedido de confirmação '
        'não oferece resposta', (tester) async {
      repo.schedules = [nextSchedule()];
      await tester.pumpWidget(createWidget(
        repo: repo,
        schedules: FakeScheduleRepo()..requireConfirmation = false,
      ));
      await tester.pumpAndSettle();
      expect(find.text('Confirmar presença'), findsNothing);
      expect(find.text('Não poderei'), findsNothing);
    });

    testWidgets('falha no detalhe da próxima escala avisa e tenta de novo',
        (tester) async {
      tester.view.physicalSize = const Size(400, 1400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      repo.schedules = [nextSchedule()];
      final schedules = FakeScheduleRepo()..failDetail = true;

      await tester.pumpWidget(createWidget(repo: repo, schedules: schedules));
      await tester.pumpAndSettle();
      expect(
        find.text('Não foi possível carregar os detalhes da escala.'),
        findsOneWidget,
      );

      schedules.failDetail = false;
      await tester.tap(find.text('Tentar novamente'));
      await tester.pumpAndSettle();
      expect(find.text('Confirmar presença'), findsOneWidget);
    });

    for (final dark in [false, true]) {
      for (final size in [
        const Size(390, 844),
        const Size(800, 1280),
        const Size(1333, 800),
      ]) {
        testWidgets('dashboard real layout $size dark=$dark', (tester) async {
          tester.view.physicalSize = size;
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.resetPhysicalSize);
          addTearDown(tester.view.resetDevicePixelRatio);
          await tester.pumpWidget(
            createWidget(repo: FakeDashboardRepo(), size: size, dark: dark),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          expect(find.textContaining('Henrique'), findsWidgets);
          expect(
            find.byKey(const ValueKey('dashboard_members_button')),
            findsOneWidget,
          );
          expect(
            find.byKey(const ValueKey('dashboard_liturgies_button')),
            findsNothing,
          );
        });
      }
    }
  });
}
