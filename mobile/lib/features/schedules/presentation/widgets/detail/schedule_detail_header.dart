import 'package:flutter/material.dart';
import '../../../../../app/theme/app_theme.dart';
import '../../../../../core/utils/date_utils.dart';
import '../../../domain/schedule.dart';
import '../sereno_widgets.dart';

/// Parses valid hex palette strings stored on schedule documents safely.
Color? parseScheduleColor(String? value) {
  final text = value?.trim() ?? '';
  if (!RegExp(r'^#?[0-9a-fA-F]{3}$|^#?[0-9a-fA-F]{6}$').hasMatch(text)) {
    return null;
  }
  var hex = text.replaceFirst('#', '');
  if (hex.length == 3) {
    hex = hex.split('').map((c) => '$c$c').join();
  }
  return Color(int.parse('FF$hex', radix: 16));
}

/// Top summary panel displaying schedule title, weekday, full date, time,
/// relative indicator, and status badges inside LouvAIO's color system.
class ScheduleDetailHeader extends StatelessWidget {
  final ScheduleDetail schedule;

  const ScheduleDetailHeader({
    super.key,
    required this.schedule,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    final accentColor =
        parseScheduleColor(schedule.colorPalette) ?? theme.colorScheme.secondary;
    final weekday = AppDateUtils.formatWeekdayPtBR(schedule.date);
    final fullDate = AppDateUtils.formatFullDatePtBR(schedule.date);
    final relativeLabel = AppDateUtils.formatRelativeDaysLabel(schedule.date);
    final dateLine = [
      if (weekday.isNotEmpty) weekday,
      if (fullDate.isNotEmpty) fullDate,
    ].join(', ');

    return Padding(
      key: const ValueKey('schedule_detail_hero'),
      padding: const EdgeInsets.fromLTRB(
        AppShape.mobileGutter,
        8,
        AppShape.mobileGutter,
        8,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // The team color of this schedule.
          Container(
            key: const ValueKey('schedule_detail_accent_bar'),
            width: 32,
            height: 4,
            decoration: BoxDecoration(
              color: accentColor,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            key: const ValueKey('schedule_detail_summary_meta'),
            spacing: 8,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              for (final part in [
                dateLine,
                schedule.formattedTime,
                schedule.formattedDuration,
              ])
                if (part.isNotEmpty)
                  Text(
                    part,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                      color: tones.accentText,
                    ),
                  ),
              if (relativeLabel.isNotEmpty)
                Container(
                  key: const ValueKey('schedule_detail_relative_badge'),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
                  decoration: BoxDecoration(
                    color: tones.surface2,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    relativeLabel,
                    maxLines: 1,
                    style: theme.textTheme.labelSmall?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Semantics(
            header: true,
            child: Text(
              schedule.title,
              key: const ValueKey('schedule_detail_header_title'),
              style: const TextStyle(
                fontFamily: AppFonts.display,
                fontSize: 28,
                height: 1.2,
              ),
            ),
          ),
          if (!schedule.isVisible || schedule.requireConfirmation) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: [
                if (!schedule.isVisible)
                  _HeaderStatusBadge(
                    badgeKey: const ValueKey('schedule_private_badge'),
                    icon: Icons.visibility_off_outlined,
                    label: 'Privado (apenas admins)',
                    backgroundColor: tones.surface2,
                    foregroundColor: theme.colorScheme.onSurface,
                  ),
                if (schedule.requireConfirmation)
                  _HeaderStatusBadge(
                    icon: Icons.how_to_reg_outlined,
                    label: 'Confirmação solicitada',
                    backgroundColor: tones.surface2,
                    foregroundColor: theme.colorScheme.onSurface,
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

class _HeaderStatusBadge extends StatelessWidget {
  final Key? badgeKey;
  final IconData icon;
  final String label;
  final Color backgroundColor;
  final Color foregroundColor;

  const _HeaderStatusBadge({
    this.badgeKey,
    required this.icon,
    required this.label,
    required this.backgroundColor,
    required this.foregroundColor,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      key: badgeKey,
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 12, color: foregroundColor),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.labelSmall?.copyWith(
                color: foregroundColor,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
