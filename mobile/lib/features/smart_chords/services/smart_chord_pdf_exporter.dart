import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:flutter/services.dart';
import '../domain/smart_chord.dart';
import '../domain/smart_chord_editing.dart'
    show ChordPlacementSlot, chordPlacement, readerChordGap;
import '../domain/smart_chord_parser.dart';

/// Configuration describing how a SmartChord sheet is rendered to an A4 PDF.
class SmartChordPdfDocumentOptions {
  final SmartChord chord;
  final int semitones;
  /// Spell transposed chords with flats (Bb) instead of sharps (A#).
  final bool preferFlats;
  final String currentKey;
  final String chordFont;
  final double fontSizePt;
  final int lineSpacingPx;
  final bool markerEnabled;
  final String markerText;

  const SmartChordPdfDocumentOptions({
    required this.chord,
    required this.semitones,
    this.preferFlats = false,
    required this.currentKey,
    this.chordFont = 'monospace',
    this.fontSizePt = 9.75,
    this.lineSpacingPx = 8,
    this.markerEnabled = false,
    this.markerText = '',
  });
}

enum _PdfFontKey {
  courier('/F1', 'Courier', true),
  courierBold('/F2', 'Courier-Bold', true),
  helvetica('/F3', 'Helvetica', false),
  helveticaBold('/F4', 'Helvetica-Bold', false),
  times('/F5', 'Times-Roman', false),
  timesBold('/F6', 'Times-Bold', false);

  final String resourceName;
  final String baseFont;
  final bool isMonospace;

  const _PdfFontKey(this.resourceName, this.baseFont, this.isMonospace);
}

class _RgbColor {
  final double r;
  final double g;
  final double b;

  const _RgbColor(this.r, this.g, this.b);

  String get fillOp =>
      '${r.toStringAsFixed(3)} ${g.toStringAsFixed(3)} ${b.toStringAsFixed(3)} rg';
  String get strokeOp =>
      '${r.toStringAsFixed(3)} ${g.toStringAsFixed(3)} ${b.toStringAsFixed(3)} RG';
}

/// A piece of text placed on a row: [x] from the row's left edge, [dy] the baseline
/// distance below the row top (negative above it).
class _PdfRun {
  final String text;
  final _PdfFontKey font;
  final double size;
  final _RgbColor color;
  final double x;
  final double dy;
  const _PdfRun(this.text, this.font, this.size, this.color, this.x, [this.dy = 0]);

  _PdfRun shifted(double dx) => _PdfRun(text, font, size, color, x + dx, dy);
}

/// Something that moves to the next row as a whole when it does not fit.
class _PdfFlowItem {
  final double width;
  final List<_PdfRun> runs;

  /// How far a chord hanging over this item reaches; it must stay inside the row too.
  final double reach;
  const _PdfFlowItem(this.width, this.runs, [this.reach = 0]);
}

/// Pure-Dart multi-page A4 (%PDF-1.4) generator that preserves LouvAIO typography,
/// transposed chords aligned over syllables, tablatures, progressions, annotations,
/// section markers, and page headers/footers without external runtime dependencies.
class SmartChordPdfBuilder {
  static const double pageWidth = 595.28; // A4 portrait width in points
  static const double pageHeight = 841.89; // A4 portrait height in points
  // Same page box the web export uses: html2pdf with 10 mm margins on A4.
  static const double marginX = 28.346;
  static const double marginTop = 28.346;
  static const double marginBottom = 28.346;
  static const double printableWidth = pageWidth - (marginX * 2);

  /// One CSS pixel in PDF points: the web sheet is 190 mm (718 px) wide.
  static const double _px = 0.75;

  static const _RgbColor _black = _RgbColor(0, 0, 0);
  static const _RgbColor _grey555 = _RgbColor(0.333, 0.333, 0.333);
  static const _RgbColor _grey444 = _RgbColor(0.267, 0.267, 0.267);
  static const _RgbColor _grey333 = _RgbColor(0.2, 0.2, 0.2);
  static const _RgbColor _ruleGray = _RgbColor(0.867, 0.867, 0.867);

