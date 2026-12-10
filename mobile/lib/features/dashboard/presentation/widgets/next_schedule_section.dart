import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../app/providers.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../../core/errors/app_failure.dart';
import '../../../push_notifications/presentation/push_permission_prompt.dart';
import '../../../repertoire/presentation/views/song_detail_view.dart';
import '../../../schedules/domain/schedule.dart';
import '../../../schedules/domain/schedule_participant.dart';
import '../../../schedules/domain/schedule_presence.dart';
import '../../../schedules/domain/schedule_song_sequence.dart';
import '../../../schedules/presentation/controllers/schedule_overview_providers.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/dashboard_schedule_summary.dart';

/// Green card of the next schedule, with the presence answer, followed by its
/// songs.
class NextScheduleSection extends ConsumerStatefulWidget {
  final String ministryId;
  final DashboardScheduleSummary schedule;

  /// The signed-in user in this schedule, when there is one.
  final ScheduleParticipant? participant;
  final VoidCallback onOpenSchedule;

  const NextScheduleSection({
    super.key,
    required this.ministryId,
    required this.schedule,
    required this.participant,
    required this.onOpenSchedule,
  });

  @override
  ConsumerState<NextScheduleSection> createState() =>
      _NextScheduleSectionState();
}

class _NextScheduleSectionState extends ConsumerState<NextScheduleSection> {
  bool _saving = false;

  ScheduleKey get _key =>
      (ministryId: widget.ministryId, scheduleId: widget.schedule.id);

