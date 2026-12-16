import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../domain/smart_chord_annotations.dart';
import '../controllers/show_annotations_controller.dart';

/// Shows or hides the `{{...}}` annotations of the sheet being read. Absent when the sheet has none.
class AnnotationsToggleButton extends ConsumerWidget {
  final String content;

  const AnnotationsToggleButton({super.key, required this.content});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!hasAnnotations(content)) return const SizedBox.shrink();
    final show = ref.watch(showAnnotationsProvider);
    return IconButton(
      key: const ValueKey('smart_chord_annotations_toggle'),
      constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
      tooltip: show ? 'Ocultar anotações' : 'Mostrar anotações',
      icon: Icon(show ? Icons.sticky_note_2_outlined : Icons.speaker_notes_off_outlined, size: 18),
      onPressed: () => ref.read(showAnnotationsProvider.notifier).set(!show),
    );
  }
}
