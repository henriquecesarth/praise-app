import 'package:flutter/foundation.dart';

/// The Markdown subset written by the web study editor: headings, lists,
/// quotes, paragraphs, **bold**, *italic* and [links](https://…).
///
/// This is a parser only: it yields plain data (never HTML), so authored HTML
/// is shown literally and nothing is executed. A link whose address is not
/// http/https keeps only its label. Mirrors web/src/components/SimpleMarkdown.tsx,
/// and also decodes the entities the web editor writes (`&amp;`, `&lt;`, `&gt;`)
/// and its empty-paragraph mark (`&nbsp;`).

/// A run of text with its formatting; [href] is set only for safe http(s) links.
@immutable
class MdSpan {
  final String text;
  final bool bold;
  final bool italic;
  final String? href;

  const MdSpan(this.text,
      {this.bold = false, this.italic = false, this.href});

  @override
  bool operator ==(Object other) =>
      other is MdSpan &&
      other.text == text &&
      other.bold == bold &&
      other.italic == italic &&
      other.href == href;

  @override
  int get hashCode => Object.hash(text, bold, italic, href);

  @override
  String toString() =>
      'MdSpan($text${bold ? ', bold' : ''}${italic ? ', italic' : ''}${href != null ? ', $href' : ''})';
}

sealed class MdBlock {
  const MdBlock();
}

/// `# ` is [primary]; `##`–`######` are the smaller sub-heading.
class MdHeading extends MdBlock {
  final bool primary;
  final List<MdSpan> spans;
  const MdHeading(this.primary, this.spans);
}

class MdParagraph extends MdBlock {
  final List<MdSpan> spans;
  const MdParagraph(this.spans);
}

class MdQuote extends MdBlock {
  final List<List<MdSpan>> paragraphs;
  const MdQuote(this.paragraphs);
}

class MdList extends MdBlock {
  final bool ordered;
  final List<List<MdSpan>> items;
  const MdList(this.ordered, this.items);
}

// Markdown escapes (`\*`, `\_`…) are swapped for private-use characters while
// matching, then restored.
final _escape = RegExp(r'\\([\\`*_{}\[\]()#+\-.!>~|])');
final _hidden = RegExp('[-]');

String _hide(String text) => text.replaceAllMapped(
    _escape, (m) => String.fromCharCode(0xe000 + m.group(1)!.codeUnitAt(0)));

String _show(String text) => text.replaceAllMapped(
    _hidden, (m) => String.fromCharCode(m.group(0)!.codeUnitAt(0) - 0xe000));

// Any address is matched so that a non-http one (javascript:, mailto:, data:)
// is shown as its label only.
final _token = RegExp(
  r'(\[[^\][]{1,300}\]\((?:[^\s()]|\([^\s()]*\))+\)'
  r'|\*\*\*(?!\s)[^*]+\*\*\*'
  r'|\*\*(?!\s)(?:(?!\*\*)[\s\S])+?\*\*'
  r'|\*(?![\s*])[^*]*[^*\s]\*)',
);
final _link = RegExp(r'^\[([^\][]{1,300})\]\(((?:[^\s()]|\([^\s()]*\))+)\)$');
final _boldItalic = RegExp(r'^\*\*\*[^*]+\*\*\*$');
final _bold = RegExp(r'^\*\*[\s\S]+\*\*$');
final _italic = RegExp(r'^\*[^*\s](?:[^*]*[^*\s])?\*$');

final _entity = RegExp(r'&(amp|lt|gt);');

/// Final text of a run: escapes restored, then entities, in a single pass.
String _text(String text) => _show(text).replaceAllMapped(
    _entity,
    (m) => switch (m[1]) {
          'amp' => '&',
          'lt' => '<',
          _ => '>',
        });

/// Returns the normalized address of a http/https link, otherwise null.
String? safeHref(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || !uri.hasScheme || uri.host.isEmpty) return null;
  final scheme = uri.scheme.toLowerCase();
  return scheme == 'http' || scheme == 'https' ? uri.toString() : null;
}

