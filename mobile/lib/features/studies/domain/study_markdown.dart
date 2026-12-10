import 'dart:convert';

import 'package:fleather/fleather.dart';

import 'simple_markdown.dart';

/// Converts between the stored study Markdown and the editor document.
///
/// Reading goes through [parseSimpleMarkdown], so a study opens in the editor
/// exactly as the app shows it. Writing emits only that subset, escaped so that
/// the app reader, the web reader and the web editor read typed text as text.
/// The converter bundled with the editor package is deliberately not used: it
/// neither escapes nor unescapes, and turns every line break into a paragraph.

/// Same limit as the API (`body` of /devotionals).
const studyBodyMax = 10000;

/// The reader accepts link labels up to 300 characters.
const _labelChunk = 140;
const _labelMax = 300;

ParchmentDocument studyDocumentFromMarkdown(String markdown) {
  final ops = <Map<String, dynamic>>[];

  void line(List<MdSpan> spans, [Map<String, dynamic>? lineStyle]) {
    for (final span in spans) {
      if (span.text.isEmpty) continue;
      final style = <String, dynamic>{
        if (span.bold) ...ParchmentAttribute.bold.toJson(),
        if (span.italic) ...ParchmentAttribute.italic.toJson(),
        if (span.href != null)
          ...ParchmentAttribute.link.fromString(span.href!).toJson(),
      };
      ops.add({
        'insert': span.text.replaceAll('\n', ' '),
        if (style.isNotEmpty) 'attributes': style,
      });
    }
    ops.add({'insert': '\n', if (lineStyle != null) 'attributes': lineStyle});
  }

  for (final block in parseSimpleMarkdown(markdown)) {
    switch (block) {
      case MdHeading(:final primary, :final spans):
        line(
          spans,
          (primary ? ParchmentAttribute.h1 : ParchmentAttribute.h2).toJson(),
        );
      case MdParagraph(:final spans):
        line(spans);
      case MdQuote(:final paragraphs):
        for (final spans in paragraphs) {
          line(spans, ParchmentAttribute.bq.toJson());
        }
      case MdList(:final ordered, :final items):
        for (final spans in items) {
          line(
            spans,
            (ordered ? ParchmentAttribute.ol : ParchmentAttribute.ul).toJson(),
          );
        }
    }
  }

  return ops.isEmpty ? ParchmentDocument() : ParchmentDocument.fromJson(ops);
}

/// The document as a list of plain `{insert, attributes}` operations.
List<Map<String, dynamic>> _operations(ParchmentDocument document) =>
    (jsonDecode(jsonEncode(document)) as List).cast<Map<String, dynamic>>();

class _Line {
  final List<MdSpan> spans;
  final Map<String, dynamic> style;
  const _Line(this.spans, this.style);
}

List<_Line> _lines(ParchmentDocument document) {
  final lines = <_Line>[];
  var spans = <MdSpan>[];
  for (final op in _operations(document)) {
    final data = op['insert'];
    if (data is! String) continue; // embeds are not part of a study
    final style = (op['attributes'] as Map<String, dynamic>?) ?? const {};
    final link = style[ParchmentAttribute.link.key];
    final parts = data.split('\n');
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].isNotEmpty) {
        spans.add(MdSpan(
          parts[i],
          bold: style[ParchmentAttribute.bold.key] == true,
          italic: style[ParchmentAttribute.italic.key] == true,
          href: link is String ? normalizeStudyLink(link) : null,
        ));
      }
      if (i < parts.length - 1) {
        lines.add(_Line(spans, style));
        spans = <MdSpan>[];
      }
    }
  }
  return lines;
}

final _special = RegExp(r'[\\*_\[\]~]');
final _entityStart = RegExp(r'&(?=(?:amp|lt|gt|nbsp|quot|#\d+|#[xX][0-9a-fA-F]+);)');
final _tagStart = RegExp(r'<(?=[A-Za-z/!?])');

final _address = RegExp(r'(?:https?://|www\.)\S+', caseSensitive: false);

/// Typed characters that would otherwise be read as formatting or HTML. `&` and
/// `<` become entities only where they would be taken as one or as a tag (the
/// web editor reads and writes the same entities). Inside a typed web address
/// only `*` is escaped: the web editor turns the address into a link and would
/// keep any other backslash as part of it.
String _escapeText(String text) => text
    .splitMapJoin(
      _address,
      onMatch: (m) => m[0]!.replaceAll('*', r'\*'),
      onNonMatch: (plain) =>
          plain.replaceAllMapped(_special, (m) => '\\${m[0]}'),
    )
    .replaceAll(_entityStart, '&amp;')
    .replaceAll(_tagStart, '&lt;');

