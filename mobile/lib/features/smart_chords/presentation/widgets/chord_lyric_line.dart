import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../../auth/domain/auth_user.dart';
import '../../domain/smart_chord_editing.dart' show chordPlacement, readerChordGap;
import '../../domain/smart_chord_parser.dart';
import 'chord_tap_target.dart';

/// Measured syllabic reader layout. No padding is written into musical content.
class ChordLyricLine extends StatelessWidget {
  final String line;
  final int semitones;
  /// Spell transposed chords with flats (Bb) instead of sharps (A#).
  final bool preferFlats;
  final double fontSize;
  final String fontFamily;
  final List<String> fontFamilyFallback;
  final bool monospace;
  final double spacingPx;
  final bool alignedLyrics;
  /// Family of the lines that are always monospaced.
  final String monospaceFamily;
  /// Chord and comment color; the theme's primary when null.
  final Color? chordColor;
  final ValueChanged<String>? onChordTap;
  /// Called right before [onChordTap].
  final ValueChanged<ChordNeighbours>? onChordNeighbours;

  const ChordLyricLine({super.key, required this.line, required this.semitones,
    this.preferFlats = false,
    required this.fontSize, required this.fontFamily,
    required this.fontFamilyFallback, required this.monospace,
    this.spacingPx = AuthUser.defaultChordLineSpacingPxDouble,
    this.alignedLyrics = false,
    this.monospaceFamily = 'monospace',
    this.chordColor,
    this.onChordTap,
    this.onChordNeighbours});

  @override
  Widget build(BuildContext context) {
    if (line.trim().isEmpty) return SizedBox(height: fontSize * 0.8);
    if (SmartChordParser.isTablatureLine(line)) {
      return SingleChildScrollView(scrollDirection: Axis.horizontal,
        child: SelectableText(line, style: TextStyle(fontFamily: monospaceFamily,
          fontSize: fontSize, height: 1.3)));
    }
    final theme = Theme.of(context);
    final lyricStyle = TextStyle(fontFamily: fontFamily, fontFamilyFallback: fontFamilyFallback,
      fontSize: fontSize, color: theme.colorScheme.onSurface, height: 1.3);
    final accent = chordColor ?? theme.colorScheme.primary;
    final chordStyle = lyricStyle.copyWith(fontWeight: FontWeight.bold,
      color: accent, height: 1.2);
    final commentStyle = chordStyle.copyWith(
      fontSize: fontSize * 0.8,
      fontWeight: FontWeight.bold,
      color: accent,
    );
    final segments = SmartChordParser.parse(line).first.segments;
    if (!segments.any((segment) => segment.hasChord || segment.hasComment)) {
      if (alignedLyrics) {
        return SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SelectableText(
            line,
            style: lyricStyle.copyWith(fontFamily: monospaceFamily, height: 1.4),
          ),
        );
      }
      return SelectableText(line, style: lyricStyle);
    }
    final scale = MediaQuery.textScalerOf(context);
    // Text widgets inherit the surrounding DefaultTextStyle (letter spacing of
    // the Material theme, for instance), so the measurement must too.
    final inherited = DefaultTextStyle.of(context).style;
    double width(String value, TextStyle style) {
      final painter = TextPainter(text: TextSpan(text: value, style: inherited.merge(style)),
        textDirection: Directionality.of(context), textScaler: scale)..layout();
      final measured = painter.width.ceilToDouble();
      painter.dispose();
      return measured;
    }

    final chordFragments = <SmartChordSegment>[];

    Widget buildChordTier(SmartChordSegment fragment) {
      final hasChord = fragment.hasChord;
      final hasComment = fragment.hasComment;
      if (!hasChord && !hasComment) {
        return Text(' ', style: chordStyle.copyWith(color: Colors.transparent), softWrap: false);
      }
      final chord = hasChord ? SmartChordParser.transposeChord(fragment.chord, semitones, preferFlats: preferFlats) : '';
      final comment = fragment.comment;

      final Widget chordWidget;
      if (hasChord && hasComment) {
        chordWidget = Text.rich(
          TextSpan(children: [
            TextSpan(text: chord, style: chordStyle),
            const TextSpan(text: ' '),
            TextSpan(text: comment, style: commentStyle),
          ]),
          softWrap: false,
        );
      } else if (hasChord) {
        chordWidget = Text(chord, style: chordStyle, softWrap: false);
      } else {
        chordWidget = Text(comment, style: commentStyle, softWrap: false);
      }

      if (onChordTap != null && hasChord) {
        return ChordTapTarget(
          chord: chord,
          onActivate: () {
            onChordNeighbours?.call(lineNeighbours(
              [for (final item in chordFragments) SmartChordParser.transposeChord(item.chord, semitones, preferFlats: preferFlats)],
              chordFragments.indexWhere((item) => identical(item, fragment)),
            ));
            onChordTap!(chord);
          },
          child: chordWidget,
        );
      }
      return chordWidget;
    }

