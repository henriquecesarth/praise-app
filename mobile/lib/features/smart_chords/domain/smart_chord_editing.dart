/// Editing model of the visual chord editor. Pure functions over one line; the
/// saved format is unchanged: `[Chord]` marks and `{{annotation}}` marks written
/// into the lyric text.
///
/// Port of web `smart_chord_editing.ts`. Both pass the cases in
/// `shared/fixtures/chord-editing-v1.json`. Offsets are UTF-16 code unit
/// indexes into [EditableLine.text] (the lyric without marks).
///
/// Invariant: `lineToRaw(parseLine(raw)) == raw` for every line, and every edit
/// returns a line that reads back as the same marks (otherwise null). Callers
/// split the content on "\n" and keep a trailing "\r" out of the line they edit.
library;

import 'chord_spelling.dart';
import 'portuguese_syllabifier.dart';
import 'smart_chord_parser.dart';

enum MarkKind { chord, annotation }

class LineMark {
  /// Position in the text where the mark sits, 0..text.length.
  final int offset;
  final MarkKind kind;

  /// Chord: the text inside the brackets. Annotation: the text inside the
  /// braces (may start with ^).
  final String value;

  const LineMark(this.offset, this.kind, this.value);

  LineMark copyWith({int? offset, String? value}) =>
      LineMark(offset ?? this.offset, kind, value ?? this.value);

  @override
  bool operator ==(Object other) =>
      other is LineMark &&
      other.offset == offset &&
      other.kind == kind &&
      other.value == value;

  @override
  int get hashCode => Object.hash(offset, kind, value);

  @override
  String toString() => 'LineMark($offset, ${kind.name}, "$value")';
}

class EditableLine {
  final String text;

  /// Sorted by offset; marks sharing an offset keep their source order.
  final List<LineMark> marks;

  const EditableLine(this.text, this.marks);
}

final RegExp _markRegex = RegExp(r'\{\{.*?\}\}|\[(.*?)\]');

// Same pattern as web TABLATURE_LINE_REGEX. The editor must agree with the web
// on what is a tablature line, so it does not use the stricter reader parser.
final RegExp _tablatureRegex = RegExp(r'^\s*(?:[A-Ga-g][#b]?\s*)?[|:].*[-─]');
bool _isTablature(String line) => line.isNotEmpty && _tablatureRegex.hasMatch(line);

bool _isChordValue(String value) =>
    SmartChordParser.isMusicalChord(value) ||
    value.contains('|') ||
    value.contains('%');

/// The trimmed chord when the T2 grammar accepts it, otherwise null.
String? normalizeChordInput(String input) {
  final value = input.trim();
  if (value.isEmpty || RegExp(r'[\[\]{}\r\n\u2028\u2029]').hasMatch(value)) {
    return null;
  }
  return _isChordValue(value) ? value : null;
}

/// The annotation body when it can be saved as `{{...}}`, otherwise null.
String? normalizeAnnotationInput(String input) {
  final value = input.trim();
  if (value.isEmpty || RegExp(r'[\r\n\u2028\u2029{}]').hasMatch(value)) {
    return null;
  }
  return value;
}

EditableLine parseLine(String raw) {
  if (raw.isEmpty || _isTablature(raw)) {
    return EditableLine(raw, const []);
  }
  final text = StringBuffer();
  final marks = <LineMark>[];
  var lastPos = 0;
  for (final match in _markRegex.allMatches(raw)) {
    final isAnnotation = match.group(0)!.startsWith('{{');
    final value = isAnnotation
        ? match.group(0)!.substring(2, match.group(0)!.length - 2)
        : match.group(1)!;
    if (!isAnnotation && !_isChordValue(value)) continue;
    text.write(raw.substring(lastPos, match.start));
    marks.add(LineMark(
      text.length,
      isAnnotation ? MarkKind.annotation : MarkKind.chord,
      value,
    ));
    lastPos = match.end;
  }
  text.write(raw.substring(lastPos));
  return EditableLine(text.toString(), marks);
}

