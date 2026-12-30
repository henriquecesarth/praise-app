import 'package:flutter/material.dart';
import '../../domain/smart_chord_parser.dart';
import 'chord_tap_target.dart';

/// A progression row shared by readers and previews. It keeps the size of the
/// cifra and breaks only before a `|`, never inside a bar.
class MusicalProgressionLine extends StatelessWidget {
  final String line;
  final int semitones;
  /// Spell transposed chords with flats (Bb) instead of sharps (A#).
  final bool preferFlats;
  final double fontSize;
  final String fontFamily;
  final List<String>? fontFamilyFallback;
  /// Family of the bar row, which is always monospaced.
  final String monospaceFamily;
  /// Chord and annotation color; the theme's primary when null.
  final Color? chordColor;
  final ValueChanged<String>? onChordTap;
  /// Called right before [onChordTap].
  final ValueChanged<ChordNeighbours>? onChordNeighbours;
  /// Sits right after the last bar and wraps with it (never alone on a row).
  final Widget? trailing;

  const MusicalProgressionLine({
    super.key,
    required this.line,
    this.semitones = 0,
    this.preferFlats = false,
    this.fontSize = 14,
    this.fontFamily = 'monospace',
    this.fontFamilyFallback,
    this.monospaceFamily = 'monospace',
    this.chordColor,
    this.onChordTap,
    this.onChordNeighbours,
    this.trailing,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = SmartChordParser.progressionTokens(line, semitones, preferFlats) ?? [];
    final rowStyle = TextStyle(
      fontFamily: monospaceFamily,
      fontFamilyFallback: fontFamilyFallback,
      fontSize: fontSize,
      height: 1.4,
    );

    final accent = chordColor ?? theme.colorScheme.primary;
    InlineSpan buildSpan(MusicalProgressionToken token) {
      final style = TextStyle(
        color: token.isChord || token.text == '%'
            ? accent
            : token.isAnnotation
                ? accent
                : token.isDelimiter
                    ? theme.colorScheme.onSurfaceVariant
                    : theme.colorScheme.onSurface,
        fontWeight: token.isChord || token.isDelimiter || token.isAnnotation
            ? FontWeight.bold
            : FontWeight.normal,
        fontSize: token.isAnnotation ? fontSize * 0.85 : fontSize,
        fontStyle: FontStyle.normal,
      );
      if (!token.isChord || onChordTap == null) {
        return TextSpan(text: token.text, style: style);
      }
      // A widget span so the chord can take focus and carry its own label.
      return WidgetSpan(
        alignment: PlaceholderAlignment.baseline,
        baseline: TextBaseline.alphabetic,
        child: ChordTapTarget(
          chord: token.text,
          onActivate: () {
            final chords = tokens.where((item) => item.isChord).toList();
            onChordNeighbours?.call(lineNeighbours(
              [for (final item in chords) item.text],
              chords.indexWhere((item) => identical(item, token)),
            ));
            onChordTap!(token.text);
          },
          child: Text(
            token.text,
            style: rowStyle.merge(style),
            softWrap: false,
            // The enclosing paragraph already scales its widget spans.
            textScaler: TextScaler.noScaling,
          ),
        ),
      );
    }

    // Groups start at each bar line, so a wrapped row never splits a bar.
    final groups = <List<MusicalProgressionToken>>[];
    for (final token in tokens) {
      if (groups.isEmpty || (token.isDelimiter && token.text.contains('|'))) {
        groups.add([]);
      }
      groups.last.add(token);
    }
    return LayoutBuilder(
      builder: (context, constraints) {
        // A group wider than the line (a bar, or loose chords with no bar
        // line) shrinks to fit instead of being cut off.
        Widget groupWidget(List<MusicalProgressionToken> group) => FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text.rich(
                TextSpan(children: group.map(buildSpan).toList()),
                // Never cut inside a bar.
                softWrap: false,
                style: rowStyle,
              ),
            );
        final extra = trailing;
        // A closing bar line alone would take the trailing widget by itself:
        // it joins the bar before it, so both wrap together.
        final shown = [for (final g in groups) g];
        if (extra != null &&
            shown.length > 1 &&
            shown.last.every((t) => t.isDelimiter)) {
          final closing = shown.removeLast();
          shown.last = [...shown.last, ...closing];
        }
        return Wrap(
          crossAxisAlignment: WrapCrossAlignment.end,
          children: [
            for (var i = 0; i < shown.length; i++)
              ConstrainedBox(
                constraints: BoxConstraints(maxWidth: constraints.maxWidth),
                child: extra != null && i == shown.length - 1
                    // The trailing widget travels with the last bar.
                    ? Row(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: [
                          Flexible(child: groupWidget(shown[i])),
                          extra,
                        ],
                      )
                    : groupWidget(shown[i]),
              ),
          ],
        );
      },
    );
  }
}