  Future<void> _answer(bool confirmed) async {
    setState(() => _saving = true);
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref
          .read(scheduleRepositoryProvider)
          .confirmParticipation(widget.ministryId, _key.scheduleId, confirmed);
      // Gone when the ministry or the session changed meanwhile.
      if (!mounted) return;
      ref.invalidate(scheduleOverviewProvider(_key));
      await ref.read(dashboardNotifierProvider.notifier).refresh();
      // Not awaited: the card must not stay busy while the invite is open.
      if (confirmed && mounted) {
        unawaited(offerPushAfterConfirmation(context, ref));
      }
    } catch (error) {
      if (!mounted) return;
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            error is AppFailure
                ? error.message
                : 'Não foi possível registrar sua resposta.',
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _openSong(ScheduleDetail detail, int index) {
    final song = detail.songs[index];
    final sequence = ScheduleSongSequenceContext.fromScheduleSongs(
      ministryId: widget.ministryId,
      scheduleId: detail.id,
      songs: detail.songs,
      initialScheduleSlotIndex: index,
    );
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SongDetailView(
          ministryId: widget.ministryId,
          songId: song.id,
          initialTitle: song.title,
          initialVersionId: song.versionId,
          backLabel: 'Voltar',
          scheduleSequence: sequence.isEmpty ? null : sequence,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final overview = ref.watch(scheduleOverviewProvider(_key));
    final detail = overview.valueOrNull;
    final participant = detail == null
        ? widget.participant
        : findUserParticipant(
            detail.participants,
            userId: ref.watch(authNotifierProvider).user?.id,
            userName: ref.watch(authNotifierProvider).user?.name,
          );
    final functions = participant == null
        ? const <String, String>{}
        : ref.watch(memberFunctionsProvider(widget.ministryId)).valueOrNull ??
            const <String, String>{};
    final songs = detail?.songs ?? const <ScheduleSong>[];
    final multitracks = songs.isNotEmpty &&
            ref.watch(ministryAudioLibraryEnabledProvider)
        ? ref
            .watch(
              multitrackSongsProvider(
                multitrackQuery(widget.ministryId, songs),
              ),
            )
            .valueOrNull
        : null;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _card(context, detail, participant, functions, multitracks),
        if (overview.hasError && !overview.isLoading) ...[
          const SizedBox(height: 10),
          Row(
            children: [
              const Expanded(
                child: Text('Não foi possível carregar os detalhes da escala.'),
              ),
              TextButton(
                onPressed: () =>
                    ref.invalidate(scheduleOverviewProvider(_key)),
                child: const Text('Tentar novamente'),
              ),
            ],
          ),
        ],
        if (detail != null && songs.isNotEmpty) ...[
          const SizedBox(height: 24),
          const SerenoSectionTitle('Repertório do culto'),
          const SizedBox(height: 10),
          SerenoList(
            children: [
              for (var i = 0; i < songs.length; i++)
                SerenoSongRow(
                  number: i + 1,
                  title: songs[i].title ?? 'Música',
                  artist: songs[i].artist,
                  songKey: songs[i].key,
                  hasMultitrack: multitracks?.contains(
                        scheduleSongAudioKey(songs[i]),
                      ) ??
                      false,
                  onTap: songs[i].id.isEmpty
                      ? null
                      : () => _openSong(detail, i),
                ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _card(
    BuildContext context,
    ScheduleDetail? detail,
    ScheduleParticipant? participant,
    Map<String, String> functions,
    Set<String>? multitracks,
  ) {
    final tones = SerenoTones.of(context);
    final schedule = widget.schedule;
    final roster = detail?.participants ??
        [for (final p in schedule.participants) p.asParticipant];
    final confirmed = roster.where((p) => p.confirmed == true).length;
    final songCount = detail?.songs.length ?? schedule.songsCount;
    final role = participant == null
        ? ''
        : participantFunction(participant, functions);
    final canAnswer =
        participant != null && (detail?.requireConfirmation ?? false);
    final when = [
      formatLongScheduleDate(schedule.date, schedule.time),
      if (role.isNotEmpty) role,
    ].join(' · ');

    return Material(
      key: const ValueKey('dashboard_next_schedule_card'),
      color: tones.brand,
      borderRadius: BorderRadius.circular(AppShape.card),
      clipBehavior: Clip.antiAlias,
      child: Padding(
        padding: const EdgeInsets.all(22),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: SerenoLabel(
                    participant == null
                        ? 'Próxima escala'
                        : 'Sua próxima escala',
                    color: AppColors.onBrandSecondary,
                  ),
                ),
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: AppColors.cream.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    daysUntilLabel(schedule.date),
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.cream,
                    ),
                  ),
                ),
              ],
            ),
            InkWell(
              onTap: widget.onOpenSchedule,
              borderRadius: BorderRadius.circular(8),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      schedule.title,
                      style: const TextStyle(
                        fontFamily: AppFonts.display,
                        fontSize: 26,
                        height: 1.2,
                        color: AppColors.cream,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      when,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.onBrandSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 4),
            Wrap(
              spacing: 20,
              runSpacing: 8,
              children: [
                _Stat('$songCount', songCount == 1 ? 'música' : 'músicas'),
                if (multitracks != null && multitracks.isNotEmpty)
                  _Stat('${multitracks.length}', 'com multitrack'),
                if (roster.isNotEmpty && (detail?.requireConfirmation ?? false))
                  _Stat('$confirmed de ${roster.length}', 'confirmados'),
              ],
            ),
            if (canAnswer) ...[
              const SizedBox(height: 16),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  FilledButton(
                    key: const ValueKey('dashboard_confirm_button'),
                    onPressed: _saving || participant.confirmed == true
                        ? null
                        : () => _answer(true),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, AppShape.minTouchTarget),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      backgroundColor: tones.accent,
                      foregroundColor: tones.onAccent,
                      disabledBackgroundColor: tones.successContainer,
                      disabledForegroundColor: tones.onSuccessContainer,
                    ),
                    child: Text(
                      participant.confirmed == true
                          ? 'Presença confirmada'
                          : 'Confirmar presença',
                    ),
                  ),
                  OutlinedButton(
                    key: const ValueKey('dashboard_decline_button'),
                    onPressed: _saving || participant.confirmed == false
                        ? null
                        : () => _answer(false),
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(0, AppShape.minTouchTarget),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      foregroundColor: AppColors.cream,
                      disabledForegroundColor: AppColors.onBrandSecondary,
                      side: BorderSide(
                        color: AppColors.cream.withValues(alpha: 0.4),
                      ),
                    ),
                    child: const Text('Não poderei'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  final String value;
  final String label;

  const _Stat(this.value, this.label);

  @override
  Widget build(BuildContext context) {
    return MergeSemantics(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value,
            style: const TextStyle(
              fontFamily: AppFonts.display,
              fontSize: 22,
              color: AppColors.cream,
            ),
          ),
          Text(
            label,
            style: const TextStyle(
              fontSize: 12,
              color: AppColors.onBrandSecondary,
            ),
          ),
        ],
      ),
    );
  }
}
