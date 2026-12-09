import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../../app/theme/app_theme.dart';
import '../../ministry_context/domain/ministry.dart';
import '../../studies/presentation/widgets/study_of_week_card.dart';
import '../../ministry_context/presentation/widgets/ministry_switcher_sheet.dart';
import '../domain/announcement.dart';
import '../domain/dashboard_schedule_summary.dart';
import '../../schedules/domain/schedule_presence.dart';
import '../../schedules/presentation/controllers/schedule_overview_providers.dart';
import '../../schedules/presentation/views/schedule_detail_view.dart';
import '../../schedules/presentation/widgets/sereno_widgets.dart';
import 'widgets/next_schedule_section.dart';
import 'controllers/dashboard_controller.dart';
import 'widgets/announcement_card.dart';
import 'widgets/announcement_form_dialog.dart';
import 'widgets/upcoming_schedule_card.dart';
import '../../members/presentation/views/members_directory_screen.dart';

/// Full native Dashboard view (Início tab) with real backend data.
class DashboardView extends ConsumerStatefulWidget {
  final Ministry? selectedMinistry;
  final bool hasMultipleMinistries;
  final ValueChanged<int> onNavigateToTab;

  /// Notifications and profile, shown beside the greeting.
  final List<Widget> headerActions;

  const DashboardView({
    super.key,
    required this.selectedMinistry,
    required this.hasMultipleMinistries,
    required this.onNavigateToTab,
    this.headerActions = const [],
  });

  @override
  ConsumerState<DashboardView> createState() => _DashboardViewState();
}

