import 'package:flutter/material.dart';
import '../../domain/dashboard_schedule_summary.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';

/// Card displaying an upcoming schedule summary on the dashboard.
class UpcomingScheduleCard extends StatelessWidget {
  final DashboardScheduleSummary schedule;
  final VoidCallback? onTap;

  const UpcomingScheduleCard({
    super.key,
    required this.schedule,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    final weeksLabel = schedule.weeksUntil();

    Color? paletteColor;
    if (schedule.colorPalette != null && schedule.colorPalette!.isNotEmpty) {
      try {
        final hex = schedule.colorPalette!.replaceAll('#', '');
        if (hex.length == 6) {
          paletteColor = Color(int.parse('FF$hex', radix: 16));
        }
      } catch (_) {}
    }

    return Card(
      elevation: 0,
      clipBehavior: Clip.antiAlias,
      shape: serenoCardShape,
      color: tones.card,
      child: InkWell(
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Accent color strip if palette or primary is present
              Container(
                width: 6,
                color: paletteColor ?? tones.brand,
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.all(16.0),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // Header: Title & Relative Tag
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              schedule.title,
                              style: theme.textTheme.titleMedium?.copyWith(
                                fontWeight: FontWeight.bold,
                              ),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          if (weeksLabel.isNotEmpty) ...[
                            const SizedBox(width: 8),
                            Flexible(
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: tones.surface2,
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Text(
                                  weeksLabel,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: theme.textTheme.labelSmall?.copyWith(
                                    fontWeight: FontWeight.bold,
                                    color: theme.colorScheme.onSurface,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 8),

                      // Date & Time
                      Row(
                        children: [
                          Icon(
                            Icons.schedule_outlined,
                            size: 16,
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              schedule.formattedDateTime,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.bodyMedium?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),

                      // Stats Chips Row
                      Wrap(
                        spacing: 8,
                        runSpacing: 6,
                        children: [
                          _buildChip(
                            context,
                            icon: Icons.group_outlined,
                            label:
                                '${schedule.totalParticipants} integrante${schedule.totalParticipants != 1 ? 's' : ''}',
                          ),
                          if (schedule.confirmedCount > 0)
                            _buildChip(
                              context,
                              icon: Icons.check_circle_outline,
                              label:
                                  '${schedule.confirmedCount} confirmado${schedule.confirmedCount != 1 ? 's' : ''}',
                              color: tones.onSuccessContainer,
                              background: tones.successContainer,
                            ),
                          if (schedule.songsCount > 0)
                            _buildChip(
                              context,
                              icon: Icons.music_note_outlined,
                              label:
                                  '${schedule.songsCount} música${schedule.songsCount != 1 ? 's' : ''}',
                              color: theme.colorScheme.secondary,
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              // Trailing arrow affordance
              Padding(
                padding: const EdgeInsets.only(right: 12.0),
                child: Center(
                  child: Icon(
                    Icons.chevron_right,
                    size: 24,
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildChip(
    BuildContext context, {
    required IconData icon,
    required String label,
    Color? color,
    Color? background,
  }) {
    final theme = Theme.of(context);
    final effectiveColor = color ?? theme.colorScheme.onSurfaceVariant;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: background ?? SerenoTones.of(context).surface2,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: effectiveColor),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.labelSmall?.copyWith(
                color: effectiveColor,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
