/// The "Estúdio" look of the rehearsal screens: always dark, one color per
/// instrument. Shared by the rehearsal sheet and the mixer.
library;

import 'package:flutter/material.dart';

import '../../../../app/theme/app_theme.dart';

/// Studio instrument color by track name; other names cycle through the palette.
final _instruments = <(RegExp, Color)>[
  (RegExp('voz|vocal|coro|back', caseSensitive: false), StudioColors.vocals),
  (RegExp('bateria|drum|percu', caseSensitive: false), StudioColors.drums),
  (RegExp('baixo|bass', caseSensitive: false), StudioColors.bass),
  (RegExp('viol[aã]o|acoustic', caseSensitive: false), StudioColors.acousticGuitar),
  (RegExp('guitar', caseSensitive: false), StudioColors.electricGuitar),
  (RegExp('tecl|piano|key|pad', caseSensitive: false), StudioColors.keys),
  (RegExp('click|metr[oô]nomo', caseSensitive: false), StudioColors.click),
  (RegExp('guia|guide', caseSensitive: false), StudioColors.guide),
];

Color studioTrackColor(String name, int index) {
  for (final (pattern, color) in _instruments) {
    if (pattern.hasMatch(name)) return color;
  }
  return StudioColors.instrumentCycle[index % StudioColors.instrumentCycle.length];
}

ThemeData studioTheme(BuildContext context) {
  final base = Theme.of(context);
  return base.copyWith(
    brightness: Brightness.dark,
    scaffoldBackgroundColor: StudioColors.background,
    colorScheme: const ColorScheme.dark(
      primary: StudioColors.accent,
      onPrimary: StudioColors.background,
      surface: StudioColors.background,
      onSurface: StudioColors.text,
      onSurfaceVariant: StudioColors.textSecondary,
      outline: StudioColors.textSecondary,
      // Track of the buffering bar.
      secondaryContainer: StudioColors.rail,
    ),
    textTheme: base.textTheme.apply(bodyColor: StudioColors.text, displayColor: StudioColors.text),
    iconTheme: const IconThemeData(color: StudioColors.text),
    sliderTheme: base.sliderTheme.copyWith(
      inactiveTrackColor: StudioColors.rail,
      activeTrackColor: StudioColors.accent,
      thumbColor: StudioColors.accent,
    ),
  );
}

/// A filled button on the accent. Needed because the studio icon color would
/// otherwise paint the glyph cream on the accent.
ButtonStyle studioPlayStyle() =>
    IconButton.styleFrom(foregroundColor: StudioColors.background);

/// The "M" or "S" of a toggle, in the color the button gives its icons (a
/// button style colors icons, not text).
class StudioToggleLetter extends StatelessWidget {
  const StudioToggleLetter(this.letter, {super.key});

  final String letter;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: Text(
          letter,
          style: TextStyle(
            color: IconTheme.of(context).color,
            fontWeight: FontWeight.bold,
          ),
        ),
      );
}

/// Square on/off button of a track: "M" (mute) and "S" (solo).
ButtonStyle studioToggleStyle(bool on) => IconButton.styleFrom(
      backgroundColor: on ? StudioColors.accent : StudioColors.control,
      foregroundColor: on ? StudioColors.background : StudioColors.text,
      disabledBackgroundColor: StudioColors.control,
      disabledForegroundColor: StudioColors.textSecondary,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    );