String lineToRaw(EditableLine line) {
  final raw = StringBuffer();
  var next = 0;
  for (var i = 0; i <= line.text.length; i++) {
    while (next < line.marks.length && line.marks[next].offset == i) {
      final mark = line.marks[next++];
      raw.write(mark.kind == MarkKind.chord
          ? '[${mark.value}]'
          : '{{${mark.value}}}');
    }
    if (i < line.text.length) raw.write(line.text[i]);
  }
  return raw.toString();
}

List<LineMark> _insertMark(
  List<LineMark> marks,
  LineMark mark, {
  bool atGroupStart = false,
}) {
  final result = [...marks];
  var index = result.indexWhere(
    (item) => atGroupStart ? item.offset >= mark.offset : item.offset > mark.offset,
  );
  if (index < 0) index = result.length;
  result.insert(index, mark);
  return result;
}

bool _validOffset(EditableLine line, int offset) {
  if (offset < 0 || offset > line.text.length) return false;
  // Never split a surrogate pair (emoji).
  if (offset == 0 || offset == line.text.length) return true;
  final before = line.text.codeUnitAt(offset - 1);
  final after = line.text.codeUnitAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}

/// An edit is kept only when the saved text reads back as exactly the same
/// marks. A mark dropped inside a skipped `[...]` span (a section header, say)
/// or next to stray braces would otherwise be lost or merged on the next load.
EditableLine? _checked(EditableLine line) {
  final again = parseLine(lineToRaw(line));
  if (again.text != line.text || again.marks.length != line.marks.length) {
    return null;
  }
  for (var i = 0; i < line.marks.length; i++) {
    if (again.marks[i] != line.marks[i]) return null;
  }
  return line;
}

/// Adds a chord at [offset]. Null when the chord is not valid or the offset is
/// outside the text.
EditableLine? addChord(EditableLine line, int offset, String chord) {
  final value = normalizeChordInput(chord);
  if (value == null ||
      !_validOffset(line, offset) ||
      _isTablature(line.text)) {
    return null;
  }
  return _checked(EditableLine(
    line.text,
    _insertMark(line.marks, LineMark(offset, MarkKind.chord, value)),
  ));
}

/// Adds an inline annotation `{{text}}` at [offset] (before any chord already
/// there). Null when the text is not savable or the offset is outside the text.
EditableLine? addAnnotation(EditableLine line, int offset, String text) {
  final value = normalizeAnnotationInput(text);
  if (value == null ||
      !_validOffset(line, offset) ||
      _isTablature(line.text)) {
    return null;
  }
  return _checked(EditableLine(
    line.text,
    _insertMark(line.marks, LineMark(offset, MarkKind.annotation, value),
        atGroupStart: true),
  ));
}

/// Replaces the value of mark [index]; chords are validated, annotations must
/// be savable.
EditableLine? replaceMark(EditableLine line, int index, String input) {
  if (index < 0 || index >= line.marks.length) return null;
  final mark = line.marks[index];
  final value = mark.kind == MarkKind.chord
      ? normalizeChordInput(input)
      : normalizeAnnotationInput(input);
  if (value == null) return null;
  return _checked(EditableLine(line.text, [
    for (var i = 0; i < line.marks.length; i++)
      i == index ? mark.copyWith(value: value) : line.marks[i],
  ]));
}

EditableLine? removeMark(EditableLine line, int index) {
  if (index < 0 || index >= line.marks.length) return null;
  return _checked(EditableLine(line.text, [
    for (var i = 0; i < line.marks.length; i++)
      if (i != index) line.marks[i],
  ]));
}

EditableLine? moveMark(EditableLine line, int index, int offset) {
  if (index < 0 || index >= line.marks.length || !_validOffset(line, offset)) {
    return null;
  }
  final mark = line.marks[index];
  if (mark.offset == offset) return line;
  final rest = [
    for (var i = 0; i < line.marks.length; i++)
      if (i != index) line.marks[i],
  ];
  return _checked(
    EditableLine(line.text, _insertMark(rest, mark.copyWith(offset: offset))),
  );
}

final RegExp _nonSpaceRun = RegExp(r'\S+');
final RegExp _hasLetter = RegExp(r'[A-Za-zÀ-ÿ]');
final RegExp _whitespace = RegExp(r'\s');

