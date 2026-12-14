import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mocktail/mocktail.dart';
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/shell/app_shell.dart';
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/ministry_context/data/ministry_repository.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/features/dashboard/data/dashboard_repository.dart';
import 'package:louvaio_mobile/features/dashboard/domain/announcement.dart';
import 'package:louvaio_mobile/features/dashboard/domain/dashboard_schedule_summary.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/ministry_empty_screen.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/ministry_selector_screen.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/widgets/create_ministry_sheet.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/widgets/join_ministry_sheet.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/widgets/ministry_switcher_sheet.dart';
import 'package:louvaio_mobile/features/schedules/data/schedule_repository.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_member.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_role.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule.dart';
import 'package:louvaio_mobile/features/schedules/domain/schedule_comment.dart';
import 'package:louvaio_mobile/features/repertoire/data/repertoire_repository.dart';
import 'package:louvaio_mobile/features/repertoire/domain/artist.dart';
import 'package:louvaio_mobile/features/repertoire/domain/classification.dart';
import 'package:louvaio_mobile/features/repertoire/domain/paginated_songs.dart';
import 'package:louvaio_mobile/features/repertoire/domain/song_detail.dart';
import 'package:louvaio_mobile/features/repertoire/domain/song_form_data.dart';
import 'package:louvaio_mobile/features/repertoire/presentation/views/repertoire_view.dart';

class MockAuthRepository extends Mock implements AuthRepository {}

class MockMinistryRepository extends Mock implements MinistryRepository {}

class MockPreferencesStorage extends Mock implements PreferencesStorage {}

class FakeDashboardRepo implements DashboardRepository {
  @override
  Future<List<DashboardScheduleSummary>> getSchedules(
          String ministryId) async =>
      [];

  @override
  Future<List<Announcement>> getAnnouncements(String ministryId,
          {int limit = 20}) async =>
      [];

  @override
  Future<Announcement> createAnnouncement(
    String ministryId,
    Map<String, dynamic> data,
  ) async {
    return Announcement(
      id: 'ann_new',
      ministryId: ministryId,
      title: data['title'] as String? ?? '',
      content: data['content'] as String? ?? '',
      important: data['important'] as bool? ?? false,
    );
  }
}

/// Answers with data that names its ministry, to catch leftovers after a switch.
class PerMinistryDashboardRepo extends FakeDashboardRepo {
  @override
  Future<List<Announcement>> getAnnouncements(String ministryId,
          {int limit = 20}) async =>
      [
        Announcement(
          id: 'ann_$ministryId',
          ministryId: ministryId,
          title: 'Aviso de $ministryId',
          content: 'conteúdo',
          important: false,
        ),
      ];
}

class FakeScheduleRepo implements ScheduleRepository {
  @override
  Future<List<ScheduleSummary>> listSchedules(String ministryId) async => [];

  @override
  Future<ScheduleDetail> getScheduleDetail(
          String ministryId, String scheduleId) async =>
      const ScheduleDetail(
        id: 's1',
        ministryId: 'min_1',
        title: 'Culto',
        date: '2026-10-01',
      );

  @override
  Future<ScheduleDetail> confirmParticipation(
          String ministryId, String scheduleId, bool confirmed) async =>
      const ScheduleDetail(
        id: 's1',
        ministryId: 'min_1',
        title: 'Culto',
        date: '2026-10-01',
      );

  @override
  Future<List<ScheduleComment>> getComments(
          String ministryId, String scheduleId) async =>
      [];

  @override
  Future<ScheduleComment> postComment(
          String ministryId, String scheduleId, String content) async =>
      const ScheduleComment(
        id: 'c1',
        scheduleId: 's1',
        ministryId: 'min_1',
        userId: 'u1',
        userName: 'User',
        content: 'content',
        createdAt: '2026-10-01',
      );