final _edges = RegExp(r'^(\s*)([\s\S]*?)(\s*)$');
final _wordChar = RegExp(r'[\p{L}\p{N}]', unicode: true);
final _leadingPunctuation = RegExp(r'^[^\p{L}\p{N}\s]+', unicode: true);
final _trailingPunctuation = RegExp(r'[^\p{L}\p{N}\s]+$', unicode: true);

/// One run with its own delimiters; spaces stay outside them, as Markdown
/// requires. [before] and [after] are the characters touching the run: next to
/// a letter or digit, punctuation at that edge also stays outside, otherwise
/// the web editor would show the asterisks instead of the formatting.
String _run(MdSpan span, {String before = '', String after = ''}) {
  final marker = span.bold && span.italic
      ? '***'
      : span.bold
          ? '**'
          : span.italic
              ? '*'
              : '';
  if (marker.isEmpty) return _escapeText(span.text);
  final parts = _edges.firstMatch(span.text)!;
  var lead = parts[1]!;
  var core = parts[2]!;
  var trail = parts[3]!;
  if (lead.isEmpty && _wordChar.hasMatch(before)) {
    lead = _leadingPunctuation.stringMatch(core) ?? '';
    core = core.substring(lead.length);
  }
  if (trail.isEmpty && _wordChar.hasMatch(after)) {
    final punctuation = _trailingPunctuation.stringMatch(core) ?? '';
    core = core.substring(0, core.length - punctuation.length);
    trail = punctuation;
  }
  if (core.isEmpty) return _escapeText(span.text);
  return '${_escapeText(lead)}$marker${_escapeText(core)}$marker'
      '${_escapeText(trail)}';
}

String _lastChar(String text) =>
    text.isEmpty ? '' : String.fromCharCode(text.runes.last);

String _firstChar(String text) =>
    text.isEmpty ? '' : String.fromCharCode(text.runes.first);

List<MdSpan> _merge(List<MdSpan> spans) {
  final merged = <MdSpan>[];
  for (final span in spans) {
    final last = merged.isEmpty ? null : merged.last;
    if (last != null &&
        last.bold == span.bold &&
        last.italic == span.italic &&
        last.href == span.href) {
      merged.last = MdSpan(last.text + span.text,
          bold: last.bold, italic: last.italic, href: last.href);
    } else {
      merged.add(span);
    }
  }
  return merged;
}

/// A link whose label is longer than the reader accepts becomes several links
/// to the same address.
String _link(List<MdSpan> spans, String href) {
  final out = StringBuffer();
  var label = '';
  void flush() {
    if (label.isEmpty) return;
    out.write(label.trim().isEmpty ? label : '[$label]($href)');
    label = '';
  }

  for (var index = 0; index < spans.length; index++) {
    final span = spans[index];
    for (var start = 0; start < span.text.length;) {
      var end = start + _labelChunk;
      if (end >= span.text.length) {
        end = span.text.length;
      } else if ((span.text.codeUnitAt(end - 1) & 0xFC00) == 0xD800) {
        end -= 1; // never split an emoji in half
      }
      final piece = _run(
        MdSpan(span.text.substring(start, end),
            bold: span.bold, italic: span.italic),
        before: start > 0
            ? _lastChar(span.text.substring(0, start))
            : index > 0
                ? _lastChar(spans[index - 1].text)
                : '',
        after: end < span.text.length
            ? _firstChar(span.text.substring(end))
            : index + 1 < spans.length
                ? _firstChar(spans[index + 1].text)
                : '',
      );
      if (label.length + piece.length > _labelMax) flush();
      label += piece;
      start = end;
    }
  }
  flush();
  return out.toString();
}

String _inline(List<MdSpan> spans) {
  final merged = _merge(spans);
  final out = StringBuffer();
  for (var i = 0; i < merged.length;) {
    final href = merged[i].href;
    if (href == null) {
      // A neighbouring link starts with "[" and ends with ")", both harmless.
      out.write(_run(
        merged[i],
        before: i > 0 && merged[i - 1].href == null
            ? _lastChar(merged[i - 1].text)
            : '',
        after: i + 1 < merged.length && merged[i + 1].href == null
            ? _firstChar(merged[i + 1].text)
            : '',
      ));
      i += 1;
    } else {
      final group = <MdSpan>[];
      while (i < merged.length && merged[i].href == href) {
        group.add(merged[i]);
        i += 1;
      }
      out.write(_link(group, href));
    }
  }
  return out.toString().trim();
}