/// One cell of a lyric line for [chordLeadPads]: the width of its lyric text and
/// the width of what is drawn above it (null when nothing is).
typedef ChordSlot = ({double width, double? tier});

/// Space kept between two chords in the readers, in logical pixels: half the
/// lyric font size (web `readerChordGap`).
double readerChordGap(double fontSize) => fontSize * 0.5 < 2 ? 2 : fontSize * 0.5;

/// Chords are drawn over their syllable without widening it. Space is opened
/// before a cell only when its chord would touch the previous chord, and only by
/// what is needed to keep [gap] between them. Returns that extra space per cell.
/// Same rule as web `chordLeadPads`, tied by the shared fixture.
List<double> chordLeadPads(List<ChordSlot> slots, double gap) {
  final pads = <double>[];
  var x = 0.0;
  var right = double.negativeInfinity;
  for (final slot in slots) {
    var pad = 0.0;
    final tier = slot.tier;
    if (tier != null) {
      pad = right + gap - x;
      if (pad < 0) pad = 0;
      x += pad;
      right = x + tier;
    }
    pads.add(pad);
    x += slot.width;
  }
  return pads;
}

/// One cell for [chordPlacement]: like [ChordSlot], plus whether the cell
/// continues a word (opening space before it would split the word).
typedef ChordPlacementSlot = ({double width, double? tier, bool inWord});

/// Like [chordLeadPads], but a word is never split: where a chord inside a word
/// would touch the previous chord, the chord alone moves to the right
/// (`shifts`), the lyric stays put. Between words the space is still opened
/// before the cell (`pads`). Same rule as web `chordPlacement`, tied by the
/// shared fixture.
({List<double> pads, List<double> shifts}) chordPlacement(
    List<ChordPlacementSlot> slots, double gap) {
  final pads = <double>[];
  final shifts = <double>[];
  var x = 0.0;
  var right = double.negativeInfinity;
  for (final slot in slots) {
    var pad = 0.0;
    var shift = 0.0;
    final tier = slot.tier;
    if (tier != null) {
      final need = right + gap - x < 0 ? 0.0 : right + gap - x;
      if (slot.inWord) {
        shift = need;
      } else {
        pad = need;
        x += pad;
      }
      right = x + shift + tier;
    }
    pads.add(pad);
    shifts.add(shift);
    x += slot.width;
  }
  return (pads: pads, shifts: shifts);
}

const Map<String, String> _unaccent = {
  'á': 'a', 'à': 'a', 'â': 'a', 'ã': 'a', 'ä': 'a', //
  'é': 'e', 'è': 'e', 'ê': 'e', 'ë': 'e', //
  'í': 'i', 'ì': 'i', 'î': 'i', 'ï': 'i', //
  'ó': 'o', 'ò': 'o', 'ô': 'o', 'õ': 'o', 'ö': 'o', //
  'ú': 'u', 'ù': 'u', 'û': 'u', 'ü': 'u', 'ç': 'c',
};

final RegExp _partName = RegExp(
  r'^\s*(?:intro|verso|pre[- ]?refrao|refrao|ponte|solo|interludio|inter|final|coda|tag|outro)(?:\s*\d{1,2})?\s*:\s*$',
);
final RegExp _bracketLine = RegExp(r'^\s*\[[^\[\]]{1,40}\]\s*$');

/// A known part name ("Intro:", "Refrão 2:", "Pré-refrão:", accents optional)
/// or a line that is only a [bracketed label]. It is shown as one piece and
/// never split into syllables. A short lyric that merely ends in a colon
/// ("Deus é fiel:") is not a label.
bool isLabelLine(String text) {
  if (_bracketLine.hasMatch(text)) return true;
  final plain = text
      .toLowerCase()
      .split('')
      .map((c) => _unaccent[c] ?? c)
      .join();
  return _partName.hasMatch(plain);
}

