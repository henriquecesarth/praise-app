import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../domain/chord_spelling.dart';
import '../controllers/chord_spelling_controller.dart';

/// Chooses how transposed chords are written: by the key, sharps or flats.
class ChordSpellingMenu extends ConsumerWidget {
  const ChordSpellingMenu({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selected = ref.watch(chordSpellingProvider);
    return PopupMenuButton<ChordSpelling>(
      key: const ValueKey('smart_chord_spelling_menu'),
      tooltip: 'Grafia dos acordes',
      constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
      icon: const Icon(Icons.music_note_outlined, size: 18),
      initialValue: selected,
      onSelected: (value) =>
          ref.read(chordSpellingProvider.notifier).select(value),
      itemBuilder: (_) => [
        for (final option in ChordSpelling.values)
          CheckedPopupMenuItem<ChordSpelling>(
            key: ValueKey('smart_chord_spelling_${option.name}'),
            value: option,
            checked: option == selected,
            child: Text(option.label),
          ),
      ],
    );
  }
}
