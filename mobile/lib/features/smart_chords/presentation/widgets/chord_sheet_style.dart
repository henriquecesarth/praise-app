import 'package:flutter/material.dart';

import '../../../../app/theme/app_theme.dart';
import '../views/smart_chord_reader_screen.dart';

/// Typography of the chord sheet on the song screen (docs/design/direcao-visual.md).
///
/// JetBrains Mono replaces only the default `monospace` preference; every other
/// choice is kept. The stored preference, the dedicated reader and the editors
/// keep using [ChordFontFamilyResolver].
class ChordSheetFontResolver {
  static bool _isDefault(String? preference) =>
      ChordFontFamilyResolver.resolve(preference).fontFamily == 'monospace';

  static ChordFontConfig resolve(String? preference) => _isDefault(preference)
      ? const ChordFontConfig(
          fontFamily: AppFonts.mono,
          fallback: ['monospace'],
          isMonospace: true,
        )
      : ChordFontFamilyResolver.resolve(preference);

  /// Family of the lines that are always monospaced (tablature, bar rows).
  static String monospaceFamily(String? preference) =>
      _isDefault(preference) ? AppFonts.mono : 'monospace';
}

final _sectionLine = RegExp(
  r'^\s*\[\s*((?:Verso|Refrão|Refrao|Coro|Ponte|Intro|Interlúdio|Interludio|Final|Strophe|Chorus|Bridge)(?:\s+\d{1,2})?)\s*\]\s*$',
  caseSensitive: false,
);

/// `[Verso]`, `[Refrão 2]`...: the section name, or null for any other line.
String? chordSheetSectionName(String line) => _sectionLine.firstMatch(line)?.group(1);

/// Small uppercase section label. Screen readers get the name as written.
class ChordSheetSectionLabel extends StatelessWidget {
  final String name;

  const ChordSheetSectionLabel(this.name, {super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 4, bottom: 2),
      child: Text(
        name.toUpperCase(),
        semanticsLabel: name,
        style: TextStyle(
          fontFamily: AppFonts.body,
          fontSize: 11,
          fontWeight: FontWeight.w600,
          letterSpacing: 11 * 0.08,
          color: Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
    );
  }
}
