import 'smart_chord_editing.dart';

/// Renders bracket text as "chords above the lyric" for a monospaced preview: each line that holds
/// chords becomes a chord row plus the lyric row, with every chord at its lyric offset. Chords that
/// would overlap are pushed right by one space. Lines without chords are kept as they are.
/// Same output as `chordOverLyric` in the web client.
String chordOverLyric(String content) {
  final out = <String>[];
  for (final raw in content.split(RegExp(r'\r\n|\r|\n'))) {
    final line = parseLine(raw);
    final marks = line.marks
        .where((mark) => mark.kind == MarkKind.chord || mark.value.trim().isNotEmpty)
        .toList();
    if (marks.isEmpty) {
      out.add(raw);
      continue;
    }
    var row = '';
    for (final mark in marks) {
      final label = mark.kind == MarkKind.chord
          ? mark.value
          : '(${mark.value.replaceFirst(RegExp(r'^\^'), '')})';
      final gap = row.isEmpty ? 0 : 1;
      final target = mark.offset > row.length + gap ? mark.offset : row.length + gap;
      row = row.padRight(target) + label;
    }
    out.add(row);
    if (line.text.trim().isNotEmpty) out.add(line.text);
  }
  return out.join('\n');
}