class _DashboardViewState extends ConsumerState<DashboardView> {
  bool _showAllAnnouncements = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadData();
    });
  }

  @override
  void didUpdateWidget(DashboardView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.selectedMinistry?.id != widget.selectedMinistry?.id) {
      _showAllAnnouncements = false;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _loadData();
        }
      });
    }
  }

  void _loadData() {
    final ministryId = widget.selectedMinistry?.id;
    if (ministryId != null) {
      ref.read(dashboardNotifierProvider.notifier).loadForMinistry(ministryId);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final dashboardState = ref.watch(dashboardNotifierProvider);
    final user = ref.watch(authNotifierProvider).user;
    final userName = user?.name.trim() ?? '';
    final firstName =
        userName.isEmpty ? 'Músico' : userName.split(RegExp(r'\s+')).first;

    final isMatchingMinistry =
        widget.selectedMinistry != null &&
        dashboardState.ministryId == widget.selectedMinistry!.id;

    final isAdmin =
        isMatchingMinistry && (widget.selectedMinistry?.isAdmin ?? false);

    final upcoming = isMatchingMinistry
        ? dashboardState.upcomingSchedules()
        : const <DashboardScheduleSummary>[];
    final next = selectNextSchedule(
      upcoming,
      userId: user?.id,
      userName: user?.name,
    );
    final following = upcoming
        .where((s) => s.id != next?.schedule.id)
        .take(2)
        .toList();
    final announcements = isMatchingMinistry
        ? dashboardState.announcements
        : const <Announcement>[];

    final screenWidth = MediaQuery.sizeOf(context).width;
    final railWidth = screenWidth >= 1000 ? 168 : (screenWidth >= 600 ? 80 : 0);
    final isWide = screenWidth - railWidth >= 840;

    final main = <Widget>[
      if (!isMatchingMinistry ||
          (dashboardState.isSchedulesLoading &&
              dashboardState.schedules.isEmpty))
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 24.0),
          child: Center(child: CircularProgressIndicator()),
        )
      else if (dashboardState.schedulesError != null &&
          dashboardState.schedules.isEmpty)
        _buildErrorBox(
          context,
          message: dashboardState.schedulesError!,
          onRetry: () =>
              ref.read(dashboardNotifierProvider.notifier).retrySchedules(),
        )
      else if (next == null)
        _buildEmptyBox(
          context,
          icon: Icons.event_busy_outlined,
          message: 'Nenhuma próxima escala agendada.',
          actionLabel: 'Ver todas as escalas',
          onAction: () => widget.onNavigateToTab(1),
        )
      else
        NextScheduleSection(
          key: ValueKey(
            '${widget.selectedMinistry!.id}/${next.schedule.id}',
          ),
          ministryId: widget.selectedMinistry!.id,
          schedule: next.schedule,
          participant: next.participant,
          onOpenSchedule: () => _openSchedule(next.schedule),
        ),
    ];

    final side = <Widget>[
      if (widget.selectedMinistry != null)
        StudyOfWeekCard(
          key: ValueKey('study_card_${widget.selectedMinistry!.id}'),
          ministryId: widget.selectedMinistry!.id,
        ),
      _buildAnnouncementsSection(
        context,
        dashboardState,
        announcements,
        isMatchingMinistry: isMatchingMinistry,
        isAdmin: isAdmin,
      ),
      if (following.isNotEmpty) ...[
        const SizedBox(height: 24),
        SerenoSectionTitle(
          'Depois desta',
          trailing: TextButton(
            onPressed: () => widget.onNavigateToTab(1),
            child: const Text('Ver todas'),
          ),
        ),
        const SizedBox(height: 10),
        for (final schedule in following) ...[
          UpcomingScheduleCard(
            schedule: schedule,
            onTap: () => _openSchedule(schedule),
          ),
          const SizedBox(height: 10),
        ],
      ],
      if (widget.selectedMinistry != null) ...[
        const SizedBox(height: 24),
        _buildMinistryBanner(context, widget.selectedMinistry!, isDark),
      ],
      const SizedBox(height: 16),
      Align(
        alignment: Alignment.centerLeft,
        child: FilledButton.tonalIcon(
          onPressed: () => context.push('/vocal'),
          icon: const Icon(Icons.mic_none),
          label: const Text('Aquecimento vocal'),
        ),
      ),
    ];

    return SafeArea(
      child: RefreshIndicator(
        onRefresh: () {
          ref.invalidate(scheduleOverviewProvider);
          return ref.read(dashboardNotifierProvider.notifier).refresh();
        },
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1080),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(
                AppShape.mobileGutter,
                16,
                AppShape.mobileGutter,
                32,
              ),
              children: [
                SerenoScreenHeader(
                  eyebrow: widget.selectedMinistry?.name,
                  // Also with a single ministry: the sheet is where one is
                  // created or joined by code.
                  onEyebrowTap: () => MinistrySwitcherSheet.show(context),
                  title: '${greetingFor()}, $firstName',
                  titleSize: 30,
                  actions: widget.headerActions,
                ),
                const SizedBox(height: 20),
                if (isWide)
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        flex: 3,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: main,
                        ),
                      ),
                      const SizedBox(width: 24),
                      Expanded(
                        flex: 2,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: side,
                        ),
                      ),
                    ],
                  )
                else ...[
                  ...main,
                  const SizedBox(height: 24),
                  ...side,
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _openSchedule(DashboardScheduleSummary schedule) async {
    final ministryId = widget.selectedMinistry?.id;
    if (ministryId == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ScheduleDetailView(
          ministryId: ministryId,
          scheduleId: schedule.id,
          initialTitle: schedule.title,
        ),
      ),
    );
    if (!mounted || widget.selectedMinistry?.id != ministryId) return;
    // The answer or the schedule may have changed over there.
    ref.invalidate(scheduleOverviewProvider);
    await ref.read(dashboardNotifierProvider.notifier).refresh();
  }

  Widget _buildMinistryBanner(
    BuildContext context,
    Ministry ministry,
    bool isDark,
  ) {
    final theme = Theme.of(context);

    final roleBadge = Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: ministry.isAdmin
            ? theme.colorScheme.primary.withValues(alpha: 0.2)
            : theme.colorScheme.secondary.withValues(alpha: 0.2),
        borderRadius: BorderRadius.circular(4),
      ),
      child: Text(
        ministry.roleLabel.toUpperCase(),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          fontSize: 10,
          fontWeight: FontWeight.bold,
          color: ministry.isAdmin
              ? theme.colorScheme.primary
              : theme.colorScheme.secondary,
        ),
      ),
    );

    final actionButtons = <Widget>[
      TextButton.icon(
        label: const Text('Integrantes'),
        key: const ValueKey('dashboard_members_button'),
        icon: const Icon(Icons.people_outline, size: 20),
        onPressed: () {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => MembersDirectoryScreen(
                ministryId: ministry.id,
                ministryName: ministry.name,
              ),
            ),
          );
        },
      ),
      if (widget.hasMultipleMinistries)
        TextButton.icon(
          onPressed: () => MinistrySwitcherSheet.show(context),
          icon: const Icon(Icons.swap_horiz, size: 18),
          label: const Text('Trocar'),
          style: TextButton.styleFrom(
            visualDensity: VisualDensity.compact,
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          ),
        ),
    ];

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: SerenoTones.of(context).card,
        borderRadius: BorderRadius.circular(AppShape.list),
      ),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final isCompactWidth = constraints.maxWidth < 560;

          if (isCompactWidth) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    CircleAvatar(
                      radius: 20,
                      backgroundColor: theme.colorScheme.primary.withValues(
                        alpha: isDark ? 0.3 : 0.15,
                      ),
                      child: Icon(
                        Icons.church,
                        size: 20,
                        color: theme.colorScheme.primary,
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            ministry.name,
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.bold,
                            ),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 4),
                          roleBadge,
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  alignment: WrapAlignment.end,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 4,
                  runSpacing: 4,
                  children: actionButtons,
                ),
              ],
            );
          }

          return Row(
            children: [
              CircleAvatar(
                radius: 20,
                backgroundColor: theme.colorScheme.primary.withValues(
                  alpha: isDark ? 0.3 : 0.15,
                ),
                child: Icon(
                  Icons.church,
                  size: 20,
                  color: theme.colorScheme.primary,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      ministry.name,
                      style: theme.textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.bold,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 2),
                    roleBadge,
                  ],
                ),
              ),
              const SizedBox(width: 8),
              ...actionButtons,
            ],
          );
        },
      ),
    );
  }

  Future<void> _openCreateAnnouncement(
    BuildContext context,
    String ministryId,
  ) async {
    final created = await showDialog<Announcement?>(
      context: context,
      builder: (ctx) => AnnouncementFormDialog(ministryId: ministryId),
    );

    if (created != null && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Aviso "${created.title}" publicado com sucesso!'),
        ),
      );
    }
  }

  Widget _buildAnnouncementsSection(
    BuildContext context,
    DashboardState state,
    List<dynamic> announcements, {
    required bool isMatchingMinistry,
    required bool isAdmin,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SerenoSectionTitle(
          'Aviso da liderança',
          trailing: isAdmin && widget.selectedMinistry != null
              ? FilledButton.tonalIcon(
                  key: const ValueKey('create_announcement_button'),
                  onPressed: () => _openCreateAnnouncement(
                    context,
                    widget.selectedMinistry!.id,
                  ),
                  icon: const Icon(Icons.add, size: 16),
                  label: const Text('Novo Aviso'),
                )
              : null,
        ),
        const SizedBox(height: 12),

        // Section Content
        if (!isMatchingMinistry ||
            (state.isAnnouncementsLoading && announcements.isEmpty))
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24.0),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (state.announcementsError != null && announcements.isEmpty)
          _buildErrorBox(
            context,
            message: state.announcementsError!,
            onRetry: () => ref
                .read(dashboardNotifierProvider.notifier)
                .retryAnnouncements(),
          )
        else if (announcements.isEmpty)
          _buildEmptyBox(
            context,
            icon: Icons.announcement_outlined,
            message: 'Nenhum aviso publicado no momento.',
          )
        else ...[
          for (final announcement in _showAllAnnouncements
              ? announcements
              : announcements.take(2)) ...[
            AnnouncementCard(announcement: announcement),
            const SizedBox(height: 10),
          ],
          if (announcements.length > 2)
            TextButton(
              onPressed: () => setState(
                () => _showAllAnnouncements = !_showAllAnnouncements,
              ),
              child: Text(
                _showAllAnnouncements
                    ? 'Ver menos'
                    : 'Ver todos (${announcements.length})',
              ),
            ),
        ],
      ],
    );
  }

  Widget _buildEmptyBox(
    BuildContext context, {
    required IconData icon,
    required String message,
    String? actionLabel,
    VoidCallback? onAction,
  }) {
    final theme = Theme.of(context);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
      decoration: BoxDecoration(
        color: SerenoTones.of(context).card,
        borderRadius: BorderRadius.circular(AppShape.list),
      ),
      child: Column(
        children: [
          Icon(
            icon,
            size: 24,
            color: theme.colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: 10),
          Text(
            message,
            textAlign: TextAlign.center,
            style: theme.textTheme.bodyMedium?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
          if (actionLabel != null && onAction != null) ...[
            const SizedBox(height: 14),
            OutlinedButton(
              onPressed: onAction,
              style: OutlinedButton.styleFrom(
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(AppShape.control),
                ),
              ),
              child: Text(actionLabel),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildErrorBox(
    BuildContext context, {
    required String message,
    required VoidCallback onRetry,
  }) {
    final theme = Theme.of(context);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: theme.colorScheme.errorContainer,
        borderRadius: BorderRadius.circular(AppShape.list),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Icon(
                Icons.error_outline,
                color: theme.colorScheme.onErrorContainer,
                size: 20,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  message,
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: theme.colorScheme.onErrorContainer,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh, size: 16),
              label: const Text('Tentar novamente'),
              style: TextButton.styleFrom(
                foregroundColor: theme.colorScheme.onErrorContainer,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
