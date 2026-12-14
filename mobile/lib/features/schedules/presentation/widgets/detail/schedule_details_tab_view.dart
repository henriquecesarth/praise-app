import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../../app/providers.dart';
import '../../../../../app/theme/app_theme.dart';
import '../../../../../core/utils/date_utils.dart';
import '../../../domain/schedule.dart';
import '../../../domain/schedule_actions.dart';
import '../../../domain/schedule_participant.dart';
import '../../../domain/schedule_presence.dart';
import '../../../../profile/presentation/person_avatar.dart';
import '../../../../repertoire/domain/song_summary.dart';
import '../../controllers/schedule_overview_providers.dart';
import '../sereno_widgets.dart';
import '../../../domain/song_timeline.dart';
import 'prep_events_section.dart';
import 'schedule_detail_header.dart';
import 'schedule_detail_surface.dart';
import 'schedule_detail_tabs.dart';

/// Detalhes tab inside Schedule Detail: note, presence answer, songs, team,
/// quick actions (Share & Google Calendar), roteiro summary, dress code and
/// history.
class ScheduleDetailsTabView extends ConsumerWidget {
  final ScheduleDetail schedule;
  final bool isConfirming;
  final String? confirmationError;
  final String? currentUserId;
  final String? currentUserName;
  final Map<String, SongSummary> summariesById;
  final ValueChanged<bool> onConfirm;
  final VoidCallback onClearConfirmationError;
  final VoidCallback onShare;
  final VoidCallback? onOpenGoogleCalendar;
  final ValueChanged<ScheduleDetailSectionTab> onNavigateTab;
  final void Function(int index, ScheduleSong song) onOpenSong;

  /// Admins add, edit and remove preparation events.
  final bool isAdmin;

  const ScheduleDetailsTabView({
    super.key,
    this.isAdmin = false,
    required this.schedule,
    required this.isConfirming,
    required this.confirmationError,
    required this.currentUserId,
    required this.currentUserName,
    required this.summariesById,
    required this.onConfirm,
    required this.onClearConfirmationError,
    required this.onShare,
    required this.onOpenGoogleCalendar,
    required this.onNavigateTab,
    required this.onOpenSong,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    final myParticipant = findUserParticipant(
      schedule.participants,
      userId: currentUserId,
      userName: currentUserName,
    );
    final isAuthenticatedUser =
        currentUserId != null && currentUserId!.trim().isNotEmpty;
    final isExplicitlyUnscheduledUser =
        isAuthenticatedUser && myParticipant == null;
    final calendarUri = buildGoogleCalendarEventUri(schedule);
    final functions = myParticipant == null
        ? const <String, String>{}
        : ref.watch(memberFunctionsProvider(schedule.ministryId)).valueOrNull ??
            const <String, String>{};
    final songs = schedule.songs;
    final multitracks =
        songs.isNotEmpty && ref.watch(ministryAudioLibraryEnabledProvider)
            ? ref
                .watch(
                  multitrackSongsProvider(
                    multitrackQuery(schedule.ministryId, songs),
                  ),
                )
                .valueOrNull
            : null;

    final confirmedCount = schedule.confirmedCount;
    final totalCount = schedule.totalParticipants;
    final notes = schedule.notes?.trim() ?? '';

    final notesBlock = notes.isEmpty
        ? null
        : Text(
            notes,
            style: TextStyle(fontSize: 15, height: 1.45, color: tones.muted),
          );
    final presence = _PresenceBanner(
      schedule: schedule,
      myParticipant: myParticipant,
      role: myParticipant == null
          ? ''
          : participantFunction(myParticipant, functions),
      isExplicitlyUnscheduledUser: isExplicitlyUnscheduledUser,
      isConfirming: isConfirming,
      error: confirmationError,
      onConfirm: onConfirm,
      onClearError: onClearConfirmationError,
    );
    final prep = schedule.prepEvents.isNotEmpty || isAdmin
        ? PrepEventsSection(
            schedule: schedule,
            participant: myParticipant,
            isAdmin: isAdmin,
          )
        : null;

    final songsBlock = songs.isEmpty
        ? null
        : Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
            const SerenoSectionTitle('Roteiro de músicas'),
            const SizedBox(height: 10),
            SerenoList(
              key: const ValueKey('schedule_details_songs_card'),
              children: [
                for (var i = 0; i < songs.length; i++)
                  SerenoSongRow(
                    number: i + 1,
                    title: songs[i].title ??
                        summariesById[songs[i].id]?.title ??
                        'Música',
                    artist: songs[i].artist,
                    songKey: songs[i].key,
                    hasMultitrack: multitracks?.contains(
                          scheduleSongAudioKey(songs[i]),
                        ) ??
                        false,
                    onTap: songs[i].id.isEmpty
                        ? null
                        : () => onOpenSong(i, songs[i]),
                  ),
              ],
            ),
            ],
          );

