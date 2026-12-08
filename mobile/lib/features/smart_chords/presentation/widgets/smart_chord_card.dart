import 'package:flutter/material.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/smart_chord.dart';

/// Row of the chord library. Consecutive rows read as one rounded list, so the
/// list stays lazy: [isFirst] and [isLast] round the outer corners.
class SmartChordCard extends StatelessWidget {
  final SmartChord chord;
  final VoidCallback onTap;
  final bool isFirst;
  final bool isLast;

  const SmartChordCard({
    super.key,
    required this.chord,
    required this.onTap,
    this.isFirst = true,
    this.isLast = true,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);

    final hasArtist = chord.artistName != null && chord.artistName!.trim().isNotEmpty;
    final hasSongTitle = chord.songTitle != null && chord.songTitle!.trim().isNotEmpty;
    final hasCapo = chord.capo != null && chord.capo! > 0;

    String? subtitleText;
    if (hasArtist) {
      subtitleText = chord.artistName!.trim();
    } else if (hasSongTitle) {
      subtitleText = chord.songTitle!.trim();
    }

    const corner = Radius.circular(AppShape.list);

    return Material(
      color: tones.card,
      clipBehavior: Clip.antiAlias,
      borderRadius: BorderRadius.vertical(
        top: isFirst ? corner : Radius.zero,
        bottom: isLast ? corner : Radius.zero,
      ),
      child: InkWell(
        onTap: onTap,
        child: Container(
          constraints: const BoxConstraints(minHeight: 60),
          decoration: isFirst
              ? null
              : BoxDecoration(
                  border: Border(top: BorderSide(color: tones.surface2)),
                ),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      chord.title,
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (subtitleText != null)
                      Text(
                        subtitleText,
                        style: TextStyle(fontSize: 13, color: tones.muted),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    if ((hasArtist && hasSongTitle) || hasCapo) ...[
                      const SizedBox(height: 2),
                      Wrap(
                        spacing: 8,
                        runSpacing: 4,
                        children: [
                          if (hasArtist && hasSongTitle)
                            Text(
                              'Repertório: ${chord.songTitle!.trim()}',
                              style: TextStyle(
                                fontSize: 11,
                                color: tones.accentText,
                                fontWeight: FontWeight.w600,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          if (hasCapo)
                            Text(
                              'Capo ${chord.capo}ª',
                              style: TextStyle(fontSize: 11, color: tones.muted),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 8),
              SerenoKeyChip(chord.originalKey),
            ],
          ),
        ),
      ),
    );
  }
}