  static const Map<int, int> _winAnsiOverrides = {
    0x20AC: 0x80, // €
    0x201A: 0x82, // ‚
    0x0192: 0x83, // ƒ
    0x201E: 0x84, // „
    0x2026: 0x85, // …
    0x2020: 0x86, // †
    0x2021: 0x87, // ‡
    0x02C6: 0x88, // ˆ
    0x2030: 0x89, // ‰
    0x0160: 0x8A, // Š
    0x2039: 0x8B, // ‹
    0x0152: 0x8C, // Œ
    0x017D: 0x8E, // Ž
    0x2018: 0x91, // ‘
    0x2019: 0x92, // ’
    0x201C: 0x93, // “
    0x201D: 0x94, // ”
    0x2022: 0x95, // •
    0x2013: 0x96, // –
    0x2014: 0x97, // —
    0x02DC: 0x98, // ˜
    0x2122: 0x99, // ™
    0x0161: 0x9A, // š
    0x203A: 0x9B, // ›
    0x0153: 0x9C, // œ
    0x017E: 0x9E, // ž
    0x0178: 0x9F, // Ÿ
  };

  /// Encodes UTF-16 text into a WinAnsi-escaped PDF literal string `(...)`.
  static String encodePdfTextLiteral(String input) {
    final buffer = StringBuffer('(');
    for (final rune in input.runes) {
      if (rune == 0x0A || rune == 0x0D || rune == 0x09) {
        buffer.write(' ');
        continue;
      }
      int byteVal;
      if (rune >= 0x20 && rune <= 0x7E) {
        byteVal = rune;
      } else if (rune >= 0xA0 && rune <= 0xFF) {
        byteVal = rune;
      } else if (_winAnsiOverrides.containsKey(rune)) {
        byteVal = _winAnsiOverrides[rune]!;
      } else {
        byteVal = 0x3F; // '?' fallback for non-WinAnsi glyphs
      }

      if (byteVal == 0x28 || byteVal == 0x29 || byteVal == 0x5C) {
        buffer.write('\\');
        buffer.writeCharCode(byteVal);
      } else if (byteVal >= 0x80) {
        buffer.write('\\');
        buffer.write(byteVal.toRadixString(8).padLeft(3, '0'));
      } else {
        buffer.writeCharCode(byteVal);
      }
    }
    buffer.write(')');
    return buffer.toString();
  }

  /// Resolves the UI font family to Type1 base-14 regular/bold PDF fonts.
  static ({_PdfFontKey regular, _PdfFontKey bold, bool isMonospace})
      _resolvePdfFonts(String font) {
    switch (font) {
      case 'Arial':
      case 'Verdana':
        return (
          regular: _PdfFontKey.helvetica,
          bold: _PdfFontKey.helveticaBold,
          isMonospace: false,
        );
      case 'Times New Roman':
      case 'Georgia':
        return (
          regular: _PdfFontKey.times,
          bold: _PdfFontKey.timesBold,
          isMonospace: false,
        );
      case 'Courier New':
      case 'monospace':
      default:
        return (
          regular: _PdfFontKey.courier,
          bold: _PdfFontKey.courierBold,
          isMonospace: true,
        );
    }
  }

  // Standard AFM advance widths (1/1000 em) of the base-14 fonts for U+0020..U+007E.
  static const List<int> _helveticaWidths = [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
  ];
  static const List<int> _helveticaBoldWidths = [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
  ];
  static const List<int> _timesWidths = [
    250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278,
    500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444,
    921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722,
    556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500,
    333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500,
    500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541,
  ];
  static const List<int> _timesBoldWidths = [
    250, 333, 555, 500, 500, 1000, 833, 278, 333, 333, 500, 570, 250, 333, 250, 278,
    500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 333, 333, 570, 570, 570, 500,
    930, 722, 667, 722, 722, 667, 611, 778, 778, 389, 500, 778, 667, 944, 722, 778,
    611, 778, 722, 556, 667, 722, 722, 1000, 722, 722, 667, 333, 278, 333, 581, 500,
    333, 500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556, 278, 833, 556, 500,
    556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444, 394, 220, 394, 520,
  ];
  static const String _accentedLetters =
      'ÀÁÂÃÄÅàáâãäåÈÉÊËèéêëÌÍÎÏìíîïÒÓÔÕÖòóôõöÙÚÛÜùúûüÇçÑñ';
  static const String _plainLetters =
      'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn';

  static double _glyphWidth(int rune, _PdfFontKey font) {
    final accent = _accentedLetters.indexOf(String.fromCharCode(rune));
    final code = accent >= 0 ? _plainLetters.codeUnitAt(accent) : rune;
    final List<int> table;
    final int fallback;
    switch (font) {
      case _PdfFontKey.helveticaBold:
        table = _helveticaBoldWidths;
        fallback = 556;
        break;
      case _PdfFontKey.times:
        table = _timesWidths;
        fallback = 500;
        break;
      case _PdfFontKey.timesBold:
        table = _timesBoldWidths;
        fallback = 500;
        break;
      default:
        table = _helveticaWidths;
        fallback = 556;
    }
    return (code >= 32 && code <= 126 ? table[code - 32] : fallback).toDouble();
  }

