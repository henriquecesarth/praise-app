final RegExp _annotation = RegExp(r'\{\{.*?\}\}');

/// True when the sheet carries at least one `{{...}}` annotation.
bool hasAnnotations(String content) => _annotation.hasMatch(content);

/// The sheet as it reads with annotations hidden: inline `{{...}}` marks are dropped and a line that
/// held only annotations disappears. Chords, lyrics and line breaks of every other line are untouched.
/// Display only; never use the result as the text to save.
String withoutAnnotations(String content) {
  if (!content.contains('{{')) return content;
  final kept = <String>[];
  for (final line in content.split('\n')) {
    if (!line.contains('{{')) {
      kept.add(line);
      continue;
    }
    final stripped = line.replaceAll(_annotation, '');
    if (stripped.trim().isEmpty) continue;
    kept.add(stripped);
  }
  return kept.join('\n');
}