  @override
  Future<ScheduleDetail> createSchedule(
          String ministryId, Map<String, dynamic> data) async =>
      const ScheduleDetail(
        id: 's_new',
        ministryId: 'min_1',
        title: 'Culto',
        date: '2026-10-01',
      );

  @override
  Future<ScheduleDetail> updateSchedule(String ministryId, String scheduleId,
          Map<String, dynamic> data) async =>
      const ScheduleDetail(
        id: 's1',
        ministryId: 'min_1',
        title: 'Culto',
        date: '2026-10-01',
      );

  @override
  Future<List<MinistryMember>> getMinistryMembers(String ministryId) async => [];

  @override
  Future<List<MinistryRole>> getMinistryRoles(String ministryId) async => [];
}

class FakeRepertoireRepo implements RepertoireRepository {
  @override
  Future<PaginatedSongs> listSongs(
    String ministryId, {
    String? search,
    String? classificationId,
    String? cursor,
    int? page,
    int? limit,
  }) async =>
      const PaginatedSongs(songs: [], total: 0);

  @override
  Future<SongDetail> getSongDetail(String ministryId, String songId) async =>
      SongDetail(
        id: songId,
        ministryId: ministryId,
        title: 'Música',
      );

  @override
  Future<List<Classification>> listClassifications(String ministryId) async =>
      [];

  @override
  Future<SongDetail> createSong(String ministryId, SongFormData data) async =>
      throw UnimplementedError();

  @override
  Future<SongDetail> updateSong(String ministryId, String songId, SongFormData data) async =>
      throw UnimplementedError();

  @override
  Future<void> deleteSong(String ministryId, String songId) async {}

  @override
  Future<List<Artist>> listArtists(String ministryId, {String? search}) async => [];

  @override
  Future<Artist> createArtist(String ministryId, String name) async =>
      Artist(id: 'mock-artist', ministryId: ministryId, name: name);
}

