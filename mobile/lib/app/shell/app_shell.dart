import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/availability/presentation/views/my_availability_screen.dart';
import '../../features/availability/presentation/views/admin_availability_screen.dart';
import '../../features/dashboard/presentation/dashboard_view.dart';
import '../../features/ministry_audio/presentation/views/rehearsal_hub_screen.dart';
import '../../features/ministry_context/domain/ministry.dart';
import '../../features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import '../../features/ministry_context/presentation/widgets/ministry_switcher_sheet.dart';
import '../../features/reports/presentation/reports_screen.dart';
import '../../features/repertoire/presentation/views/repertoire_view.dart';
import '../../features/schedules/presentation/views/schedules_view.dart';
import '../../features/notifications/presentation/controllers/notification_providers.dart';
import '../../features/notifications/presentation/views/notification_center_screen.dart';
import '../../features/profile/presentation/person_avatar.dart';
import '../../features/profile/presentation/profile_screen.dart';
import '../../features/smart_chords/presentation/views/smart_chords_screen.dart';
import '../../features/studies/presentation/views/studies_screen.dart';
import '../../features/teams/presentation/views/teams_screen.dart';
import '../../features/schedules/presentation/widgets/sereno_widgets.dart';
import '../../features/vocal/presentation/vocal_player_screen.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/constants/legal_links.dart';
import '../providers.dart';
import '../theme/app_theme.dart';

/// Responsive native application shell for LouvAIO Mobile.
///
/// Automatically adapts between compact (phone) bottom NavigationBar and
/// wide (tablet) side NavigationRail at a 600dp breakpoint.
class AppShell extends ConsumerStatefulWidget {
  const AppShell({super.key});

  @override
  ConsumerState<AppShell> createState() => _AppShellState();
}