/// Offsets where each syllable of each word begins. Tokens without letters are
/// skipped.
List<int> syllableStarts(String text) {
  final starts = <int>[];
  for (final match in _nonSpaceRun.allMatches(text)) {
    final word = match.group(0)!;
    if (!_hasLetter.hasMatch(word)) continue;
    for (final syllable in syllabifyPortugueseWord(word)) {
      starts.add(match.start + syllable.startIdx);
    }
  }
  return starts;
}

/// Start of the syllable under [offset]; inside whitespace, the next syllable
/// (or the end of the text).
int snapToSyllable(String text, int offset) {
  final clamped = offset.clamp(0, text.length);
  final starts = syllableStarts(text);
  if (starts.isEmpty) return clamped;
  var current = -1;
  for (final start in starts) {
    if (start <= clamped) current = start;
  }
  if (current >= 0 && !_whitespace.hasMatch(text.substring(current, clamped))) {
    return current;
  }
  for (final start in starts) {
    if (start > clamped) return start;
  }
  return text.length;
}

/// Moves mark [index] to the previous (-1) or next (1) syllable. Null when
/// there is none.
EditableLine? shiftMarkBySyllable(EditableLine line, int index, int direction) {
  if (index < 0 || index >= line.marks.length) return null;
  final mark = line.marks[index];
  final starts = syllableStarts(line.text);
  int? target;
  if (direction == 1) {
    for (final start in starts) {
      if (start > mark.offset) {
        target = start;
        break;
      }
    }
  } else {
    for (final start in starts.reversed) {
      if (start < mark.offset) {
        target = start;
        break;
      }
    }
  }
  return target == null ? null : moveMark(line, index, target);
}

/// Sets, replaces or (empty text) clears the annotation that opens the line.
/// Null when [text] is not savable.
EditableLine? setLineAnnotation(EditableLine line, String text) {
  final first = line.marks.indexWhere(
    (mark) => mark.offset == 0 && mark.kind == MarkKind.annotation,
  );
  final hasOwn = first >= 0;
  if (text.trim().isEmpty) return hasOwn ? removeMark(line, first) : line;
  final value = normalizeAnnotationInput(text);
  if (value == null) return null;
  if (hasOwn) return replaceMark(line, first, value);
  return _checked(EditableLine(
    line.text,
    _insertMark(
      line.marks,
      LineMark(0, MarkKind.annotation, value),
      atGroupStart: true,
    ),
  ));
}

/// Quick choices offered for an annotation; any other text can be typed. Same list in the web editor.
const List<String> annotationSuggestions = [
  '2x',
  'Só voz',
  'Instrumental',
  'Pausa',
  'Ritardando',
  'Sobe ½ tom',
];

/// The annotation that opens the line, or null.
String? getLineAnnotation(EditableLine line) {
  for (final mark in line.marks) {
    if (mark.offset == 0 && mark.kind == MarkKind.annotation) return mark.value;
  }
  return null;
}

// Part annotations live on their own line right below the section header, so
// the header line stays exactly `[Refrão]` and keeps being recognised as a
// section label.
final RegExp _sectionHeader = RegExp(
  r'^\s*\[\s*((?:Verso|Refrão|Refrao|Coro|Ponte|Intro|Interlúdio|Interludio|Final|Strophe|Chorus|Bridge)(?:\s+\d{1,2})?)\s*\]\s*$',
  caseSensitive: false,
);
// One single annotation and nothing else: `{{a}}{{b}}` or `{{x}} lyric {{y}}` are lyric lines, not a part note.
final RegExp _partAnnotationLine =
    RegExp(r'^\s*\{\{(?!\^)((?:(?!\}\}).)*)\}\}\s*$');

/// Whether [line] is exactly a section header such as `[Refrão]` (web `getSectionLabel`).
bool isSectionHeaderLine(String line) => _sectionHeader.hasMatch(line);

/// Whether [line] is a tablature line, which the editor never touches.
bool isTablatureText(String line) => _isTablature(line);

bool _isHeader(List<String> lines, int index) =>
    index >= 0 && index < lines.length && _sectionHeader.hasMatch(lines[index]);

String? getPartAnnotation(List<String> lines, int headerIndex) {
  if (!_isHeader(lines, headerIndex)) return null;
  if (headerIndex + 1 >= lines.length) return null;
  return _partAnnotationLine.firstMatch(lines[headerIndex + 1])?.group(1);
}