void main() {
  group('Ministry Screens & Shell Presentation', () {
    late MockAuthRepository authRepo;
    late MockMinistryRepository ministryRepo;
    late MockPreferencesStorage preferencesStorage;

    const testUser = AuthUser(
      id: 'usr_secret_uid_123',
      email: 'membro@louvaio.com',
      name: 'Membro LouvAIO',
    );

    const ministry1 = Ministry(
      id: 'min_1',
      name: 'Ministério Principal',
      role: 'admin',
    );
    const ministry2 = Ministry(
      id: 'min_2',
      name: 'Ministério Secundário',
      role: 'member',
    );

    setUp(() {
      authRepo = MockAuthRepository();
      ministryRepo = MockMinistryRepository();
      preferencesStorage = MockPreferencesStorage();

      when(() => preferencesStorage.getSelectedMinistryId())
          .thenReturn('min_1');
      when(() => preferencesStorage.setSelectedMinistryId(any()))
          .thenAnswer((_) async {});
      when(() => authRepo.authStateChanges())
          .thenAnswer((_) => const Stream.empty());
      when(() => authRepo.signOut()).thenAnswer((_) async {});
    });

    testWidgets(
        'B. MinistryEmptyScreen displays informative message and actions',
        (tester) async {
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            ministryRepositoryProvider.overrideWithValue(ministryRepo),
            ministryContextNotifierProvider.overrideWith((ref) {
              final n = MinistryContextNotifier(
                repository: ministryRepo,
                preferencesStorage: preferencesStorage,
              );
              n.state = const MinistryContextState(
                status: MinistryBootstrapStatus.empty,
                availableMinistries: [],
                selectedMinistry: null,
              );
              return n;
            }),
          ],
          child: const MaterialApp(home: MinistryEmptyScreen()),
        ),
      );

      expect(find.text('Nenhum ministério vinculado'), findsOneWidget);
      expect(
        find.textContaining(
            'Sua conta foi autenticada, mas ainda não está associada'),
        findsOneWidget,
      );
      expect(find.text('Atualizar'), findsOneWidget);
      expect(find.text('Sair da Conta'), findsOneWidget);
    });

    testWidgets(
        'D. MinistrySelectorScreen lists ministries and allows selection',
        (tester) async {
      final notifier = MinistryContextNotifier(
        repository: ministryRepo,
        preferencesStorage: preferencesStorage,
      );
      notifier.state = const MinistryContextState(
        status: MinistryBootstrapStatus.needsSelection,
        availableMinistries: [ministry1, ministry2],
        selectedMinistry: null,
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            ministryRepositoryProvider.overrideWithValue(ministryRepo),
            ministryContextNotifierProvider.overrideWith((ref) => notifier),
          ],
          child: const MaterialApp(home: MinistrySelectorScreen()),
        ),
      );

      expect(find.text('Selecionar Ministério'), findsOneWidget);
      expect(find.text('Ministério Principal'), findsOneWidget);
      expect(find.text('Administrador'), findsOneWidget);
      expect(find.text('Ministério Secundário'), findsOneWidget);
      expect(find.text('Membro'), findsOneWidget);

      // Tap on second ministry
      await tester.tap(find.text('Ministério Secundário'));
      await tester.pump();

      expect(notifier.state.selectedMinistry, ministry2);
      expect(notifier.state.isReady, isTrue);
      verify(() => preferencesStorage.setSelectedMinistryId('min_2')).called(1);
    });

    testWidgets(
        'MinistrySwitcherSheet displays ministries and switches selection',
        (tester) async {
      final notifier = MinistryContextNotifier(
        repository: ministryRepo,
        preferencesStorage: preferencesStorage,
      );
      notifier.state = const MinistryContextState(
        status: MinistryBootstrapStatus.ready,
        availableMinistries: [ministry1, ministry2],
        selectedMinistry: ministry1,
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            ministryRepositoryProvider.overrideWithValue(ministryRepo),
            ministryContextNotifierProvider.overrideWith((ref) => notifier),
          ],
          child: const MaterialApp(
            home: Scaffold(body: MinistrySwitcherSheet()),
          ),
        ),
      );

      expect(find.text('Trocar Ministério'), findsOneWidget);
      expect(find.text('Ministério Principal'), findsOneWidget);
      expect(find.text('Ministério Secundário'), findsOneWidget);
      expect(find.byIcon(Icons.check_circle_rounded), findsOneWidget);

      // Switch to ministry 2
      await tester.tap(find.text('Ministério Secundário'));
      await tester.pump();

      expect(notifier.state.selectedMinistry, ministry2);
    });

    testWidgets(
        'M. AppShell renders compact phone layout with bottom NavigationBar',
        (tester) async {
      tester.view.physicalSize = const Size(400, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appEnvironmentProvider.overrideWithValue(
              const AppEnvironment(
                env: AppEnv.production,
                apiBaseUrl: 'https://api.louvaio.com/api/v1',
              ),
            ),
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepo()),
            scheduleRepositoryProvider.overrideWithValue(FakeScheduleRepo()),
            repertoireRepositoryProvider
                .overrideWithValue(FakeRepertoireRepo()),
            authNotifierProvider.overrideWith((ref) {
              final n = AuthNotifier(authRepo);
              n.state = const AuthState.authenticated(testUser);
              return n;
            }),
            ministryContextNotifierProvider.overrideWith((ref) {
              final n = MinistryContextNotifier(
                repository: ministryRepo,
                preferencesStorage: preferencesStorage,
              );
              n.state = const MinistryContextState(
                status: MinistryBootstrapStatus.ready,
                availableMinistries: [ministry1],
                selectedMinistry: ministry1,
              );
              return n;
            }),
          ],
          child: const MaterialApp(home: AppShell()),
        ),
      );

      await tester.pumpAndSettle();

      // Renders bottom NavigationBar
      expect(find.byType(NavigationBar), findsOneWidget);
      expect(find.byType(NavigationRail), findsNothing);
      expect(find.text('Início'), findsOneWidget);
      expect(find.text('Escalas'), findsOneWidget);
      expect(find.text('Repertório'), findsOneWidget);
      expect(find.text('Ensaio'), findsOneWidget);
      expect(find.text('Ministério'), findsOneWidget);

      // Home shows greeting and selected ministry
      expect(find.textContaining(', Membro'), findsOneWidget);
      expect(find.text('Ministério Principal'), findsWidgets);
      expect(find.text('ADMINISTRADOR'), findsOneWidget);
    });

    testWidgets(
        'AppShell: celular deitado usa o trilho sem estourar a altura',
        (tester) async {
      tester.view.physicalSize = const Size(720, 360);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appEnvironmentProvider.overrideWithValue(
              const AppEnvironment(
                env: AppEnv.production,
                apiBaseUrl: 'https://api.louvaio.com/api/v1',
              ),
            ),
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepo()),
            scheduleRepositoryProvider.overrideWithValue(FakeScheduleRepo()),
            repertoireRepositoryProvider
                .overrideWithValue(FakeRepertoireRepo()),
            authNotifierProvider.overrideWith((ref) {
              final n = AuthNotifier(authRepo);
              n.state = const AuthState.authenticated(testUser);
              return n;
            }),
            ministryContextNotifierProvider.overrideWith((ref) {
              final n = MinistryContextNotifier(
                repository: ministryRepo,
                preferencesStorage: preferencesStorage,
              );
              n.state = const MinistryContextState(
                status: MinistryBootstrapStatus.ready,
                availableMinistries: [ministry1],
                selectedMinistry: ministry1,
              );
              return n;
            }),
          ],
          child: const MaterialApp(home: AppShell()),
        ),
      );

      await tester.pumpAndSettle();

      expect(find.byType(NavigationRail), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    Future<void> pumpShell(
      WidgetTester tester,
      List<Ministry> ministries, {
      DashboardRepository? dashboard,
    }) async {
      tester.view.physicalSize = const Size(400, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appEnvironmentProvider.overrideWithValue(
              const AppEnvironment(
                env: AppEnv.production,
                apiBaseUrl: 'https://api.louvaio.com/api/v1',
              ),
            ),
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            ministryRepositoryProvider.overrideWithValue(ministryRepo),
            dashboardRepositoryProvider
                .overrideWithValue(dashboard ?? FakeDashboardRepo()),
            scheduleRepositoryProvider.overrideWithValue(FakeScheduleRepo()),
            repertoireRepositoryProvider
                .overrideWithValue(FakeRepertoireRepo()),
            authNotifierProvider.overrideWith((ref) {
              final n = AuthNotifier(authRepo);
              n.state = const AuthState.authenticated(testUser);
              return n;
            }),
            ministryContextNotifierProvider.overrideWith((ref) {
              final n = MinistryContextNotifier(
                repository: ministryRepo,
                preferencesStorage: preferencesStorage,
              );
              n.state = MinistryContextState(
                status: MinistryBootstrapStatus.ready,
                availableMinistries: ministries,
                selectedMinistry: ministries.first,
              );
              return n;
            }),
          ],
          child: const MaterialApp(home: AppShell()),
        ),
      );
      await tester.pumpAndSettle();
    }

    Future<void> openTab(WidgetTester tester, String label) async {
      await tester.tap(find.descendant(
        of: find.byType(NavigationBar),
        matching: find.text(label),
      ));
      await tester.pumpAndSettle();
    }

    void expectSheetWithOnboarding(List<Ministry> ministries) {
      expect(find.byType(MinistrySwitcherSheet), findsOneWidget);
      for (final ministry in ministries) {
        expect(
          find.descendant(
            of: find.byType(MinistrySwitcherSheet),
            matching: find.text(ministry.name),
          ),
          findsOneWidget,
        );
      }
      expect(
        find.byKey(const ValueKey('switcher_create_ministry_tile')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('switcher_join_ministry_tile')),
        findsOneWidget,
      );
    }

    for (final ministries in [
      [ministry1],
      [ministry1, ministry2],
    ]) {
      final count = ministries.length;

      for (final tab in ['Início', 'Escalas', 'Repertório']) {
        testWidgets(
            'o nome do ministério em $tab abre a folha com $count ministério(s)',
            (tester) async {
          await pumpShell(tester, ministries);
          await openTab(tester, tab);

          // The header writes the name in capitals.
          await tester.tap(find.text(ministry1.name.toUpperCase()).first);
          await tester.pumpAndSettle();

          expectSheetWithOnboarding(ministries);
          expect(tester.takeException(), isNull);
        });
      }

      testWidgets('botão de ministérios do Perfil com $count ministério(s)',
          (tester) async {
        await pumpShell(tester, ministries);
        await openTab(tester, 'Ministério');

        final button = find.byKey(const ValueKey('profile_ministries_button'));
        await tester.ensureVisible(button);
        await tester.pumpAndSettle();
        expect(
          find.descendant(
            of: button,
            matching: find.text(count == 1
                ? 'Adicionar ministério'
                : 'Trocar ou adicionar ministério'),
          ),
          findsOneWidget,
        );

        await tester.tap(button);
        await tester.pumpAndSettle();

        expectSheetWithOnboarding(ministries);
        expect(tester.takeException(), isNull);
      });
    }

    for (final entry in {
      'switcher_create_ministry_tile': CreateMinistrySheet,
      'switcher_join_ministry_tile': JoinMinistrySheet,
    }.entries) {
      testWidgets('com um ministério, ${entry.key} abre ${entry.value}',
          (tester) async {
        await pumpShell(tester, [ministry1]);
        await tester.tap(find.text(ministry1.name.toUpperCase()).first);
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(ValueKey(entry.key)));
        await tester.pumpAndSettle();

        expect(find.byType(entry.value), findsOneWidget);
        expect(find.byType(MinistrySwitcherSheet), findsNothing);
        expect(tester.takeException(), isNull);
      });
    }

    for (final (ministry, visible) in [(ministry1, 1), (ministry2, 0)]) {
      testWidgets('entrada de Relatórios para ${ministry.role}', (
        tester,
      ) async {
        await pumpShell(tester, [ministry]);
        await openTab(tester, 'Ministério');
        expect(
          find.byKey(
            const ValueKey('profile_reports_tile'),
            skipOffstage: false,
          ),
          findsNWidgets(visible),
        );
      });
    }

    testWidgets('tocar no ministério já selecionado só fecha a folha',
        (tester) async {
      await pumpShell(tester, [ministry1]);
      await tester.tap(find.text(ministry1.name.toUpperCase()).first);
      await tester.pumpAndSettle();

      await tester.tap(find.descendant(
        of: find.byType(MinistrySwitcherSheet),
        matching: find.text(ministry1.name),
      ));
      await tester.pumpAndSettle();

      expect(find.byType(MinistrySwitcherSheet), findsNothing);
      verifyNever(() => preferencesStorage.setSelectedMinistryId(any()));
    });

    testWidgets(
        'criar o segundo ministério troca o contexto e não deixa dado do anterior',
        (tester) async {
      when(() => ministryRepo.createMinistry(name: any(named: 'name')))
          .thenAnswer((_) async => ministry2);
      when(() => ministryRepo.getMyMinistries())
          .thenAnswer((_) async => [ministry1, ministry2]);

      await pumpShell(tester, [ministry1], dashboard: PerMinistryDashboardRepo());
      expect(find.text('Aviso de min_1'), findsOneWidget);

      await tester.tap(find.text(ministry1.name.toUpperCase()).first);
      await tester.pumpAndSettle();
      await tester
          .tap(find.byKey(const ValueKey('switcher_create_ministry_tile')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), ministry2.name);
      final submit =
          find.byKey(const ValueKey('submit_create_ministry_button'));
      await tester.ensureVisible(submit);
      await tester.pumpAndSettle();
      await tester.tap(submit);
      await tester.pumpAndSettle();

      expect(find.byType(CreateMinistrySheet), findsNothing);
      expect(find.text('Aviso de min_2'), findsOneWidget);
      expect(find.text('Aviso de min_1'), findsNothing);
      for (final tab in ['Início', 'Escalas', 'Repertório']) {
        await openTab(tester, tab);
        expect(find.text(ministry2.name.toUpperCase()), findsOneWidget);
        expect(find.text(ministry1.name.toUpperCase()), findsNothing);
      }
      expect(tester.takeException(), isNull);
    });

    for (final width in [800.0, 1333.0]) {
    testWidgets(
        'N. AppShell tablet rail navigation width=$width',
        (tester) async {
      tester.view.physicalSize = Size(width, 768);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            appEnvironmentProvider.overrideWithValue(
              const AppEnvironment(
                env: AppEnv.production,
                apiBaseUrl: 'https://api.louvaio.com/api/v1',
              ),
            ),
            preferencesStorageProvider.overrideWithValue(preferencesStorage),
            authRepositoryProvider.overrideWithValue(authRepo),
            dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepo()),
            scheduleRepositoryProvider.overrideWithValue(FakeScheduleRepo()),
            repertoireRepositoryProvider
                .overrideWithValue(FakeRepertoireRepo()),
            authNotifierProvider.overrideWith((ref) {
              final n = AuthNotifier(authRepo);
              n.state = const AuthState.authenticated(testUser);
              return n;
            }),
            ministryContextNotifierProvider.overrideWith((ref) {
              final n = MinistryContextNotifier(
                repository: ministryRepo,
                preferencesStorage: preferencesStorage,
              );
              n.state = const MinistryContextState(
                status: MinistryBootstrapStatus.ready,
                availableMinistries: [ministry1, ministry2],
                selectedMinistry: ministry1,
              );
              return n;
            }),
          ],
          child: const MaterialApp(home: AppShell()),
        ),
      );

      await tester.pumpAndSettle();

      // Tablet renders NavigationRail, NOT NavigationBar
      expect(find.byType(NavigationRail), findsOneWidget);
      expect(tester.widget<NavigationRail>(find.byType(NavigationRail)).extended, width >= 1200);
      expect(tester.takeException(), isNull);
      expect(find.byType(NavigationBar), findsNothing);

      // Navigate to Escalas tab
      await tester.tap(find.text('Escalas'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Próximas ('), findsOneWidget);
      expect(find.textContaining('Passadas ('), findsOneWidget);

      // Navigate to Repertório tab
      await tester.tap(find.text('Repertório'));
      await tester.pumpAndSettle();
      expect(find.byType(RepertoireView), findsOneWidget);

      // Navigate to Perfil tab
      await tester.tap(find.text('Ministério'));
      await tester.pumpAndSettle();

      // O. Profile displays authoritative identity and context
      expect(find.text('Membro LouvAIO'), findsOneWidget);
      expect(find.text('membro@louvaio.com'), findsOneWidget);
      expect(find.text('Contexto do Ministério'), findsOneWidget);

      await tester.scrollUntilVisible(
        find.text('Sair da Conta'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Sair da Conta'), findsOneWidget);

      // O. Production UI must NOT expose technical UID
      expect(find.textContaining('usr_secret_uid_123'), findsNothing);

      // P. Tapping Sair da Conta calls auth logout
      await tester.ensureVisible(find.text('Sair da Conta'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Sair da Conta'));
      await tester.pump();
      verify(() => authRepo.signOut()).called(1);
    });
    }
  });
}
