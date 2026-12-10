import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../views/studies_screen.dart';

/// Início card for the current study. Renders nothing until the study of this
/// ministry exists, so a ministry without studies (or a failed load) shows no
/// card; tapping it opens the reading screen.
class StudyOfWeekCard extends ConsumerStatefulWidget {
  final String ministryId;

  const StudyOfWeekCard({super.key, required this.ministryId});

  @override
  ConsumerState<StudyOfWeekCard> createState() => _StudyOfWeekCardState();
}

class _StudyOfWeekCardState extends ConsumerState<StudyOfWeekCard> {
  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant StudyOfWeekCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ministryId != widget.ministryId) _load();
  }

  void _load() {
    Future.microtask(() {
      if (mounted) {
        ref.read(studiesNotifierProvider.notifier).load(widget.ministryId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(studiesNotifierProvider);
    final study =
        state.ministryId == widget.ministryId ? state.ofTheWeek : null;
    if (study == null) return const SizedBox.shrink();

    final tones = SerenoTones.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 24),
      child: Material(
        color: tones.card,
        borderRadius: BorderRadius.circular(16),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          key: const ValueKey('study_of_week_card'),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => StudyReaderScreen(
                  ministryId: widget.ministryId, study: study),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Row(
              children: [
                Icon(Icons.menu_book_outlined, color: tones.accentText),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const SerenoLabel('Estudo da semana'),
                      const SizedBox(height: 4),
                      Text(
                        study.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                            fontWeight: FontWeight.w600, fontSize: 16),
                      ),
                      if (study.bibleRef.isNotEmpty)
                        Text(
                          study.bibleRef,
                          style: TextStyle(color: tones.muted, fontSize: 13),
                        ),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
