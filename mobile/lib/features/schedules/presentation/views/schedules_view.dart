import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../ministry_context/presentation/widgets/ministry_switcher_sheet.dart';
import '../../domain/schedule_presence.dart';
import '../controllers/schedule_overview_providers.dart';
import '../widgets/sereno_widgets.dart';
import '../../../availability/presentation/views/my_availability_screen.dart';
import '../../domain/schedule.dart';
import '../controllers/schedule_list_controller.dart';
import '../widgets/schedule_card.dart';
import 'schedule_detail_view.dart';
import 'schedule_form_screen.dart';

/// Member-facing Escalas list screen with Próximas / Passadas tabs.
class SchedulesView extends ConsumerStatefulWidget {
  final String? ministryId;

  /// Shell actions shown beside the title (notifications).
  final List<Widget> headerActions;

  const SchedulesView({
    super.key,
    required this.ministryId,
    this.headerActions = const [],
  });

  @override
  ConsumerState<SchedulesView> createState() => _SchedulesViewState();
}

class _SchedulesViewState extends ConsumerState<SchedulesView>
    with SingleTickerProviderStateMixin {
  late final TabController _tabController;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load();
    });
  }

  @override
  void didUpdateWidget(SchedulesView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ministryId != widget.ministryId) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _load();
      });
    }
  }

  void _load() {
    final ministryId = widget.ministryId;
    if (ministryId != null) {
      ref
          .read(scheduleListNotifierProvider.notifier)
          .loadForMinistry(ministryId);
    }
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  void _openCreateSchedule(BuildContext context) {
    if (widget.ministryId == null) return;
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ScheduleFormScreen(
          ministryId: widget.ministryId!,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(scheduleListNotifierProvider);
    final ministryContext = ref.watch(ministryContextNotifierProvider);
    final activeMinistry = ministryContext.selectedMinistry;
    final isMatchingTenant = widget.ministryId != null &&
        activeMinistry != null &&
        activeMinistry.id == widget.ministryId;
    final isAdmin = isMatchingTenant && activeMinistry.isAdmin;
    final isWide = MediaQuery.sizeOf(context).width >= 600;

    final isMatchingMinistry = state.ministryId == widget.ministryId;

    Widget content;

    if (widget.ministryId == null) {
      content = const _CenteredInfo(
        icon: Icons.church_outlined,
        message: 'Selecione um ministério para ver as escalas.',
      );
    } else if (!isMatchingMinistry || state.isLoading) {
      content = const Center(child: CircularProgressIndicator());
    } else if (state.error != null) {
      content = _ErrorState(
        message: state.error!,
        onRetry: () => ref.read(scheduleListNotifierProvider.notifier).retry(),
      );
    } else {
      content = _TabContent(
        tabController: _tabController,
        listState: state,
        ministryId: widget.ministryId!,
        isWide: isWide,
        onRefresh: () =>
            ref.read(scheduleListNotifierProvider.notifier).refresh(),
      );
    }

    final tones = SerenoTones.of(context);
    final showControls = widget.ministryId != null &&
        isMatchingMinistry &&
        !state.isLoading &&
        state.error == null;

    return Scaffold(
      backgroundColor: Colors.transparent,
      body: SafeArea(
        child: Column(
          children: [
            Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 900),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(
                    AppShape.mobileGutter,
                    16,
                    12,
                    0,
                  ),
                  child: SerenoScreenHeader(
                    eyebrow: isMatchingTenant ? activeMinistry.name : null,
                    onEyebrowTap: ministryContext.availableMinistries.length > 1
                        ? () => MinistrySwitcherSheet.show(context)
                        : null,
                    title: 'Escalas',
                    actions: [
                      ...widget.headerActions,
                      if (showControls)
                        IconButton(
                          icon: const Icon(Icons.event_busy_outlined),
                          tooltip: 'Minha Indisponibilidade',
                          onPressed: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => MyAvailabilityScreen(
                                  ministryId: widget.ministryId!,
                                ),
                              ),
                            );
                          },
                        ),
                      if (showControls && isAdmin)
                        IconButton.filled(
                          key: const ValueKey('create_schedule_header_button'),
                          icon: const Icon(Icons.add),
                          tooltip: 'Nova escala',
                          style: IconButton.styleFrom(
                            backgroundColor: tones.accent,
                            foregroundColor: tones.onAccent,
                          ),
                          onPressed: () => _openCreateSchedule(context),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            if (showControls)
              Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 900),
                  child: Container(
                    margin: const EdgeInsets.fromLTRB(
                      AppShape.mobileGutter,
                      14,
                      AppShape.mobileGutter,
                      2,
                    ),
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: tones.surface2,
                      borderRadius: BorderRadius.circular(AppShape.control),
                    ),
                    child: TabBar(
                      controller: _tabController,
                      dividerColor: Colors.transparent,
                      indicatorSize: TabBarIndicatorSize.tab,
                      indicator: BoxDecoration(
                        color: tones.card,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      labelColor: Theme.of(context).colorScheme.onSurface,
                      unselectedLabelColor: tones.muted,
                      tabs: [
                        Tab(
                          height: 40,
                          text:
                              'Próximas (${state.upcomingSchedules().length})',
                        ),
                        Tab(
                          height: 40,
                          text: 'Passadas (${state.pastSchedules().length})',
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            Expanded(child: content),
          ],
        ),
      ),
      floatingActionButton: isAdmin && widget.ministryId != null
          ? FloatingActionButton.extended(
              key: const ValueKey('create_schedule_fab'),
              backgroundColor: SerenoTones.of(context).accent,
              foregroundColor: SerenoTones.of(context).onAccent,
              onPressed: () => _openCreateSchedule(context),
              icon: const Icon(Icons.add),
              label: const Text('Nova escala'),
            )
          : null,
    );
  }
}

class _TabContent extends ConsumerWidget {
  final TabController tabController;
  final ScheduleListState listState;
  final String ministryId;
  final bool isWide;
  final Future<void> Function() onRefresh;

  const _TabContent({
    required this.tabController,
    required this.listState,
    required this.ministryId,
    required this.isWide,
    required this.onRefresh,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authNotifierProvider).user;
    final upcoming = listState.upcomingSchedules();
    final past = listState.pastSchedules();

    final isOnAny = listState.schedules.any(
      (s) =>
          findUserParticipant(
            s.participants,
            userId: user?.id,
            userName: user?.name,
          ) !=
          null,
    );
    final functions = isOnAny
        ? ref.watch(memberFunctionsProvider(ministryId)).valueOrNull ??
            const <String, String>{}
        : const <String, String>{};

    ScheduleCard card(ScheduleSummary schedule, bool highlighted) {
      final participant = findUserParticipant(
        schedule.participants,
        userId: user?.id,
        userName: user?.name,
      );
      return ScheduleCard(
        schedule: schedule,
        highlighted: highlighted,
        role: participant == null
            ? ''
            : participantFunction(participant, functions),
        status: participant == null || !schedule.requireConfirmation
            ? null
            : PresenceStatus.of(participant.confirmed),
        onTap: () async {
          await Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => ScheduleDetailView(
                ministryId: ministryId,
                scheduleId: schedule.id,
                initialTitle: schedule.title,
              ),
            ),
          );
          // The answer or the schedule may have changed over there. The
          // screen is gone when the session or the ministry changed.
          if (!context.mounted ||
              ref.read(authNotifierProvider).user?.id != user?.id ||
              ref.read(scheduleListNotifierProvider).ministryId !=
                  ministryId) {
            return;
          }
          await onRefresh();
        },
      );
    }

    return TabBarView(
      controller: tabController,
      children: [
        _ScheduleTab(
          schedules: upcoming,
          emptyMessage: 'Nenhuma escala próxima encontrada.',
          emptyIcon: Icons.event_available_outlined,
          cardFor: (schedule, index) => card(schedule, index == 0),
          isWide: isWide,
          onRefresh: onRefresh,
          isRefreshing: listState.isRefreshing,
        ),
        _ScheduleTab(
          schedules: past,
          emptyMessage: 'Nenhuma escala anterior registrada.',
          emptyIcon: Icons.history_outlined,
          cardFor: (schedule, index) => card(schedule, false),
          isWide: isWide,
          onRefresh: onRefresh,
          isRefreshing: listState.isRefreshing,
        ),
      ],
    );
  }
}

class _ScheduleTab extends StatelessWidget {
  final List<ScheduleSummary> schedules;
  final String emptyMessage;
  final IconData emptyIcon;
  final Widget Function(ScheduleSummary schedule, int index) cardFor;
  final bool isWide;
  final Future<void> Function() onRefresh;
  final bool isRefreshing;

  const _ScheduleTab({
    required this.schedules,
    required this.emptyMessage,
    required this.emptyIcon,
    required this.cardFor,
    required this.isWide,
    required this.onRefresh,
    required this.isRefreshing,
  });

  @override
  Widget build(BuildContext context) {
    if (schedules.isEmpty) {
      return RefreshIndicator(
        onRefresh: onRefresh,
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          child: SizedBox(
            height: 400,
            child: _CenteredInfo(icon: emptyIcon, message: emptyMessage),
          ),
        ),
      );
    }

    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 900),
        child: RefreshIndicator(
          onRefresh: onRefresh,
          child: ListView.builder(
            padding: const EdgeInsets.fromLTRB(
              AppShape.mobileGutter,
              12,
              AppShape.mobileGutter,
              96,
            ),
            itemCount: schedules.length,
            itemBuilder: (context, index) => cardFor(schedules[index], index),
          ),
        ),
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(Icons.error_outline_rounded,
                size: 48, color: theme.colorScheme.error),
            const SizedBox(height: 16),
            Text(
              message,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium,
            ),
            const SizedBox(height: 20),
            FilledButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('Tentar novamente'),
            ),
          ],
        ),
      ),
    );
  }
}

class _CenteredInfo extends StatelessWidget {
  final IconData icon;
  final String message;

  const _CenteredInfo({required this.icon, required this.message});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon,
                size: 48,
                color: theme.colorScheme.onSurface.withValues(alpha: 0.4)),
            const SizedBox(height: 16),
            Text(
              message,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurface.withValues(alpha: 0.6),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