    // Team: who confirmed and who is still pending
    final team = Column(
            key: const ValueKey('schedule_details_confirmed_card'),
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      schedule.requireConfirmation
                          ? 'Equipe · $confirmedCount de $totalCount confirmados'
                          : 'Equipe',
                      key: const ValueKey('schedule_details_confirmed_ratio'),
                      style: const TextStyle(
                        fontFamily: AppFonts.display,
                        fontWeight: FontWeight.w600,
                        fontSize: 19,
                      ),
                    ),
                  ),
                  if (totalCount > 0)
                    TextButton(
                      onPressed: () =>
                          onNavigateTab(ScheduleDetailSectionTab.participants),
                      child: const Text('Ver todos'),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              if (totalCount == 0)
                Text(
                  'Nenhum participante escalado até o momento.',
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: tones.muted,
                  ),
                )
              else
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final p in schedule.participants)
                      SerenoMemberChip(
                        name: p.name,
                        avatar: (initials) => ParticipantAvatar(
                          ministryId: schedule.ministryId,
                          memberId: p.memberId ?? p.id,
                          radius: 14,
                          fallback: initials,
                        ),
                        // Without a request there is nothing pending.
                        confirmed:
                            schedule.requireConfirmation ? p.confirmed : true,
                      ),
                  ],
                ),
            ],
          );

    // Quick actions row: Share + Google Calendar
    final actions = LayoutBuilder(
            builder: (context, constraints) {
              final hasCalendar =
                  calendarUri != null && onOpenGoogleCalendar != null;
              final sideBySide = hasCalendar && constraints.maxWidth >= 330;

              final shareButton = SizedBox(
                height: 44,
                child: OutlinedButton.icon(
                  key: const ValueKey('schedule_share_button'),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                  ),
                  onPressed: onShare,
                  icon: const Icon(Icons.share_outlined, size: 18),
                  label: const Text(
                    'Compartilhar',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              );

              final calendarButton = hasCalendar
                  ? SizedBox(
                      height: 44,
                      child: OutlinedButton.icon(
                        key: const ValueKey('schedule_google_calendar_button'),
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                        ),
                        onPressed: onOpenGoogleCalendar,
                        icon: const Icon(Icons.event_outlined, size: 18),
                        label: const Text(
                          'Google Agenda',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    )
                  : null;

              if (sideBySide) {
                return Row(
                  children: [
                    Expanded(child: shareButton),
                    const SizedBox(width: 8),
                    Expanded(child: calendarButton!),
                  ],
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  shareButton,
                  if (calendarButton != null) ...[
                    const SizedBox(height: 8),
                    calendarButton,
                  ],
                ],
              );
            },
          );

    // Roteiro summary card
    final roteiro = ScheduleDetailSectionCard(
            cardKey: const ValueKey('schedule_details_order_summary_card'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ScheduleDetailCardHeading(
                  icon: Icons.format_list_numbered_rounded,
                  title: 'Roteiro',
                  trailing: Text(
                    '${schedule.timeline.length} ${schedule.timeline.length == 1 ? 'item' : 'itens'}',
                    style: theme.textTheme.labelMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                      color: theme.colorScheme.primary,
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                if (schedule.timeline.isEmpty)
                  Text(
                    'Nenhum momento no roteiro desta escala.',
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  )
                else ...[
                  for (var i = 0; i < schedule.timeline.length && i < 3; i++)
                    Builder(
                      builder: (_) {
                        final item = schedule.timeline[i];
                        final songSlot = isSongSlot(item)
                            ? schedule.timeline.take(i).where(isSongSlot).length
                            : -1;
                        final resolved = songSlot >= 0
                            ? resolveTimelineSong(
                                item,
                                songSlot,
                                schedule.songs,
                              )
                            : null;
                        return Padding(
                          padding: const EdgeInsets.symmetric(vertical: 3),
                          child: Row(
                            children: [
                              Container(
                                width: 22,
                                height: 22,
                                alignment: Alignment.center,
                                decoration: BoxDecoration(
                                  color: theme.colorScheme.primaryContainer
                                      .withValues(alpha: 0.65),
                                  borderRadius: BorderRadius.circular(6),
                                ),
                                child: Text(
                                  '${i + 1}',
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    fontWeight: FontWeight.w700,
                                    color:
                                        theme.colorScheme.onPrimaryContainer,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  resolved?.title ?? item.title,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: theme.textTheme.bodyMedium,
                                ),
                              ),
                              if (item.time?.isNotEmpty == true) ...[
                                const SizedBox(width: 8),
                                Text(
                                  item.time!,
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    color: theme.colorScheme.onSurfaceVariant,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        );
                      },
                    ),
                  const SizedBox(height: 6),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton.icon(
                      onPressed: () =>
                          onNavigateTab(ScheduleDetailSectionTab.order),
                      icon: const Icon(Icons.arrow_forward_rounded, size: 16),
                      label: const Text('Ver roteiro completo'),
                    ),
                  ),
                ],
              ],
            ),
          );

    final clothing = _ClothingCard(
      pieces: schedule.clothingPieces,
      palette: schedule.colorPalette,
    );
    // History card (real createdAt / updatedAt timestamps only)
    final history = _HistoryCard(schedule: schedule);

    List<Widget> spaced(List<Widget?> items, double gap) {
      final present = items.whereType<Widget>().toList();
      return [
        for (var i = 0; i < present.length; i++) ...[
          if (i > 0) SizedBox(height: gap),
          present[i],
        ],
      ];
    }

    // The width decides, not the orientation: two columns from 840 dp of
    // available width (tablet landscape), one column below. Reading order is
    // kept: the left column reads first, then the right one.
    return LayoutBuilder(
      builder: (context, constraints) {
        final twoColumns = constraints.maxWidth >= kScheduleTwoColumnWidth;
        return SingleChildScrollView(
          key: const ValueKey('schedule_details_scroll'),
          padding: EdgeInsets.fromLTRB(
            AppShape.mobileGutter,
            8,
            AppShape.mobileGutter,
            100 + MediaQuery.paddingOf(context).bottom,
          ),
          child: twoColumns
              ? Column(
                  key: const ValueKey('schedule_details_two_columns'),
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (notesBlock != null) ...[
                      notesBlock,
                      const SizedBox(height: 16),
                    ],
                    presence,
                    const SizedBox(height: 24),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: Column(
                            key: const ValueKey('schedule_details_column_left'),
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: spaced([prep, songsBlock, team], 24),
                          ),
                        ),
                        const SizedBox(width: 24),
                        Expanded(
                          child: Column(
                            key:
                                const ValueKey('schedule_details_column_right'),
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: spaced(
                              [actions, roteiro, clothing, history],
                              12,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ],
                )
              : Column(
                  key: const ValueKey('schedule_details_one_column'),
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (notesBlock != null) ...[
                      notesBlock,
                      const SizedBox(height: 16),
                    ],
                    presence,
                    if (prep != null) ...[const SizedBox(height: 24), prep],
                    if (songsBlock != null) ...[
                      const SizedBox(height: 24),
                      songsBlock,
                    ],
                    const SizedBox(height: 24),
                    team,
                    const SizedBox(height: 24),
                    actions,
                    const SizedBox(height: 12),
                    roteiro,
                    const SizedBox(height: 12),
                    clothing,
                    const SizedBox(height: 12),
                    history,
                  ],
                ),
        );
      },
    );
  }
}

/// Available width (dp) from which the schedule detail uses two columns.
const double kScheduleTwoColumnWidth = 840;

/// Status strip of the user's own presence. Once answered, the buttons stay
/// behind "Alterar".
class _PresenceBanner extends StatefulWidget {
  final ScheduleDetail schedule;
  final ScheduleParticipant? myParticipant;
  final String role;
  final bool isExplicitlyUnscheduledUser;
  final bool isConfirming;
  final String? error;
  final ValueChanged<bool> onConfirm;
  final VoidCallback onClearError;

  const _PresenceBanner({
    required this.schedule,
    required this.myParticipant,
    required this.role,
    required this.isExplicitlyUnscheduledUser,
    required this.isConfirming,
    required this.error,
    required this.onConfirm,
    required this.onClearError,
  });

  @override
  State<_PresenceBanner> createState() => _PresenceBannerState();
}

class _PresenceBannerState extends State<_PresenceBanner> {
  bool _changing = false;

  @override
  void didUpdateWidget(_PresenceBanner oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.schedule.id != widget.schedule.id ||
        oldWidget.myParticipant?.confirmed != widget.myParticipant?.confirmed) {
      _changing = false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    final participant = widget.myParticipant;
    // Same rule as the web: no request, no presence strip.
    if (!widget.schedule.requireConfirmation) return const SizedBox.shrink();
    if (!widget.schedule.isUpcoming()) {
      return Text(
        'Escala encerrada — confirmação não disponível.',
        style: theme.textTheme.bodySmall?.copyWith(color: tones.muted),
      );
    }
    if (widget.isExplicitlyUnscheduledUser) {
      return Text(
        'Você não está escalado nesta escala.',
        key: const ValueKey('not_scheduled_participant_notice'),
        style: theme.textTheme.bodySmall?.copyWith(color: tones.muted),
      );
    }

    final answer = participant?.confirmed;
    final (background, foreground, message) = switch (answer) {
      true => (
          tones.successContainer,
          tones.onSuccessContainer,
          'Você confirmou presença'
        ),
      false => (
          tones.surface2,
          theme.colorScheme.error,
          'Você informou que não vai'
        ),
      null => (
          tones.pendingContainer,
          tones.onPendingContainer,
          'Sua presença está pendente'
        ),
    };
    final showButtons = answer == null || _changing || widget.error != null;

    return Container(
      key: const ValueKey('schedule_details_confirmation_card'),
      padding: const EdgeInsets.fromLTRB(16, 8, 12, 12),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(AppShape.control),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ConstrainedBox(
            constraints: const BoxConstraints(
              minHeight: AppShape.minTouchTarget,
            ),
            child: Row(
              children: [
                Expanded(
                  child: Text(
                    widget.role.isEmpty ? message : '$message · ${widget.role}',
                    key: const ValueKey('my_confirmation_status_badge'),
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: foreground,
                    ),
                  ),
                ),
                if (answer != null)
                  TextButton(
                    key: const ValueKey('change_confirmation_button'),
                    onPressed: () => setState(() => _changing = !_changing),
                    style: TextButton.styleFrom(
                      foregroundColor: foreground,
                      textStyle: const TextStyle(
                        fontFamily: AppFonts.body,
                        fontWeight: FontWeight.w600,
                        decoration: TextDecoration.underline,
                      ),
                    ),
                    child: const Text('Alterar'),
                  ),
              ],
            ),
          ),
          if (widget.error != null)
            Row(
              children: [
                Expanded(
                  child: Text(
                    widget.error!,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.error,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Fechar aviso',
                  icon: Icon(
                    Icons.close,
                    size: 16,
                    color: theme.colorScheme.error,
                  ),
                  onPressed: widget.onClearError,
                ),
              ],
            ),
          if (showButtons) ...[
            const SizedBox(height: 4),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 44,
                    child: FilledButton(
                      onPressed: widget.isConfirming
                          ? null
                          : () => widget.onConfirm(true),
                      style: FilledButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        backgroundColor: tones.accent,
                        foregroundColor: tones.onAccent,
                      ),
                      child: Text(
                        widget.isConfirming ? 'Confirmando...' : 'Confirmar',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: SizedBox(
                    height: 44,
                    child: OutlinedButton(
                      onPressed: widget.isConfirming
                          ? null
                          : () => widget.onConfirm(false),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        foregroundColor: foreground,
                        side: BorderSide(
                          color: foreground.withValues(alpha: 0.5),
                        ),
                      ),
                      child: const Text(
                        'Não vou',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _ColorSwatch extends StatelessWidget {
  final Color color;
  final Key? swatchKey;

  const _ColorSwatch(this.color, {this.swatchKey});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Cor da equipe',
      child: Container(
        key: swatchKey,
        width: 44,
        height: 44,
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: Theme.of(context).colorScheme.outline),
        ),
      ),
    );
  }
}

class _ClothingCard extends StatelessWidget {
  final List<ScheduleClothingPiece> pieces;
  final String? palette;

  const _ClothingCard({
    required this.pieces,
    this.palette,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final color = parseScheduleColor(palette);
    final legacyLabel = palette?.trim();

    return ScheduleDetailSectionCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const ScheduleDetailCardHeading(
            icon: Icons.checkroom_outlined,
            title: 'Vestimenta',
          ),
          const SizedBox(height: 12),
          if (color != null)
            Row(
              children: [
                _ColorSwatch(
                  color,
                  swatchKey: const ValueKey('schedule_palette_swatch'),
                ),
                const SizedBox(width: 12),
                const Expanded(child: Text('Cor da equipe')),
              ],
            )
          else if (legacyLabel != null &&
              legacyLabel.isNotEmpty &&
              !legacyLabel.startsWith('#'))
            Text(legacyLabel, style: theme.textTheme.bodyMedium)
          else
            Text(
              'Cor da equipe não definida',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          for (final piece in pieces) ...[
            const SizedBox(height: 12),
            Text(
              piece.description.isEmpty ? piece.name : piece.description,
              style: theme.textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w500,
              ),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final value in piece.colors.isNotEmpty
                    ? piece.colors
                    : [if (piece.colorHex != null) piece.colorHex!])
                  if (parseScheduleColor(value) case final Color parsed)
                    _ColorSwatch(parsed),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _HistoryCard extends StatelessWidget {
  final ScheduleDetail schedule;

  const _HistoryCard({required this.schedule});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final created = AppDateUtils.formatTimestampPtBR(schedule.createdAt);
    final updated = AppDateUtils.formatTimestampPtBR(schedule.updatedAt);
    final hasAny = created.isNotEmpty || updated.isNotEmpty;
    final updatedDiffers =
        updated.isNotEmpty && updated != created;

    return ScheduleDetailSectionCard(
      cardKey: const ValueKey('schedule_details_history_card'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const ScheduleDetailCardHeading(
            icon: Icons.history_rounded,
            title: 'Histórico de alterações',
          ),
          const SizedBox(height: 10),
          if (!hasAny)
            Text(
              'Nenhuma alteração registrada ainda.',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            )
          else ...[
            if (created.isNotEmpty)
              _HistoryRow(
                icon: Icons.add_circle_outline_rounded,
                label: 'Escala criada em $created',
              ),
            if (updatedDiffers) ...[
              const SizedBox(height: 6),
              _HistoryRow(
                icon: Icons.edit_calendar_outlined,
                label: 'Última atualização em $updated',
              ),
            ],
          ],
        ],
      ),
    );
  }
}

class _HistoryRow extends StatelessWidget {
  final IconData icon;
  final String label;

  const _HistoryRow({
    required this.icon,
    required this.label,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      children: [
        Icon(icon, size: 15, color: theme.colorScheme.onSurfaceVariant),
        const SizedBox(width: 8),
        Expanded(
          child: Text(
            label,
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ),
      ],
    );
  }
}