    double chordTierWidth(SmartChordSegment fragment) {
      final hasChord = fragment.hasChord;
      final hasComment = fragment.hasComment;
      if (!hasChord && !hasComment) return 0.0;
      final chord = hasChord ? SmartChordParser.transposeChord(fragment.chord, semitones, preferFlats: preferFlats) : '';
      final comment = fragment.comment;
      if (hasChord && hasComment) {
        return width(chord, chordStyle) + width(' $comment', commentStyle) + 6;
      } else if (hasChord) {
        return width(chord, chordStyle) + 6;
      } else {
        return width(comment, commentStyle) + 6;
      }
    }

    // Group all fragments of one word, even when chords split its syllables.
    final words = <List<SmartChordSegment>>[];
    var word = <SmartChordSegment>[];
    for (final segment in segments) {
      final pieces = RegExp(r'\S+\s*|\s+').allMatches(segment.text).map((m) => m.group(0)!).toList();
      if (pieces.isEmpty) pieces.add('');
      for (int i = 0; i < pieces.length; i++) {
        word.add(SmartChordSegment(
          chord: i == 0 ? segment.chord : '',
          comment: i == 0 ? segment.comment : '',
          text: pieces[i],
        ));
        if (word.last.hasChord) chordFragments.add(word.last);
        if(RegExp(r'\s$').hasMatch(pieces[i])) {
          words.add(word);
          word = [];
        }
      }
    }
    if (word.isNotEmpty) words.add(word);

    // One layout rule for every surface (same as the visual editor, the web
    // reader and the PDF): the chord is drawn over its syllable and never
    // widens the lyric; space is opened before a fragment only where two
    // chords would touch (chordPlacement, tied to the web port by the
    // `chordPlacement` cases of chord-editing-v1.json).
    final fragments = [for (final word in words) ...word];
    final tierHeight = () {
      final painter = TextPainter(
        text: TextSpan(text: 'Ag', style: inherited.merge(chordStyle)),
        textDirection: Directionality.of(context),
        textScaler: scale,
      )..layout();
      final measured = painter.height.ceilToDouble();
      painter.dispose();
      return measured;
    }();
    double lyricWidth(SmartChordSegment fragment) =>
        width(fragment.text.isEmpty ? ' ' : fragment.text, lyricStyle);
    double? tierWidth(SmartChordSegment fragment) {
      final measured = chordTierWidth(fragment);
      return measured == 0 ? null : measured - 6;
    }

    // A fragment that continues a word never gets space opened before it:
    // there the chord alone moves right (`shifts`) and the lyric stays put.
    final inWord = <bool>[
      for (final word in words)
        for (var i = 0; i < word.length; i++) i > 0,
    ];
    final placement = chordPlacement(
      [
        for (var i = 0; i < fragments.length; i++)
          (width: lyricWidth(fragments[i]), tier: tierWidth(fragments[i]), inWord: inWord[i]),
      ],
      readerChordGap(fontSize),
    );
    final pads = placement.pads;
    final shifts = placement.shifts;

    return LayoutBuilder(builder: (context, constraints) {
      var fragmentIndex = 0;
      final items = <Widget>[];
      for (var wordIndex = 0; wordIndex < words.length; wordIndex++) {
        var wordWidth = 0.0;
        var tierEnd = 0.0;
        final children = <Widget>[];
        for (final fragment in words[wordIndex]) {
          final index = fragmentIndex++;
          final pad = pads[index];
          final shift = shifts[index];
          final tier = tierWidth(fragment);
          if (tier != null) {
            tierEnd = math.max(tierEnd, wordWidth + pad + shift + tier);
          }
          wordWidth += pad + lyricWidth(fragment);
          children.add(Padding(
            padding: EdgeInsets.only(left: pad),
            child: Stack(
              key: ValueKey('reader-fragment-$index'),
              clipBehavior: Clip.none,
              children: [
                Positioned(left: shift, top: 0, child: buildChordTier(fragment)),
                Padding(
                  padding: EdgeInsets.only(top: tierHeight),
                  child: Text(fragment.text.isEmpty ? ' ' : fragment.text,
                      style: lyricStyle, softWrap: false),
                ),
              ],
            ),
          ));
        }
        final oversized = wordWidth > constraints.maxWidth;
        final row = Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            ...children,
            // A chord that hangs past the last syllable stays inside the
            // scroll extent of an oversized word.
            if (oversized && tierEnd > wordWidth)
              SizedBox(width: tierEnd - wordWidth),
          ],
        );
        items.add(KeyedSubtree(
          key: ValueKey('reader-word-$wordIndex'),
          child: oversized
              ? ConstrainedBox(
                  constraints: BoxConstraints(maxWidth: constraints.maxWidth),
                  child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal, child: row),
                )
              : row,
        ));
      }
      return SelectionArea(
        child: Wrap(
          runSpacing: spacingPx,
          crossAxisAlignment: WrapCrossAlignment.end,
          children: items,
        ),
      );
    });
  }
}