List<MdSpan> _inline(
  String text, {
  int depth = 0,
  bool bold = false,
  bool italic = false,
  String? href,
}) {
  final spans = <MdSpan>[];
  void plain(String value) {
    if (value.isEmpty) return;
    spans.add(MdSpan(_text(value), bold: bold, italic: italic, href: href));
  }

  var last = 0;
  for (final match in _token.allMatches(text)) {
    plain(text.substring(last, match.start));
    last = match.end;
    final part = match.group(0)!;
    if (depth >= 4) {
      plain(part);
      continue;
    }
    final link = _link.firstMatch(part);
    if (link != null) {
      final safe = safeHref(_text(link.group(2)!));
      spans.addAll(_inline(
        link.group(1)!,
        depth: depth + 1,
        bold: bold,
        italic: italic,
        href: safe ?? href,
      ));
    } else if (_boldItalic.hasMatch(part)) {
      spans.addAll(_inline(part.substring(3, part.length - 3),
          depth: depth + 1, bold: true, italic: true, href: href));
    } else if (_bold.hasMatch(part) && part.length > 4) {
      spans.addAll(_inline(part.substring(2, part.length - 2),
          depth: depth + 1, bold: true, italic: italic, href: href));
    } else if (_italic.hasMatch(part)) {
      spans.addAll(_inline(part.substring(1, part.length - 1),
          depth: depth + 1, bold: bold, italic: true, href: href));
    } else {
      plain(part);
    }
  }
  plain(text.substring(last));
  return spans;
}

final _bullet = RegExp(r'^\s*[-*]\s+');
final _number = RegExp(r'^\s*\d+[.)]\s+');
final _heading = RegExp(r'^\s*(#{1,6})\s+');
final _quote = RegExp(r'^\s*>\s?');

bool _startsBlock(String line) =>
    _bullet.hasMatch(line) ||
    _number.hasMatch(line) ||
    _heading.hasMatch(line) ||
    _quote.hasMatch(line);

List<MdBlock> parseSimpleMarkdown(String text) {
  final lines = [
    for (final line in _hide(text.replaceAll('\r', '')).split('\n'))
      line.trim() == '&nbsp;' ? '' : line,
  ];
  final blocks = <MdBlock>[];
  var i = 0;

  while (i < lines.length) {
    final line = lines[i];
    final list = _bullet.hasMatch(line)
        ? _bullet
        : _number.hasMatch(line)
            ? _number
            : null;
    final heading = _heading.firstMatch(line);
    if (line.trim().isEmpty) {
      i += 1;
    } else if (heading != null) {
      blocks.add(MdHeading(
        heading.group(1)!.length == 1,
        _inline(line.replaceFirst(_heading, '')),
      ));
      i += 1;
    } else if (_quote.hasMatch(line)) {
      final paragraphs = <List<String>>[[]];
      while (i < lines.length && _quote.hasMatch(lines[i])) {
        final content = lines[i].replaceFirst(_quote, '').trim();
        if (content.isNotEmpty) {
          paragraphs.last.add(content);
        } else if (paragraphs.last.isNotEmpty) {
          paragraphs.add([]);
        }
        i += 1;
      }
      blocks.add(MdQuote([
        for (final p in paragraphs)
          if (p.isNotEmpty) _inline(p.join(' ')),
      ]));
    } else if (list != null) {
      final items = <List<MdSpan>>[];
      while (i < lines.length && list.hasMatch(lines[i])) {
        items.add(_inline(lines[i].replaceFirst(list, '')));
        i += 1;
      }
      blocks.add(MdList(identical(list, _number), items));
    } else {
      final paragraph = <String>[];
      while (i < lines.length &&
          lines[i].trim().isNotEmpty &&
          !_startsBlock(lines[i])) {
        paragraph.add(lines[i]);
        i += 1;
      }
      blocks.add(MdParagraph(_inline(paragraph.join(' '))));
    }
  }
  return blocks;
}