class _AppShellState extends ConsumerState<AppShell> {
  @override
  Widget build(BuildContext context) {
    final currentIndex = ref.watch(appShellTabProvider);
    // Invalidate all ministry-scoped feature states on ministry switch
    ref.listen<MinistryContextState>(ministryContextNotifierProvider,
        (previous, next) {
      if (previous?.selectedMinistry?.id != next.selectedMinistry?.id) {
        try {
          ref.read(memberDetailNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(memberFormNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(scheduleFormNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(adminAvailabilityNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(manualMemberAvailabilityNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(inviteCodeNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(teamFormNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(teamFormNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(teamsListNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(songFormNotifierProvider.notifier).invalidateTenant();
        } catch (_) {}
        try {
          ref.read(songFormNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(songDetailNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(repertoireListNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(repertoireFoldersNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(repertoireArtistsNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(songSmartChordsNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(smartChordRepertoireLinkNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(smartChordListNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(smartChordDetailNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(smartChordFormNotifierProvider.notifier).reset();
        } catch (_) {}
        try {
          ref.read(smartChordImportNotifierProvider.notifier).reset();
        } catch (_) {}

        ref.invalidate(dashboardNotifierProvider);
        ref.invalidate(scheduleListNotifierProvider);
        ref.invalidate(scheduleDetailNotifierProvider);
        ref.invalidate(scheduleFormNotifierProvider);
        ref.invalidate(commentsNotifierProvider);
        ref.invalidate(availabilityListNotifierProvider);
        ref.invalidate(adminAvailabilityNotifierProvider);
        ref.invalidate(manualMemberAvailabilityNotifierProvider);
        ref.invalidate(repertoireListNotifierProvider);
        ref.invalidate(repertoireFoldersNotifierProvider);
        ref.invalidate(repertoireArtistsNotifierProvider);
        ref.invalidate(songDetailNotifierProvider);
        ref.invalidate(songFormNotifierProvider);
        ref.invalidate(songSmartChordsNotifierProvider);
        ref.invalidate(smartChordRepertoireLinkNotifierProvider);
        ref.invalidate(smartChordListNotifierProvider);
        ref.invalidate(smartChordDetailNotifierProvider);
        ref.invalidate(smartChordFormNotifierProvider);
        ref.invalidate(smartChordImportNotifierProvider);
        ref.invalidate(membersDirectoryNotifierProvider);
        ref.invalidate(memberDetailNotifierProvider);
        ref.invalidate(memberFormNotifierProvider);
        ref.invalidate(teamsListNotifierProvider);
        ref.invalidate(teamFormNotifierProvider);
        ref.invalidate(inviteCodeNotifierProvider);
        ref.invalidate(notificationListProvider);
        ref.read(unreadNotificationCountProvider.notifier).refresh();
      }
    });

    final environment = ref.watch(appEnvironmentProvider);
    final ministryState = ref.watch(ministryContextNotifierProvider);
    final selectedMinistry = ministryState.selectedMinistry;
    final availableMinistries = ministryState.availableMinistries;
    final theme = Theme.of(context);
    final width = MediaQuery.sizeOf(context).width;
    final isTablet = width >= 600;

    // Loading / error states within shell
    if (ministryState.isLoading && selectedMinistry == null) {
      return const Scaffold(
        body: Center(
          child: CircularProgressIndicator(),
        ),
      );
    }

    if (ministryState.hasError && selectedMinistry == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('LouvAIO')),
        body: Center(
          child: Padding(
            padding: const EdgeInsets.all(24.0),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(
                  Icons.error_outline_rounded,
                  size: 56,
                  color: theme.colorScheme.error,
                ),
                const SizedBox(height: 16),
                Text(
                  ministryState.failure?.message ??
                      'Não foi possível carregar os dados do ministério.',
                  textAlign: TextAlign.center,
                  style: theme.textTheme.titleMedium,
                ),
                const SizedBox(height: 24),
                FilledButton.icon(
                  onPressed: () {
                    ref
                        .read(ministryContextNotifierProvider.notifier)
                        .bootstrap();
                  },
                  icon: const Icon(Icons.refresh),
                  label: const Text('Tentar novamente'),
                ),
                const SizedBox(height: 12),
                OutlinedButton(
                  onPressed: () {
                    ref.read(authNotifierProvider.notifier).logout();
                  },
                  child: const Text('Sair da Conta'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    void goTo(int index) =>
        ref.read(appShellTabProvider.notifier).state = index;

    final environmentBadge = environment.isProduction
        ? null
        : Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: environment.isDevelopment
                  ? Colors.orange.shade800
                  : Colors.blue.shade700,
              borderRadius: BorderRadius.circular(4),
            ),
            child: Text(
              environment.env.name.toUpperCase(),
              style: const TextStyle(
                fontSize: 10,
                fontWeight: FontWeight.bold,
                color: Colors.white,
              ),
            ),
          );

    final notificationsButton = Consumer(
      builder: (context, ref, _) {
        final unreadCount = ref.watch(unreadNotificationCountProvider);
        return IconButton(
          icon: unreadCount > 0
              ? Badge.count(
                  count: unreadCount,
                  child: const Icon(Icons.notifications_outlined),
                )
              : const Icon(Icons.notifications_outlined),
          tooltip: 'Notificações',
          onPressed: () => NotificationCenterScreen.show(context),
        );
      },
    );

    final userName = ref.watch(authNotifierProvider).user?.name ?? '';
    final profileButton = IconButton(
      key: const ValueKey('dashboard_profile_button'),
      tooltip: 'Ministério',
      onPressed: () => goTo(4),
      icon: PersonAvatar(
        own: true,
        version: ref.watch(authNotifierProvider).user?.avatarVersion,
        radius: 14,
        fallback: SerenoAvatar(name: userName),
      ),
    );

    final views = [
      DashboardView(
        selectedMinistry: selectedMinistry,
        hasMultipleMinistries: availableMinistries.length > 1,
        onNavigateToTab: goTo,
        headerActions: [
          if (environmentBadge != null) environmentBadge,
          notificationsButton,
          profileButton,
        ],
      ),
      SchedulesView(
        ministryId: selectedMinistry?.id,
        headerActions: [notificationsButton],
      ),
      RepertoireView(
        ministryId: selectedMinistry?.id,
        headerActions: [notificationsButton],
      ),
      // Without the audio library "Ensaio" is the vocal player alone.
      if (ref.watch(ministryAudioLibraryEnabledProvider) &&
          selectedMinistry != null)
        RehearsalHubScreen(
          key: ValueKey('rehearsal_hub_${selectedMinistry.id}'),
          ministryId: selectedMinistry.id,
        )
      else
        const VocalPlayerScreen(),
      _ProfileView(
        selectedMinistry: selectedMinistry,
        hasMultipleMinistries: availableMinistries.length > 1,
      ),
    ];

    final appBar = AppBar(
      titleSpacing: 12,
      backgroundColor: theme.scaffoldBackgroundColor,
      foregroundColor: theme.colorScheme.onSurface,
      surfaceTintColor: Colors.transparent,
      scrolledUnderElevation: 0,
      systemOverlayStyle: AppTheme.systemOverlayFor(theme.brightness),
      title: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          const Flexible(
            child: Text(
              'LouvAIO',
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontFamily: AppFonts.display, fontSize: 22),
            ),
          ),
          if (environmentBadge != null) ...[
            const SizedBox(width: 8),
            environmentBadge,
          ],
        ],
      ),
      actions: [
        notificationsButton,
        if (selectedMinistry != null)
          Padding(
            padding: const EdgeInsets.only(right: 8.0),
            child: availableMinistries.length > 1
                ? TextButton.icon(
                    style: TextButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 6,
                      ),
                      backgroundColor: SerenoTones.of(context).card,
                      foregroundColor: theme.colorScheme.onSurface,
                      shape: RoundedRectangleBorder(
                        borderRadius:
                            BorderRadius.circular(AppShape.control),
                      ),
                    ),
                    onPressed: () => MinistrySwitcherSheet.show(context),
                    icon: Icon(
                      Icons.church_outlined,
                      size: 18,
                      color: theme.colorScheme.primary,
                    ),
                    label: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 140),
                          child: Text(
                            selectedMinistry.name,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        const SizedBox(width: 4),
                        const Icon(Icons.arrow_drop_down, size: 18),
                      ],
                    ),
                  )
                : Chip(
                    avatar: Icon(
                      Icons.church_outlined,
                      size: 16,
                      color: theme.colorScheme.primary,
                    ),
                    label: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 140),
                      child: Text(
                        selectedMinistry.name,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                  ),
          ),
      ],
    );

    // Início, Escalas and Repertório have their own serif header; Ensaio its own
    // app bar.
    final shellAppBar = currentIndex == 4 ? appBar : null;
    final overlay = AppTheme.systemOverlayFor(theme.brightness);

    if (isTablet) {
      final rail = NavigationRail(
        extended: width >= 1000,
        minExtendedWidth: 168,
        groupAlignment: -1.0,
        selectedIndex: currentIndex,
        onDestinationSelected: goTo,
        labelType: width >= 1000
            ? NavigationRailLabelType.none
            : NavigationRailLabelType.all,
        destinations: [
          for (final destination in _destinations)
            NavigationRailDestination(
              icon: Icon(destination.icon),
              label: Text(destination.label),
            ),
        ],
      );

      // Tablet layout: Side NavigationRail + Body
      return AnnotatedRegion<SystemUiOverlayStyle>(
        value: overlay,
        child: Scaffold(
          appBar: shellAppBar,
          body: Row(
            children: [
              _FittingRail(rail: rail),
              const VerticalDivider(thickness: 1, width: 1),
              Expanded(
                child: views[currentIndex],
              ),
            ],
          ),
        ),
      );
    }

    // Phone layout: Body + Bottom NavigationBar. The system bar below takes the
    // color of the navigation bar.
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: AppTheme.systemOverlayFor(theme.brightness, aboveNavigation: true),
      child: Scaffold(
        appBar: shellAppBar,
        body: views[currentIndex],
        bottomNavigationBar: NavigationBar(
          selectedIndex: currentIndex,
          onDestinationSelected: goTo,
          destinations: [
            for (final destination in _destinations)
              NavigationDestination(
                icon: Icon(destination.icon),
                label: destination.label,
              ),
          ],
        ),
      ),
    );
  }
}

/// Five destinations do not fit a phone held sideways: there the rail scrolls.
class _FittingRail extends StatelessWidget {
  final NavigationRail rail;

  const _FittingRail({required this.rail});

  @override
  Widget build(BuildContext context) {
    final height = MediaQuery.sizeOf(context).height;
    if (height >= 520) return rail;
    return LayoutBuilder(
      builder: (context, constraints) => SingleChildScrollView(
        child: ConstrainedBox(
          constraints: BoxConstraints(minHeight: constraints.maxHeight),
          child: IntrinsicHeight(child: rail),
        ),
      ),
    );
  }
}

const _destinations = [
  (icon: Icons.home_outlined, label: 'Início'),
  (icon: Icons.calendar_today_outlined, label: 'Escalas'),
  (icon: Icons.music_note_outlined, label: 'Repertório'),
  (icon: Icons.equalizer, label: 'Ensaio'),
  (icon: Icons.church_outlined, label: 'Ministério'),
];

/// Profile tab displaying authoritative identity, current ministry context, and logout.
class _ProfileView extends ConsumerWidget {
  final Ministry? selectedMinistry;
  final bool hasMultipleMinistries;

  const _ProfileView({
    required this.selectedMinistry,
    required this.hasMultipleMinistries,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final authState = ref.watch(authNotifierProvider);
    final user = authState.user;
    final environment = ref.watch(appEnvironmentProvider);
    final pushState = ref.watch(pushNotificationNotifierProvider);

    return SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 900),
          child: ListView(
            padding: const EdgeInsets.symmetric(horizontal: 20.0, vertical: 12.0),
        children: [
          // User Card
          Card(
            elevation: 0,
            margin: EdgeInsets.zero,
            color: SerenoTones.of(context).card,
            shape: serenoCardShape,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 12.0),
              child: Row(
                children: [
                  // Decorative: TalkBack reads the name beside it.
                  PersonAvatar(
                    own: true,
                    version: user?.avatarVersion,
                    radius: 28,
                    fallback: SerenoInitials(
                      _initials(user?.name),
                      highlighted: true,
                      radius: 28,
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          user?.name.isNotEmpty == true
                              ? user!.name
                              : 'Usuário LouvAIO',
                          style: theme.textTheme.titleMedium?.copyWith(
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                        if (user?.email.isNotEmpty == true) ...[
                          const SizedBox(height: 4),
                          Text(
                            user!.email,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: SerenoTones.of(context).muted,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 4),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              key: const ValueKey('open_my_profile'),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute<void>(builder: (_) => const ProfileScreen()),
              ),
              icon: const Icon(Icons.person_outline),
              label: const Text('Meu perfil'),
            ),
          ),
          const SizedBox(height: 4),

          // Ministry Context Card
          if (selectedMinistry != null)
            Card(
              elevation: 0,
              margin: EdgeInsets.zero,
              color: SerenoTones.of(context).card,
              shape: serenoCardShape,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 12.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Contexto do Ministério',
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.bold,
                        color: SerenoTones.of(context).muted,
                      ),
                    ),
                    const SizedBox(height: 16),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Ministério:'),
                        const SizedBox(width: 12),
                        Flexible(
                          child: Text(
                            selectedMinistry!.name,
                            textAlign: TextAlign.end,
                            style:
                                const TextStyle(fontWeight: FontWeight.bold),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text('Função:'),
                        const SizedBox(width: 12),
                        Flexible(
                          child: Text(
                            selectedMinistry!.roleLabel,
                            textAlign: TextAlign.end,
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              color: SerenoTones.of(context).accentText,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton.icon(
                        key: const ValueKey('profile_ministries_button'),
                        onPressed: () => MinistrySwitcherSheet.show(context),
                        icon: Icon(
                          hasMultipleMinistries
                              ? Icons.swap_horiz_rounded
                              : Icons.add_business_outlined,
                        ),
                        label: Text(
                          hasMultipleMinistries
                              ? 'Trocar ou adicionar ministério'
                              : 'Adicionar ministério',
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          const SizedBox(height: 16),

          // Actions
          if (selectedMinistry != null) ...[
            SerenoList(children: [
            ListTile(
              key: const ValueKey('studies_tile'),
              contentPadding: _tilePadding,
              leading: Icon(
                Icons.menu_book_outlined,
                color: SerenoTones.of(context).accentText,
              ),
              title: const Text('Estudos'),
              subtitle: const Text('Estudo da semana e histórico'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => StudiesScreen(
                      ministryId: selectedMinistry!.id,
                    ),
                  ),
                );
              },
            ),
            ListTile(
              contentPadding: _tilePadding,
              leading: Icon(
                Icons.event_busy_outlined,
                color: SerenoTones.of(context).accentText,
              ),
              title: const Text('Minha Indisponibilidade'),
              subtitle: const Text(
                  'Informe períodos em que não poderá participar das escalas'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => MyAvailabilityScreen(
                      ministryId: selectedMinistry!.id,
                    ),
                  ),
                );
              },
            ),
            if (selectedMinistry!.isAdmin) ...[
              ListTile(
                key: const ValueKey('admin_availability_tile'),
                contentPadding: _tilePadding,
                leading: Icon(
                  Icons.event_available_outlined,
                  color: SerenoTones.of(context).accentText,
                ),
                title: const Text('Disponibilidade da Equipe'),
                subtitle: const Text(
                    'Consolidado de indisponibilidades dos integrantes'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => AdminAvailabilityScreen(
                        ministryId: selectedMinistry!.id,
                        ministryName: selectedMinistry!.name,
                      ),
                    ),
                  );
                },
              ),
              ListTile(
                key: const ValueKey('profile_teams_tile'),
                contentPadding: _tilePadding,
                leading: Icon(
                  Icons.groups_outlined,
                  color: SerenoTones.of(context).accentText,
                ),
                title: const Text('Equipes'),
                subtitle: const Text(
                    'Grupos de integrantes para organização e escalas'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => TeamsScreen(
                        ministryId: selectedMinistry!.id,
                        ministryName: selectedMinistry!.name,
                      ),
                    ),
                  );
                },
              ),
              ListTile(
                key: const ValueKey('profile_reports_tile'),
                contentPadding: _tilePadding,
                leading: Icon(
                  Icons.bar_chart_rounded,
                  color: SerenoTones.of(context).accentText,
                ),
                title: const Text('Relatórios'),
                subtitle: const Text(
                    'Compromisso da equipe e músicas mais tocadas'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => ReportsScreen(
                        ministryId: selectedMinistry!.id,
                        ministryName: selectedMinistry!.name,
                      ),
                    ),
                  );
                },
              ),
            ],
            ]),
            const SizedBox(height: 12),
            SerenoList(children: [
            ListTile(
              key: const ValueKey('profile_smart_chords_tile'),
              contentPadding: _tilePadding,
              leading: Icon(
                Icons.queue_music_outlined,
                color: SerenoTones.of(context).accentText,
              ),
              title: const Text('Cifras Inteligentes'),
              subtitle: const Text(
                  'Biblioteca pessoal, transposição e visualização'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const SmartChordsScreen(),
                  ),
                );
              },
            ),
            ListTile(
              key: const ValueKey('profile_vocal_exercises_tile'),
              contentPadding: _tilePadding,
              leading: Icon(
                Icons.mic_outlined,
                color: SerenoTones.of(context).accentText,
              ),
              title: const Text('Exercícios Vocais'),
              subtitle: const Text(
                'Aquecimento vocal, extensão e exercícios personalizados',
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => GoRouter.of(context).push('/vocal'),
            ),
            if (ref.watch(localRehearsalPackagesEnabledProvider))
            ListTile(
              key: const ValueKey('profile_rehearsal_packages_tile'),
              contentPadding: _tilePadding,
              leading: Icon(
                Icons.folder_zip_outlined,
                color: SerenoTones.of(context).accentText,
              ),
              title: const Text('Pacotes de Ensaio Offline'),
              subtitle: const Text(
                'Importar e gerenciar pacotes .louvaio-rehearsal.zip neste aparelho',
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => GoRouter.of(context).push('/rehearsal-packages'),
            ),
            ]),
            const SizedBox(height: 12),
          ],
          SerenoList(children: [
          ListTile(
            contentPadding: _tilePadding,
            leading: const Icon(Icons.refresh),
            title: const Text('Atualizar Dados'),
            subtitle:
                const Text('Recarrega permissões e associações com o servidor'),
            onTap: () async {
              await ref
                  .read(ministryContextNotifierProvider.notifier)
                  .refresh();
              if (context.mounted) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(
                    content: Text('Dados atualizados com sucesso.'),
                    duration: Duration(seconds: 2),
                  ),
                );
              }
            },
          ),
          ListTile(
            contentPadding: _tilePadding,
            leading: Icon(
              Icons.delete_forever_outlined,
              color: theme.colorScheme.error,
            ),
            title: Text(
              'Excluir minha conta',
              style: TextStyle(
                color: theme.colorScheme.error,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: const Text(
              'Gerenciar encerramento permanente da conta no portal LouvAIO',
            ),
            trailing: const Icon(Icons.open_in_new, size: 20),
            onTap: () => _showAccountDeletionDialog(context),
          ),
          ListTile(
            contentPadding: _tilePadding,
            leading: const Icon(Icons.privacy_tip_outlined),
            title: const Text('Política de Privacidade'),
            subtitle: const Text('Como o LouvAIO trata os seus dados'),
            trailing: const Icon(Icons.open_in_new, size: 20),
            onTap: () => _openPrivacyPolicy(context),
          ),
          ListTile(
            contentPadding: _tilePadding,
            leading: const Icon(Icons.description_outlined),
            title: const Text('Licenças de terceiros'),
            subtitle: const Text('Avisos de copyright do software usado no app'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => showLicensePage(
              context: context,
              applicationName: 'LouvAIO',
            ),
          ),
          ]),
          const SizedBox(height: 16),

          // Logout
          SizedBox(
            width: double.infinity,
            height: 48,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: theme.colorScheme.error,
                side: BorderSide(
                  color: theme.colorScheme.error.withValues(alpha: 0.5),
                ),
              ),
              onPressed: () async {
                await ref.read(authNotifierProvider.notifier).logout();
              },
              icon: const Icon(Icons.logout),
              label: const Text('Sair da Conta'),
            ),
          ),

          // Non-production developer surface only
          if (!environment.isProduction) ...[
            const SizedBox(height: 24),
            ExpansionTile(
              title: Text(
                'Informações Técnicas (DEV)',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSurface.withValues(alpha: 0.5),
                ),
              ),
              children: [
                Padding(
                  padding: const EdgeInsets.all(12.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'UID: ${user?.id ?? "N/A"}',
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'API: ${environment.apiBaseUrl}',
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Push Token: ${pushState.token != null ? (pushState.token!.length > 12 ? "${pushState.token!.substring(0, 6)}...${pushState.token!.substring(pushState.token!.length - 4)}" : "***") : "Nenhum"}',
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Push Backend: ${pushState.isRegisteredWithBackend ? "Registrado" : "Não registrado"}',
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Push Permissão: ${pushState.isPermissionGranted ? "Concedida" : "Não concedida"}',
                        style: theme.textTheme.bodySmall?.copyWith(
                          fontFamily: 'monospace',
                        ),
                      ),
                      const SizedBox(height: 8),
                      Wrap(
                        spacing: 8,
                        children: [
                          OutlinedButton(
                            onPressed: pushState.isLoading
                                ? null
                                : () async {
                                    final granted = await ref
                                        .read(pushNotificationNotifierProvider.notifier)
                                        .requestPermission();
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        SnackBar(
                                          content: Text(granted
                                              ? 'Permissão concedida!'
                                              : 'Permissão negada.'),
                                          duration: const Duration(seconds: 2),
                                        ),
                                      );
                                    }
                                  },
                            child: const Text('Pedir Permissão'),
                          ),
                          OutlinedButton(
                            onPressed: pushState.isLoading
                                ? null
                                : () async {
                                    await ref
                                        .read(pushNotificationNotifierProvider.notifier)
                                        .initializeAndSync();
                                    if (context.mounted) {
                                      ScaffoldMessenger.of(context).showSnackBar(
                                        const SnackBar(
                                          content: Text('Token sincronizado com backend.'),
                                          duration: Duration(seconds: 2),
                                        ),
                                      );
                                    }
                                  },
                            child: const Text('Sincronizar Token'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ],
          ),
        ),
      ),
    );
  }

  static const _tilePadding = EdgeInsets.symmetric(horizontal: 16);

  static String _initials(String? name) {
    final words = (name ?? '').trim().split(RegExp(r'\s+'))
      ..removeWhere((word) => word.isEmpty);
    if (words.isEmpty) return 'L';
    final first = words.first.characters.first;
    final last = words.length > 1 ? words.last.characters.first : '';
    return '$first$last'.toUpperCase();
  }

  Future<void> _openPrivacyPolicy(BuildContext context) async {
    var launched = false;
    try {
      launched = await launchUrl(
        Uri.parse(LegalLinks.privacyPolicy),
        mode: LaunchMode.externalApplication,
      );
    } catch (_) {
      launched = false;
    }
    if (!launched && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Não foi possível abrir a Política de Privacidade.'),
        ),
      );
    }
  }

  Future<void> _showAccountDeletionDialog(BuildContext context) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Excluir minha conta'),
        content: const Text(
          'O encerramento e a exclusão definitiva da sua conta são gerenciados de forma segura pelo portal web do LouvAIO.\n\n'
          'Deseja abrir o navegador para gerenciar a exclusão?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(dialogContext).colorScheme.error,
            ),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Prosseguir no navegador'),
          ),
        ],
      ),
    );

    if (confirmed == true && context.mounted) {
      final uri = Uri.parse(LegalLinks.accountDeletion);
      try {
        final launched = await launchUrl(
          uri,
          mode: LaunchMode.externalApplication,
        );
        if (!launched && context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text(
                'Não foi possível abrir o navegador para exclusão de conta.',
              ),
            ),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('Erro ao abrir o navegador: $e'),
            ),
          );
        }
      }
    }
  }
}