/// Sets or (empty text) clears the annotation below section header
/// [headerIndex]. Null when not a header or not savable.
List<String>? setPartAnnotation(List<String> lines, int headerIndex, String text) {
  if (!_isHeader(lines, headerIndex)) return null;
  final has = getPartAnnotation(lines, headerIndex) != null;
  final result = [...lines];
  if (text.trim().isEmpty) {
    if (has) result.removeAt(headerIndex + 1);
    return result;
  }
  final value = normalizeAnnotationInput(text);
  if (value == null || value.startsWith('^')) return null;
  if (has) {
    result[headerIndex + 1] = '{{$value}}';
  } else {
    result.insert(headerIndex + 1, '{{$value}}');
  }
  return result;
}

class HarmonicDegree {
  final String degree;
  final String triad;
  final String seventh;

  const HarmonicDegree(this.degree, this.triad, this.seventh);
}

const _sharpNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const _flatNames = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const _naturalPc = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11};
const _majorField = [
  (0, 'I', '', '7M'), (2, 'ii', 'm', 'm7'), (4, 'iii', 'm', 'm7'),
  (5, 'IV', '', '7M'), (7, 'V', '', '7'), (9, 'vi', 'm', 'm7'),
  (11, 'vii°', 'º', 'm7(b5)'),
];
const _minorField = [
  (0, 'i', 'm', 'm7'), (2, 'ii°', 'º', 'm7(b5)'), (3, 'III', '', '7M'),
  (5, 'iv', 'm', 'm7'), (7, 'v', 'm', 'm7'), (8, 'VI', '', '7M'),
  (10, 'VII', '', '7'),
];
final RegExp _fieldKey =
    RegExp(r'^\s*([A-Ga-g])([#b♯♭]?)\s*(m(?!aj)|min|-)?\s*$');

/// Diatonic triads and sevenths of [key] (major, or natural minor when the key
/// ends in "m"). Spelling follows the key (flats for flat keys) unless
/// [preferFlats] says otherwise. Unknown key: empty list.
List<HarmonicDegree> harmonicField(String? key, {bool? preferFlats}) {
  final match = _fieldKey.firstMatch(key ?? '');
  if (match == null) return const [];
  final accidental = switch (match.group(2)) {
    '#' || '♯' => 1,
    'b' || '♭' => -1,
    _ => 0,
  };
  final tonic =
      ((_naturalPc[match.group(1)!.toUpperCase()]! + accidental) % 12 + 12) % 12;
  final names = (preferFlats ?? keyPrefersFlats(key)) ? _flatNames : _sharpNames;
  final field = match.group(3) != null ? _minorField : _majorField;
  return [
    for (final (interval, degree, triad, seventh) in field)
      HarmonicDegree(
        degree,
        names[(tonic + interval) % 12] + triad,
        names[(tonic + interval) % 12] + seventh,
      ),
  ];
}

/// Undo/redo over any immutable snapshot (the editor uses the whole content).
class EditHistory<T> {
  static const int defaultLimit = 200;

  final List<T> past;
  final T present;
  final List<T> future;

  const EditHistory._(this.past, this.present, this.future);

  factory EditHistory.initial(T present) => EditHistory._(const [], present, const []);

  bool get canUndo => past.isNotEmpty;
  bool get canRedo => future.isNotEmpty;

  /// Records [next] as the new present; an unchanged value is not recorded and
  /// a new value clears the redo stack.
  EditHistory<T> commit(T next, {int limit = defaultLimit}) {
    if (next == present) return this;
    final all = [...past, present];
    final kept = all.length > limit ? all.sublist(all.length - limit) : all;
    return EditHistory._(kept, next, const []);
  }

  EditHistory<T> undo() {
    if (past.isEmpty) return this;
    return EditHistory._(
      past.sublist(0, past.length - 1),
      past.last,
      [present, ...future],
    );
  }

  EditHistory<T> redo() {
    if (future.isEmpty) return this;
    return EditHistory._([...past, present], future.first, future.sublist(1));
  }
}
