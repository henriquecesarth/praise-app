import 'package:flutter/material.dart';

import '../../../../app/theme/app_theme.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/song_summary.dart';

/// One song of the repertoire list. Consecutive rows join into a single rounded
/// surface: only the first and the last one get rounded corners.
/// Read-only — displays real backend fields without fake data or editing controls.
class SongCard extends StatelessWidget {
  final SongSummary song;
  final VoidCallback onTap;
  final bool isFirst;
  final bool isLast;

  const SongCard({
    super.key,
    required this.song,
    required this.onTap,
    this.isFirst = true,
    this.isLast = true,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final keyBadge = song.displayKey;
    final classification = song.classification;
    final muted = TextStyle(fontSize: 12, color: tones.muted);
    const round = Radius.circular(AppShape.list);
    final hasDetails =
        classification != null ||
        song.bpm != null ||
        song.hasYoutube ||
        song.versions.length > 1;

    return Material(
      color: tones.card,
      borderRadius: BorderRadius.vertical(
        top: isFirst ? round : Radius.zero,
        bottom: isLast ? round : Radius.zero,
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 60),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            song.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w500,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            song.displayArtist,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: muted,
                          ),
                          if (hasDetails) ...[
                            const SizedBox(height: 4),
                            Wrap(
                              spacing: 10,
                              runSpacing: 4,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: [
                                if (song.versions.length > 1)
                                  Text(
                                    '${song.versions.length} versões',
                                    key: ValueKey(
                                      'song_card_versions_badge_${song.id}',
                                    ),
                                    style: muted,
                                  ),
                                if (song.bpm != null)
                                  Text(
                                    song.bpm is num
                                        ? '${song.bpm} BPM'
                                        : '${song.bpm}',
                                    style: muted,
                                  ),
                                if (song.hasYoutube)
                                  Icon(
                                    Icons.smart_display_outlined,
                                    size: 15,
                                    color: tones.muted,
                                    semanticLabel: 'YouTube',
                                  ),
                                if (classification != null)
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 1,
                                    ),
                                    decoration: BoxDecoration(
                                      color:
                                          (classification.displayColor ??
                                                  tones.brand)
                                              .withValues(alpha: 0.16),
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      classification.name,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        fontSize: 11,
                                        color: Theme.of(
                                          context,
                                        ).colorScheme.onSurface,
                                      ),
                                    ),
                                  ),
                              ],
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (keyBadge != null) ...[
                      const SizedBox(width: 12),
                      SerenoKeyChip(keyBadge),
                    ],
                  ],
                ),
              ),
            ),
          ),
          if (!isLast)
            Divider(
              height: 1,
              thickness: 1,
              indent: 16,
              endIndent: 16,
              color: tones.surface2,
            ),
        ],
      ),
    );
  }
}
