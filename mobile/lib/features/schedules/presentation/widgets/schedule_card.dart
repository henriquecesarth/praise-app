import 'package:flutter/material.dart';

import '../../../../app/theme/app_theme.dart';
import '../../domain/schedule.dart';
import '../../domain/schedule_presence.dart';
import 'sereno_widgets.dart';

/// Card widget for a single schedule in the list view.
class ScheduleCard extends StatelessWidget {
  final ScheduleSummary schedule;
  final VoidCallback onTap;

  /// Musical function of the signed-in user in this schedule.
  final String role;

  /// The user's answer; null when they are not on it or none was asked.
  final PresenceStatus? status;

  /// The next upcoming schedule gets the brand-colored date block.
  final bool highlighted;

  const ScheduleCard({
    super.key,
    required this.schedule,
    required this.onTap,
    this.role = '',
    this.status,
    this.highlighted = false,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final block = dateBlockParts(schedule.date);
    final songs = schedule.songsCount;
    final info = [
      schedule.formattedTime,
      role,
      if (songs > 0) '$songs ${songs == 1 ? 'música' : 'músicas'}',
    ].where((part) => part.isNotEmpty).join(' · ');
    final blockText = highlighted ? AppColors.cream : null;

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: tones.card,
        borderRadius: BorderRadius.circular(AppShape.list),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(
              children: [
                Container(
                  width: 52,
                  constraints: const BoxConstraints(minHeight: 56),
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  decoration: BoxDecoration(
                    color: highlighted ? tones.brand : tones.surface2,
                    borderRadius: BorderRadius.circular(AppShape.control),
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Text(
                        block.weekday.toUpperCase(),
                        style: TextStyle(fontSize: 10, color: blockText),
                      ),
                      Text(
                        block.day,
                        style: TextStyle(
                          fontFamily: AppFonts.display,
                          fontSize: 22,
                          height: 1.15,
                          color: blockText,
                        ),
                      ),
                      Text(
                        block.month,
                        style: TextStyle(fontSize: 10, color: blockText),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        schedule.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      if (info.isNotEmpty) ...[
                        const SizedBox(height: 3),
                        Text(
                          info,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(fontSize: 13, color: tones.muted),
                        ),
                      ],
                      if (schedule.requireConfirmation &&
                          schedule.totalParticipants > 0) ...[
                        const SizedBox(height: 2),
                        Text(
                          '${schedule.confirmedCount}/${schedule.totalParticipants} confirmados',
                          style: TextStyle(fontSize: 13, color: tones.muted),
                        ),
                      ],
                    ],
                  ),
                ),
                if (status != null) ...[
                  const SizedBox(width: 8),
                  SerenoStatusPill(status!),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