final _headingLike = RegExp(r'^#{1,6}(?=\s|$)');
final _bulletLike = RegExp(r'^(?:[-+](?=\s|$)|-{3,}$|>)');
final _numberLike = RegExp(r'^(\d{1,9})([.)])(?=\s|$)');

/// Text that happens to start like a block ("1. ", "- ", "#", ">") stays text.
String _escapeLineStart(String line) {
  if (_headingLike.hasMatch(line) || _bulletLike.hasMatch(line)) {
    return '\\$line';
  }
  // The web editor drops a whole line that starts like a code fence; an
  // invisible character in front keeps its text.
  if (line.startsWith('```')) return '​$line';
  return line.replaceFirstMapped(_numberLike, (m) => '${m[1]}\\${m[2]}');
}

String studyMarkdownFromDocument(ParchmentDocument document) {
  final out = StringBuffer();
  String? previous;
  var number = 0;

  for (final line in _lines(document)) {
    var content = _escapeLineStart(_inline(line.spans));
    if (content.isEmpty) {
      previous = null;
      continue;
    }

    final heading = line.style[ParchmentAttribute.heading.key];
    final block = line.style[ParchmentAttribute.block.key];
    final String kind;
    if (heading is int) {
      kind = 'heading';
    } else if (block == ParchmentAttribute.ol.value) {
      kind = 'ol';
    } else if (block == ParchmentAttribute.ul.value ||
        block == ParchmentAttribute.cl.value) {
      kind = 'ul';
    } else if (block == ParchmentAttribute.bq.value) {
      kind = 'quote';
    } else {
      kind = 'paragraph';
    }

    if (out.isNotEmpty) {
      if (kind == previous && (kind == 'ol' || kind == 'ul')) {
        out.write('\n');
      } else if (kind == previous && kind == 'quote') {
        out.write('\n>\n');
      } else {
        out.write('\n\n');
      }
    }
    number = kind == 'ol' ? (previous == 'ol' ? number + 1 : 1) : 0;

    if (kind == 'heading') {
      // A trailing "#" would be read as the closing mark of the heading.
      content = content.replaceFirstMapped(
          RegExp(r' (#+)$'), (m) => ' \\${m[1]}');
    }
    out.write(switch (kind) {
      'heading' => heading == 1 ? '# ' : '## ',
      'ol' => '$number. ',
      'ul' => '- ',
      'quote' => '> ',
      _ => '',
    });
    out.write(content);
    previous = kind;
  }
  return out.toString();
}

/// The link around [offset], for editing or removing it as a whole.
({int start, int end, String href})? studyLinkAt(
    ParchmentDocument document, int offset) {
  var position = 0;
  int? start;
  String? href;
  for (final op in _operations(document)) {
    final data = op['insert'];
    final length = data is String ? data.length : 1;
    final link = (op['attributes']
        as Map<String, dynamic>?)?[ParchmentAttribute.link.key] as String?;
    if (link != href) {
      if (href != null && offset >= start! && offset <= position) {
        return (start: start, end: position, href: href);
      }
      href = link;
      start = position;
    }
    position += length;
  }
  return null; // a document always ends in an unlinked line break
}

final _anyScheme = RegExp(r'^[a-z][a-z0-9+.-]*://', caseSensitive: false);
final _otherScheme =
    RegExp(r'^(javascript|data|vbscript|mailto|tel|file):', caseSensitive: false);

/// What a person types: "igreja.com/estudo" becomes https; anything that is not
/// http/https is refused (null). Same rule as the web editor.
String? normalizeStudyLink(String raw) {
  var value = raw.trim();
  if (value.isEmpty || value.contains(RegExp(r'\s'))) return null;
  if (!_anyScheme.hasMatch(value) && !_otherScheme.hasMatch(value)) {
    value = 'https://$value';
  }
  // Parentheses would end a Markdown link early.
  value = value.replaceAll('(', '%28').replaceAll(')', '%29');
  final href = safeHref(value);
  if (href == null) return null;
  final host = Uri.parse(href).host;
  if (!host.contains('%')) return href;
  // Dart percent-encodes an accented domain. Keep it as typed (browsers read
  // it); anything else odd in the host is refused.
  try {
    return _internationalHost.hasMatch(Uri.decodeComponent(host))
        ? value
        : null;
  } on ArgumentError {
    return null;
  }
}

final _internationalHost =
    RegExp(r'^[\p{L}\p{M}\p{N}.-]+$', unicode: true);