  /// Advance width of [text] in PDF points, from the real metrics of the base-14 font.
  static double _measureWidth(String text, _PdfFontKey font, double sizePt) {
    if (text.isEmpty) return 0.0;
    if (font.isMonospace) {
      return text.runes.length * (0.600 * sizePt);
    }
    var units = 0.0;
    for (final rune in text.runes) {
      units += _glyphWidth(rune, font);
    }
    return (units / 1000.0) * sizePt;
  }

  /// Wraps plain text strings to stay safely inside [maxWidth].
  static List<String> _wrapText(
      String text, _PdfFontKey font, double sizePt, double maxWidth) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return const [''];
    if (_measureWidth(trimmed, font, sizePt) <= maxWidth) {
      return [trimmed];
    }
    final words = trimmed.split(RegExp(r'\s+'));
    final lines = <String>[];
    var current = StringBuffer();
    for (final word in words) {
      final candidate =
          current.isEmpty ? word : '${current.toString()} $word';
      if (current.isNotEmpty &&
          _measureWidth(candidate, font, sizePt) > maxWidth) {
        lines.add(current.toString());
        current = StringBuffer(word);
      } else {
        if (current.isNotEmpty) current.write(' ');
        current.write(word);
      }
    }
    if (current.isNotEmpty) lines.add(current.toString());
    return lines;
  }

  static void _drawText(
    StringBuffer stream, {
    required String text,
    required double x,
    required double y,
    required _PdfFontKey font,
    required double sizePt,
    required _RgbColor color,
  }) {
    if (text.isEmpty) return;
    stream.writeln('BT');
    stream.writeln('${font.resourceName} ${sizePt.toStringAsFixed(2)} Tf');
    stream.writeln(color.fillOp);
    stream.writeln('1 0 0 1 ${x.toStringAsFixed(2)} ${y.toStringAsFixed(2)} Tm');
    stream.writeln('${encodePdfTextLiteral(text)} Tj');
    stream.writeln('ET');
  }

  static void _drawHorizontalRule(
    StringBuffer stream, {
    required double x1,
    required double x2,
    required double y,
    _RgbColor color = _ruleGray,
    double width = 0.75,
  }) {
    stream.writeln('q');
    stream.writeln('${width.toStringAsFixed(2)} w');
    stream.writeln(color.strokeOp);
    stream.writeln('${x1.toStringAsFixed(2)} ${y.toStringAsFixed(2)} m');
    stream.writeln('${x2.toStringAsFixed(2)} ${y.toStringAsFixed(2)} l');
    stream.writeln('S');
    stream.writeln('Q');
  }

  static final RegExp _annotationOnly = RegExp(r'^\s*(?:\{\{[^}]*\}\}\s*)+$');
  static final RegExp _cellToken = RegExp(r'\{\{.*?\}\}|\[(.*?)\]');
  static final RegExp _whitespace = RegExp(r'\s');

  /// The sheet line as the web export reads it: bracket marks that are chords become
  /// chords over the next character, every other bracket stays in the text, and
  /// `{{...}}` annotations are taken out of the text.
  static ({String text, Map<int, String> chords}) _visualOf(String raw) {
    final text = StringBuffer();
    final chords = <int, String>{};
    var last = 0;
    var position = 0;
    for (final match in _cellToken.allMatches(raw)) {
      final token = match.group(0)!;
      final isAnnotation = token.startsWith('{{');
      final inner = isAnnotation ? '' : (match.group(1) ?? '').trim();
      if (!isAnnotation && !SmartChordParser.isMusicalChord(inner)) continue;
      if (match.start > last) {
        final piece = raw.substring(last, match.start);
        text.write(piece);
        position += piece.length;
      }
      if (!isAnnotation) chords[position] = inner;
      last = match.end;
    }
    if (last < raw.length) text.write(raw.substring(last));
    return (text: text.toString(), chords: chords);
  }

  /// Items laid out left to right in rows of at most [maxWidth], like a wrapping flex row.
  static List<List<_PdfRun>> _flow(List<_PdfFlowItem> items, double maxWidth) {
    final rows = <List<_PdfRun>>[<_PdfRun>[]];
    var x = 0.0;
    for (final item in items) {
      if (x > 0 && x + math.max(item.width, item.reach) > maxWidth + 0.01) {
        rows.add(<_PdfRun>[]);
        x = 0.0;
      }
      for (final run in item.runs) {
        rows.last.add(run.shifted(x));
      }
      x += item.width;
    }
    return rows;
  }

  /// Generates a valid multi-page A4 PDF document for [options]. The layout follows
  /// the web export (`#printable-sheet-pdf`): 10 mm margins, a one-row header, black
  /// text, chords drawn over their syllable (chordPlacement), no footer.
  static Uint8List build(SmartChordPdfDocumentOptions options) {
    final chord = options.chord;
    final bodyPt = options.fontSizePt.clamp(6.0, 24.0).toDouble();
    final bodyPx = bodyPt / _px;
    final chordPt = (bodyPx * 0.9).roundToDouble() * _px;
    final lineBox = 1.4 * bodyPt;
    final rowGap = (bodyPx + 7) * _px;
    final plainPad = (bodyPx + 4) * _px;
    final anchoredPad = (bodyPx * 1.95).roundToDouble() * _px;
    final lineGapPt = options.lineSpacingPx * _px;
    final fontPair = _resolvePdfFonts(options.chordFont);

    final pageStreams = <StringBuffer>[];
    var stream = StringBuffer();
    pageStreams.add(stream);
    const contentTop = pageHeight - marginTop;
    var cursorY = contentTop;

    void startNewPage() {
      stream = StringBuffer();
      pageStreams.add(stream);
      cursorY = contentTop;
    }

    // A block is never split: it moves to the next page when it does not fit.
    void ensureSpace(double height) {
      if (cursorY < contentTop - 0.5 && cursorY - height < marginBottom) {
        startNewPage();
      }
    }

    // Header: title, artist and key on one row (wrapping), marker on the right.
    const titlePt = 16 * _px;
    const metaPt = 13 * _px;
    const headerGap = 16 * _px;
    const headerWidth = printableWidth - 12 * _px;
    final headerBold = fontPair.bold;
    final headerRegular = fontPair.regular;
    final title = chord.title.trim().isEmpty ? 'Sem Título' : chord.title.trim();
    final artist = (chord.artistName?.trim() ?? '').isEmpty
        ? 'Desconhecido'
        : chord.artistName!.trim();
    final titleLines = _wrapText(title, headerBold, titlePt, headerWidth);
    final headerRows = <List<_PdfRun>>[];
    for (var i = 0; i < titleLines.length - 1; i++) {
      headerRows.add([_PdfRun(titleLines[i], headerBold, titlePt, _black, 0)]);
    }
    var headerRow = <_PdfRun>[
      _PdfRun(titleLines.last, headerBold, titlePt, _black, 0),
    ];
    var headerX = _measureWidth(titleLines.last, headerBold, titlePt);
    void addMeta(String label, String value) {
      final labelWidth = _measureWidth('$label ', headerBold, metaPt);
      final width = labelWidth + _measureWidth(value, headerRegular, metaPt);
      var x = headerX + headerGap;
      if (x + width > headerWidth && headerRow.isNotEmpty) {
        headerRows.add(headerRow);
        headerRow = <_PdfRun>[];
        x = 0;
      }
      headerRow.add(_PdfRun(label, headerBold, metaPt, _grey555, x));
      headerRow.add(_PdfRun(value, headerRegular, metaPt, _grey555, x + labelWidth));
      headerX = x + width;
    }

    addMeta('Artista:', artist);
    addMeta('Tom:', options.currentKey);
    final capo = chord.capo;
    if (capo != null && capo > 0) addMeta('Capo:', '$capoª casa');
    headerRows.add(headerRow);
    final markerText = options.markerText.trim();
    if (options.markerEnabled && markerText.isNotEmpty) {
      final markerWidth = _measureWidth(markerText, headerBold, metaPt);
      final markerX = math.max(0.0, headerWidth - markerWidth);
      var firstRowEnd = 0.0;
      for (final run in headerRows.first) {
        firstRowEnd = math.max(
            firstRowEnd, run.x + _measureWidth(run.text, run.font, run.size));
      }
      final marker = _PdfRun(markerText, headerBold, metaPt, _grey333, markerX);
      if (firstRowEnd + headerGap <= markerX) {
        headerRows.first.add(marker);
      } else {
        headerRows.add([marker]);
      }
    }
    for (final row in headerRows) {
      var rowSize = 0.0;
      for (final run in row) {
        rowSize = math.max(rowSize, run.size);
      }
      final baseline = cursorY - rowSize * 0.9;
      for (final run in row) {
        _drawText(
          stream,
          text: run.text,
          x: marginX + run.x,
          y: baseline,
          font: run.font,
          sizePt: run.size,
          color: run.color,
        );
      }
      cursorY -= rowSize * 1.2;
    }
    cursorY -= 8 * _px;
    _drawHorizontalRule(
      stream,
      x1: marginX,
      x2: pageWidth - marginX,
      y: cursorY,
    );
    cursorY -= 0.75 + 12 * _px;

    final rawLines = chord.content
        .replaceAll('\r\n', '\n')
        .replaceAll('\r', '\n')
        .trimRight()
        .split('\n');

    // Annotations: `{{^...}}` sits above a chord, a line of only annotations is
    // a text row, and the rest follows the line it is on.
    bool lineHasChord(String line) {
      if (_visualOf(line).chords.isNotEmpty) return true;
      final tokens = SmartChordParser.progressionTokens(line);
      return tokens != null && tokens.any((token) => token.isChord);
    }

    final lineOnly = <int, List<MusicalInstruction>>{};
    final inline = <int, List<MusicalInstruction>>{};
    final anchored = <int, List<MusicalInstruction>>{};
    for (final instruction
        in SmartChordParser.extractMusicalInstructions(rawLines.join('\n'))) {
      final onlyAnnotations = _annotationOnly.hasMatch(rawLines[instruction.line]);
      if (instruction.placement == AnnotationPlacement.aboveNextChord) {
        var target = onlyAnnotations
            ? -1
            : (lineHasChord(rawLines[instruction.line]) ? instruction.line : -1);
        if (onlyAnnotations) {
          for (var j = instruction.line + 1; j < rawLines.length; j++) {
            if (lineHasChord(rawLines[j])) {
              target = j;
              break;
            }
          }
        }
        if (target >= 0) {
          anchored.putIfAbsent(target, () => <MusicalInstruction>[]).add(instruction);
          continue;
        }
      }
      (onlyAnnotations ? lineOnly : inline)
          .putIfAbsent(instruction.line, () => <MusicalInstruction>[])
          .add(instruction);
    }
    double annotationSize(MusicalInstruction instruction) =>
        (bodyPx * instruction.fontScale).roundToDouble() * _px;

    // Tablatures share one size, reduced until the widest one fits the page.
    var tabScale = 1.0;
    var widestTab = 0.0;
    for (final line in rawLines) {
      if (SmartChordParser.isTablatureLine(line) &&
          !SmartChordParser.hasBarProgression(line)) {
        widestTab = math.max(
            widestTab, _measureWidth(line, _PdfFontKey.courier, bodyPt));
      }
    }
    if (widestTab > 0) {
      tabScale = math.min(1.0, (printableWidth - _px) / widestTab);
    }

    void paintRows(List<List<_PdfRun>> rows, double blockTop, double pad, double gap) {
      for (var r = 0; r < rows.length; r++) {
        final rowTop = blockTop - pad - r * (lineBox + gap);
        for (final run in rows[r]) {
          _drawText(
            stream,
            text: run.text,
            x: marginX + run.x,
            y: rowTop - run.dy,
            font: run.font,
            sizePt: run.size,
            color: run.color,
          );
        }
      }
    }

    // Rows of a chord or progression line: padding for the chord tier, then the
    // wrapped rows separated by the row gap.
    //
    // A progression is one row of text, not a chord row over a lyric: its
    // wrapped rows are 2px apart and it has 4px above it (same as the web PDF).
    // With anchored annotations (drawn above their chord) every row keeps the
    // room they need.
    void paintLine(List<_PdfFlowItem> items, bool hasAnchored,
        {bool progression = false}) {
      final rows = _flow(items, printableWidth);
      final plainProgression = progression && !hasAnchored;
      final pad = hasAnchored ? anchoredPad : (plainProgression ? 4 * _px : plainPad);
      final gap = plainProgression ? 2 * _px : rowGap;
      final height = pad + rows.length * lineBox + (rows.length - 1) * gap;
      ensureSpace(height);
      paintRows(rows, cursorY, pad, gap);
      cursorY -= height + lineGapPt;
    }

    for (var l = 0; l < rawLines.length; l++) {
      final line = rawLines[l];
      final hasAnchored = (anchored[l] ?? const <MusicalInstruction>[]).isNotEmpty;

      // 1) Lines that hold only annotations.
      if (_annotationOnly.hasMatch(line)) {
        final items = lineOnly[l];
        if (items == null || items.isEmpty) continue;
        final text = items.map((item) => item.displayText).join();
        final wrapped =
            _wrapText(text, fontPair.regular, bodyPt, printableWidth);
        final height = wrapped.length * 1.2 * bodyPt;
        ensureSpace(height);
        var y = cursorY;
        for (final piece in wrapped) {
          _drawText(
            stream,
            text: piece,
            x: marginX,
            y: y - 0.9 * bodyPt,
            font: fontPair.regular,
            sizePt: bodyPt,
            color: _black,
          );
          y -= 1.2 * bodyPt;
        }
        cursorY -= height + lineGapPt;
        continue;
      }

      final progression = SmartChordParser.progressionTokens(
          line, options.semitones, options.preferFlats);

      // 2) Tablatures: monospace, as typed.
      if (progression == null && SmartChordParser.isTablatureLine(line)) {
        final size = bodyPt * tabScale;
        final height = 1.4 * size;
        ensureSpace(height);
        _drawText(
          stream,
          text: line,
          x: marginX,
          y: cursorY - size,
          font: _PdfFontKey.courier,
          sizePt: size,
          color: _black,
        );
        cursorY -= height + lineGapPt;
        continue;
      }

      // 3) Bar progressions: ||: G | D/F# | % :||
      if (progression != null) {
        final items = <_PdfFlowItem>[];
        var firstChord = true;
        for (final token in progression) {
          if (token.isAnnotation) continue;
          // Annotations next to a bracketed progression arrive as plain text:
          // they are drawn as annotations below, not here.
          final tokenText = token.text.replaceAll(RegExp(r'\{\{.*?\}\}'), '');
          if (tokenText.isEmpty) continue;
          final bold = token.isChord || token.isDelimiter || token.text == '%';
          final font = bold ? fontPair.bold : fontPair.regular;
          final color = token.isChord || token.text == '%' || !token.isDelimiter
              ? _black
              : _grey444;
          final width = _measureWidth(tokenText, font, bodyPt);
          final padding = token.isChord ? 2 * _px : 0.0;
          final runs = <_PdfRun>[
            _PdfRun(tokenText, font, bodyPt, color, padding / 2, bodyPt),
          ];
          if (token.isChord && firstChord) {
            firstChord = false;
            for (final note in anchored[l] ?? const <MusicalInstruction>[]) {
              final size = annotationSize(note);
              runs.add(_PdfRun(note.displayText, fontPair.regular, size, _black,
                  padding / 2, -(1.1 * bodyPt + 0.25 * size)));
            }
          }
          items.add(_PdfFlowItem(width + padding, runs));
        }
        for (final note in inline[l] ?? const <MusicalInstruction>[]) {
          final size = annotationSize(note);
          items.add(_PdfFlowItem(
            8 * _px + _measureWidth(note.displayText, fontPair.regular, size),
            [_PdfRun(note.displayText, fontPair.regular, size, _black, 8 * _px, size)],
          ));
        }
        paintLine(items, hasAnchored, progression: true);
        continue;
      }

      // 4) Empty line: 1.2 em of the page's 16 px base text.
      final visual = _visualOf(line);
      if (visual.text.isEmpty && visual.chords.isEmpty) {
        const height = 1.2 * 16 * _px;
        ensureSpace(height);
        cursorY -= height + lineGapPt;
        continue;
      }

      // 5) Lyrics with chords over their syllable.
      // UTF-16 units, like the offsets of the chords (and like the web).
      final cells = [for (var i = 0; i < visual.text.length; i++) visual.text[i]];
      final chordAt = <int, String>{
        for (final entry in visual.chords.entries)
          entry.key: SmartChordParser.transposeChord(entry.value, options.semitones,
              preferFlats: options.preferFlats),
      };
      final hasEndChord = chordAt.containsKey(cells.length);
      final slots = <ChordPlacementSlot>[];
      final widths = <double>[];
      for (var i = 0; i <= cells.length; i++) {
        if (i == cells.length && !hasEndChord) break;
        final width = i < cells.length
            ? _measureWidth(cells[i], fontPair.regular, bodyPt)
            : 0.0;
        final chordText = chordAt[i];
        final tier = chordText == null
            ? null
            : _measureWidth(chordText, fontPair.bold, chordPt) + 2 * _px;
        widths.add(width);
        // A word is never split: inside it the chord alone moves right. The chord after the
        // last syllable belongs to the last word (even after a trailing space), like on the web.
        final inWord = i > 0 && (i == cells.length || !_whitespace.hasMatch(cells[i - 1]));
        slots.add((width: width, tier: tier, inWord: inWord));
      }
      final placement = chordPlacement(slots, readerChordGap(bodyPx) * _px);
      final pads = placement.pads;
      final shifts = placement.shifts;

      final items = <_PdfFlowItem>[];
      var runs = <_PdfRun>[];
      var x = 0.0;
      var textX = 0.0;
      final textBuffer = StringBuffer();
      var anchoredDone = false;
      var reach = 0.0;
      void flushText() {
        if (textBuffer.isEmpty) return;
        runs.add(_PdfRun(
            textBuffer.toString(), fontPair.regular, bodyPt, _black, textX, bodyPt));
        textBuffer.clear();
      }

      void addChord(String text, double left) {
        runs.add(_PdfRun(text, fontPair.bold, chordPt, _black, left + _px, -0.25 * chordPt));
        reach = math.max(
            reach, left + 2 * _px + _measureWidth(text, fontPair.bold, chordPt));
        if (anchoredDone) return;
        anchoredDone = true;
        for (final note in anchored[l] ?? const <MusicalInstruction>[]) {
          final size = annotationSize(note);
          runs.add(_PdfRun(note.displayText, fontPair.regular, size, _black,
              left + _px, -(1.1 * chordPt + 0.25 * size)));
        }
      }

      for (var i = 0; i < cells.length; i++) {
        if (pads[i] > 0) {
          flushText();
          x += pads[i];
        }
        if (textBuffer.isEmpty) textX = x;
        final chordText = chordAt[i];
        if (chordText != null) addChord(chordText, x + shifts[i]);
        textBuffer.write(cells[i]);
        x += widths[i];
        // With a chord after the last syllable, the last word stays open to take it.
        if (_whitespace.hasMatch(cells[i]) && !(hasEndChord && i == cells.length - 1)) {
          flushText();
          items.add(_PdfFlowItem(x, runs, reach));
          runs = <_PdfRun>[];
          x = 0.0;
          reach = 0.0;
        }
      }
      flushText();
      if (hasEndChord) addChord(chordAt[cells.length]!, x + shifts[cells.length] + pads[cells.length]);
      if (runs.isNotEmpty) items.add(_PdfFlowItem(x, runs, reach));
      reach = 0.0;

      for (final note in inline[l] ?? const <MusicalInstruction>[]) {
        final size = annotationSize(note);
        items.add(_PdfFlowItem(
          8 * _px + _measureWidth(note.displayText, fontPair.regular, size),
          [_PdfRun(note.displayText, fontPair.regular, size, _black, 8 * _px, size)],
        ));
      }
      paintLine(items, hasAnchored);
    }

    return _assemblePdfDocument(pageStreams);
  }

  static Uint8List _assemblePdfDocument(List<StringBuffer> pageStreams) {
    const fonts = _PdfFontKey.values;
    const firstFontObjId = 3;
    const pagesObjId = 2;
    final firstPageObjId = firstFontObjId + fonts.length; // 9
    final pageCount = pageStreams.length;
    final pageObjIds = List<int>.generate(pageCount, (i) => firstPageObjId + i * 2);
    final totalObjects = firstPageObjId + pageCount * 2 - 1;

    final out = BytesBuilder(copy: false);
    final offsets = List<int>.filled(totalObjects + 1, 0);

    void writeAscii(String s) => out.add(latin1.encode(s));
    void writeBytes(List<int> bytes) => out.add(bytes);

    // Header + binary marker bytes (> 0x80) per PDF specification
    writeAscii('%PDF-1.4\n%');
    writeBytes([0xE2, 0xE3, 0xCF, 0xD3, 0x0A]);

    void writeObject(int id, String body) {
      offsets[id] = out.length;
      writeAscii('$id 0 obj\n$body\nendobj\n');
    }

    // 1: Catalog
    writeObject(1, '<< /Type /Catalog /Pages $pagesObjId 0 R >>');

    // 2: Pages
    final kids = pageObjIds.map((id) => '$id 0 R').join(' ');
    writeObject(
      pagesObjId,
      '<< /Type /Pages /Kids [ $kids ] /Count $pageCount >>',
    );

    // 3..8: Base-14 Type1 fonts with WinAnsiEncoding
    final fontResources = StringBuffer('<< ');
    for (var i = 0; i < fonts.length; i++) {
      final f = fonts[i];
      final objId = firstFontObjId + i;
      writeObject(
        objId,
        '<< /Type /Font /Subtype /Type1 /BaseFont /${f.baseFont} /Encoding /WinAnsiEncoding >>',
      );
      fontResources.write('${f.resourceName} $objId 0 R ');
    }
    fontResources.write('>>');
    final fontResourceDict = fontResources.toString();

    // Pages + Content streams
    for (var i = 0; i < pageCount; i++) {
      final pageObjId = firstPageObjId + i * 2;
      final contentObjId = pageObjId + 1;
      final contentBytes = latin1.encode(pageStreams[i].toString());

      writeObject(
        pageObjId,
        '<< /Type /Page /Parent $pagesObjId 0 R /MediaBox [0 0 ${pageWidth.toStringAsFixed(2)} ${pageHeight.toStringAsFixed(2)}] /Resources << /Font $fontResourceDict >> /Contents $contentObjId 0 R >>',
      );

      offsets[contentObjId] = out.length;
      writeAscii('$contentObjId 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n');
      writeBytes(contentBytes);
      writeAscii('\nendstream\nendobj\n');
    }

    final xrefOffset = out.length;
    writeAscii('xref\n0 ${totalObjects + 1}\n');
    writeAscii('0000000000 65535 f \r\n');
    for (var id = 1; id <= totalObjects; id++) {
      writeAscii('${offsets[id].toString().padLeft(10, '0')} 00000 n \r\n');
    }
    writeAscii(
      'trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n$xrefOffset\n%%EOF\n',
    );

    return out.toBytes();
  }
}

/// Platform service bridging real PDF bytes to native Android Share / Print APIs.
class SmartChordPdfExporter {
  static const MethodChannel _channel =
      MethodChannel('com.louvaio.mobile/pdf_export');

  final MethodChannel channel;

  const SmartChordPdfExporter({this.channel = _channel});

  static String buildPdfFileName(String title) {
    const replacements = {
      'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a',
      'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e',
      'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i',
      'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o',
      'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u',
      'ç': 'c',
      'Á': 'A', 'À': 'A', 'Â': 'A', 'Ã': 'A', 'Ä': 'A',
      'É': 'E', 'È': 'E', 'Ê': 'E', 'Ë': 'E',
      'Í': 'I', 'Ì': 'I', 'Î': 'I', 'Ï': 'I',
      'Ó': 'O', 'Ò': 'O', 'Ô': 'O', 'Õ': 'O', 'Ö': 'O',
      'Ú': 'U', 'Ù': 'U', 'Û': 'U', 'Ü': 'U',
      'Ç': 'C',
    };
    final normalized = title.split('').map((c) => replacements[c] ?? c).join();
    final safeStem = normalized
        .replaceAll(RegExp(r'[^A-Za-z0-9._-]+'), '_')
        .replaceAll(RegExp(r'_+'), '_')
        .replaceAll(RegExp(r'^[_.]+|[_.]+$'), '');
    return '${safeStem.isEmpty ? 'cifra_louvaio' : safeStem}.pdf';
  }

  Future<void> sharePdf({
    required Uint8List bytes,
    required String fileName,
    required String title,
  }) async {
    await channel.invokeMethod<dynamic>('sharePdf', <String, dynamic>{
      'bytes': bytes,
      'fileName': fileName,
      'title': title,
    });
  }

  /// The pages of [bytes] as PNG images, drawn by the platform's own PDF renderer, or null when
  /// it is not available (the caller then falls back to a widget preview).
  Future<List<Uint8List>?> renderPdfPages({
    required Uint8List bytes,
    int widthPx = 1100,
  }) async {
    try {
      final result = await channel.invokeMethod<List<dynamic>>('renderPdfPages', <String, dynamic>{
        'bytes': bytes,
        'widthPx': widthPx,
      });
      if (result == null || result.isEmpty) return null;
      return [for (final page in result) page as Uint8List];
    } catch (_) {
      return null;
    }
  }

  Future<void> printPdf({
    required Uint8List bytes,
    required String jobName,
  }) async {
    await channel.invokeMethod<dynamic>('printPdf', <String, dynamic>{
      'bytes': bytes,
      'jobName': jobName,
    });
  }
}
