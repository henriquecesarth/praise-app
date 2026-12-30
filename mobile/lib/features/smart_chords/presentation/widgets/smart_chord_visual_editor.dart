import 'package:flutter/material.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';

import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/smart_chord_editing.dart';
import '../../domain/smart_chord_parser.dart';
import 'chord_edit_picker_sheet.dart';
import 'musical_progression_line.dart';

/// Lets the screen that hosts the editor show undo and redo in its own bar. The
/// editor keeps the history; this only mirrors whether each step is available.
class SmartChordEditorController extends ChangeNotifier {
  bool _canUndo = false;
  bool _canRedo = false;
  VoidCallback? _undo;
  VoidCallback? _redo;

  bool get canUndo => _canUndo;
  bool get canRedo => _canRedo;

  void undo() => _undo?.call();
  void redo() => _redo?.call();

  void _attach(VoidCallback undo, VoidCallback redo) {
    _undo = undo;
    _redo = redo;
  }

  void _detach() {
    _undo = null;
    _redo = null;
  }

  void _update({required bool canUndo, required bool canRedo}) {
    if (canUndo == _canUndo && canRedo == _canRedo) return;
    _canUndo = canUndo;
    _canRedo = canRedo;
    notifyListeners();
  }
}

/// Chords above the syllable they sit on. Edits the same bracket text the Text
/// mode edits; every edit goes through the pure model in
/// `smart_chord_editing.dart`, which refuses anything that would not read back
/// as the same marks.
///
/// The sheet is drawn like the reader (same font, same chord position, same
/// placement rule). Touch targets are at least 48 dp. A tap on a syllable or a
/// chord opens the picker; a chord is moved by holding it and dragging it onto
/// another syllable, or, with a screen reader, with the actions "Mover para a
/// sílaba anterior/seguinte".
class SmartChordVisualEditor extends StatefulWidget {
  final String content;
  final String originalKey;
  final ValueChanged<String> onChanged;

  /// Off while the form is being saved: the editor shows the content but ignores taps.
  final bool enabled;

  /// Mirrors undo/redo to the screen's bar when given.
  final SmartChordEditorController? controller;

  /// The reader's font preference and size, so a chord sits where the reader draws it.
  final String? fontFamily;
  final List<String>? fontFamilyFallback;
  final double fontSize;

  const SmartChordVisualEditor({
    super.key,
    required this.content,
    required this.originalKey,
    required this.onChanged,
    this.enabled = true,
    this.controller,
    this.fontFamily,
    this.fontFamilyFallback,
    this.fontSize = 17,
  });

  @override
  State<SmartChordVisualEditor> createState() => _SmartChordVisualEditorState();
}

class _SourceLine {
  final String body;
  final String eol;
  const _SourceLine(this.body, this.eol);
}

class _Selection {
  final int line;
  final int offset;
  final int? markIndex;
  const _Selection(this.line, this.offset, this.markIndex);
}

/// The annotation being edited: a line (its text at offset 0) or a part (the line below its header).
class _AnnotTarget {
  final bool isPart;
  final int line;
  const _AnnotTarget.line(this.line) : isPart = false;
  const _AnnotTarget.part(this.line) : isPart = true;
}

class _MarkDrag {
  final int line;
  final int markIndex;
  final String value;
  const _MarkDrag(this.line, this.markIndex, this.value);
}

/// A bracketed bar progression ("[| G7M | D |]"): a stretch of the line, not a
/// chord over a syllable.
bool isBarMark(LineMark mark) =>
    mark.kind == MarkKind.chord && RegExp(r'[|%]').hasMatch(mark.value);

const double _kTarget = 48;

/// Space between lyric lines.
const double _kLineGap = 24;

/// Width of the fixed margin column that holds the note icon of each line.
const double _kGutter = 28;

/// How far above or below a syllable, chord or note icon a tap still reaches
/// it. The compact cells are about 25-37 dp tall; with this margin on both
/// sides every one of them is at least 48 dp tall to the finger. It is half the
/// line gap, so the margins of neighbouring lines never meet a real target.
const double kVisualEditorTouchReach = _kLineGap / 2;

// The "\r" of a CRLF line stays out of the line that is edited and is put back
// when saving.
List<_SourceLine> _splitContent(String content) => [
  for (final line in content.split('\n'))
    line.endsWith('\r')
        ? _SourceLine(line.substring(0, line.length - 1), '\r')
        : _SourceLine(line, ''),
];

String _joinContent(List<_SourceLine> lines) =>
    lines.map((line) => line.body + line.eol).join('\n');

/// Cells of a lyric line: every syllable, every whitespace run and every place
/// that already holds a mark. A label such as "Intro:" is one cell, never split
/// into syllables.
List<(int, int)> _segmentsOf(EditableLine line) {
  final text = line.text;
  final bounds = <int>{0};
  if (!isLabelLine(text)) {
    bounds.addAll(syllableStarts(text));
    for (final run in RegExp(r'\s+').allMatches(text)) {
      bounds
        ..add(run.start)
        ..add(run.end);
    }
  }
  for (final mark in line.marks) {
    bounds.add(mark.offset);
  }
  final sorted = bounds.where((b) => b >= 0 && b < text.length).toList()
    ..sort();
  return [
    for (var i = 0; i < sorted.length; i++)
      (sorted[i], i + 1 < sorted.length ? sorted[i + 1] : text.length),
  ];
}

class _SmartChordVisualEditorState extends State<SmartChordVisualEditor> {
  late EditHistory<String> _history;
  late String _present;
  _Selection? _selected;
  _AnnotTarget? _annot;
  String? _notice;
  List<String> _bodies = const [];

  // Compact cells keep a small layout box; taps that miss every cell by a few
  // dp (inside kVisualEditorTouchReach) are given to the nearest one by
  // _tapNearest. Real hits never get here: the InkWell of the cell wins them.
  final Map<String, ({GlobalKey key, VoidCallback onTap})> _targets = {};
  final Map<String, GlobalKey> _targetKeys = {};

  Widget _target(String id, VoidCallback onTap, Widget child) {
    final key = _targetKeys.putIfAbsent(id, () => GlobalKey(debugLabel: id));
    _targets[id] = (key: key, onTap: onTap);
    return KeyedSubtree(key: key, child: child);
  }

  double _textWidth(String text, TextStyle? style) {
    final painter = TextPainter(
      text: TextSpan(
        text: text,
        style: DefaultTextStyle.of(context).style.merge(style),
      ),
      textDirection: TextDirection.ltr,
      textScaler: MediaQuery.textScalerOf(context),
    )..layout();
    final width = painter.width;
    painter.dispose();
    return width;
  }

  /// Height of the chord row: the chord chip is its text (line height 1.3) plus
  /// 7 dp of padding and a 1 dp border on each side.
  double _chordTierHeight(TextStyle? chordStyle) =>
      MediaQuery.textScalerOf(context).scale(chordStyle?.fontSize ?? 16) *
          1.3 +
      16;

  /// Pickers sit right under the last row of cells. Taps on their empty parts
  /// must not fall through to _tapNearest and re-select a cell above.
  Widget _absorbTaps(Widget child) => GestureDetector(
    behavior: HitTestBehavior.opaque,
    onTap: () {},
    child: child,
  );

  void _tapNearest(Offset global) {
    VoidCallback? best;
    var bestDistance = double.infinity;
    for (final target in _targets.values) {
      final box = target.key.currentContext?.findRenderObject();
      if (box is! RenderBox || !box.attached || !box.hasSize) continue;
      final rect = box.localToGlobal(Offset.zero) & box.size;
      if (global.dx < rect.left || global.dx >= rect.right) continue;
      final distance = global.dy < rect.top
          ? rect.top - global.dy
          : (global.dy >= rect.bottom ? global.dy - rect.bottom : 0.0);
      if (distance > kVisualEditorTouchReach || distance >= bestDistance) {
        continue;
      }
      bestDistance = distance;
      best = target.onTap;
    }
    best?.call();
  }

  @override
  void initState() {
    super.initState();
    _present = widget.content;
    _history = EditHistory<String>.initial(widget.content);
    widget.controller?._attach(_undo, _redo);
    _syncController();
  }

  @override
  void didUpdateWidget(covariant SmartChordVisualEditor oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?._detach();
      widget.controller?._attach(_undo, _redo);
    }
    // Content changed from outside (Text mode edit, another chord): fresh history.
    if (widget.content != _present) {
      _present = widget.content;
      _history = EditHistory<String>.initial(widget.content);
      _selected = null;
      _annot = null;
      _notice = null;
    }
    _syncController();
  }

  @override
  void dispose() {
    widget.controller?._detach();
    super.dispose();
  }

  void _undo() {
    if (_history.canUndo) _travel(_history.undo());
  }

  void _redo() {
    if (_history.canRedo) _travel(_history.redo());
  }

  /// Tells the host bar whether undo and redo are available, after the frame
  /// (the bar is rebuilt by the notification).
  void _syncController() {
    final controller = widget.controller;
    if (controller == null) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      controller._update(canUndo: _history.canUndo, canRedo: _history.canRedo);
    });
  }

  List<_SourceLine> get _lines => _splitContent(widget.content);

  void _commit(String next) {
    _present = next;
    _history = _history.commit(next);
    widget.onChanged(next);
    _syncController();
  }

  EditableLine? _applyToLine(
    int lineIndex,
    EditableLine? Function(EditableLine line) edit,
  ) {
    final lines = _lines;
    final result = edit(parseLine(lines[lineIndex].body));
    if (result == null) {
      setState(() => _setNotice('Não foi possível aplicar essa alteração aqui.'));
      return null;
    }
    setState(() => _setNotice(null));
    _commit(
      _joinContent([
        for (var i = 0; i < lines.length; i++)
          i == lineIndex
              ? _SourceLine(lineToRaw(result), lines[i].eol)
              : lines[i],
      ]),
    );
    return result;
  }

  void _travel(EditHistory<String> next) {
    setState(() {
      _history = next;
      _present = next.present;
      _selected = null;
      _annot = null;
      _setNotice(null);
    });
    widget.onChanged(next.present);
    _syncController();
  }

  // The line last touched: it holds the note icon and a faint highlight. It
  // stays after the picker closes, so the icon can still be reached.
  int? _activeLine;
  int _activePartHeader = -1;

  // What a screen reader hears after a chord was moved by its actions.
  String? _moveNote;
  bool _sheetOpen = false;
  final ValueNotifier<String?> _pickerError = ValueNotifier<String?>(null);

  void _setNotice(String? value) {
    _notice = value;
    _pickerError.value = value;
  }

  void _select(_Selection selection) {
    setState(() {
      _setNotice(null);
      _moveNote = null;
      _annot = null;
      _selected = selection;
      _activeLine = selection.line;
    });
    _showPicker(selection);
  }

  /// The picker is a modal sheet; while it is up, taps outside close it, so
  /// there is never a second one.
  Future<void> _showPicker(_Selection selection) async {
    if (_sheetOpen || !mounted) return;
    final lines = _lines;
    if (selection.line >= lines.length) return;
    final line = parseLine(lines[selection.line].body);
    final markIndex = selection.markIndex;
    final picked = markIndex != null && markIndex < line.marks.length
        ? line.marks[markIndex]
        : null;
    final segment = _segmentsOf(line)
        .where((s) => s.$1 == selection.offset)
        .map((s) => s.$2)
        .firstOrNull;
    int within(int value) =>
        value < 0 ? 0 : (value > line.text.length ? line.text.length : value);
    final syllable = line.text.substring(
      within(selection.offset),
      within(segment ?? selection.offset),
    );
    _sheetOpen = true;
    await showChordEditPickerSheet(
      context,
      syllable: syllable,
      mark: picked?.kind == MarkKind.chord ? picked : null,
      annotMark: picked?.kind == MarkKind.annotation ? picked : null,
      partAvailable: _partAvailableFor(selection.line),
      field: harmonicField(widget.originalKey),
      error: _pickerError,
      onApply: (chord) => _applyChord(selection, chord),
      onApplyAnnotation: (text, scope) =>
          _applyInlineAnnotation(selection, text, scope),
      onRemove: () => markIndex != null && _removeMarkAt(selection.line, markIndex),
    );
    _sheetOpen = false;
    if (!mounted) return;
    setState(() {
      _selected = null;
      _setNotice(null);
    });
  }

  void _openAnnot(_AnnotTarget target) => setState(() {
    _setNotice(null);
    _selected = null;
    _annot = target;
    _activeLine = target.line;
  });

  void _closeAnnot() => setState(() {
    _annot = null;
    _setNotice(null);
  });

  bool _applyAnnotation(_AnnotTarget target, String text) {
    if (!target.isPart) {
      if (_applyToLine(target.line, (line) => setLineAnnotation(line, text)) !=
          null) {
        _closeAnnot();
        return true;
      }
      return false;
    }
    final lines = _lines;
    final bodies = [for (final line in lines) line.body];
    final result = setPartAnnotation(bodies, target.line, text);
    if (result == null) {
      setState(() => _setNotice('Não foi possível aplicar essa alteração aqui.'));
      return false;
    }
    final next = [...lines];
    final header = lines[target.line];
    if (result.length > bodies.length) {
      // A new line below the header; when the header was the last line it gets the line break instead.
      final isLast = target.line == lines.length - 1;
      next.insert(
        target.line + 1,
        _SourceLine(result[target.line + 1], isLast ? '' : header.eol),
      );
      if (isLast) {
        next[target.line] = _SourceLine(
          header.body,
          widget.content.contains('\r\n') ? '\r' : '',
        );
      }
    } else if (result.length < bodies.length) {
      final removed = lines[target.line + 1];
      next.removeAt(target.line + 1);
      next[target.line] = _SourceLine(header.body, removed.eol);
    } else {
      next[target.line + 1] = _SourceLine(
        result[target.line + 1],
        lines[target.line + 1].eol,
      );
    }
    setState(() => _setNotice(null));
    _commit(_joinContent(next));
    _closeAnnot();
    return true;
  }

  bool _applyChord(_Selection selection, String chord) {
    final result = _applyToLine(
      selection.line,
      (line) => selection.markIndex != null
          ? replaceMark(line, selection.markIndex!, chord)
          : addChord(line, selection.offset, chord),
    );
    return result != null;
  }

  // Annotation from the syllable picker: here (inline at the syllable), the
  // whole line, or the part the line belongs to.
  bool _applyInlineAnnotation(
    _Selection selection,
    String text,
    ChordAnnotScope scope,
  ) {
    if (scope == ChordAnnotScope.line) {
      return _applyToLine(
            selection.line,
            (line) => setLineAnnotation(line, text),
          ) !=
          null;
    }
    if (scope == ChordAnnotScope.part) {
      final lines = _lines;
      var header = -1;
      for (var i = selection.line - 1; i >= 0 && header < 0; i--) {
        if (isSectionHeaderLine(lines[i].body)) header = i;
      }
      if (header < 0) {
        setState(() => _setNotice('Esta linha não está em uma parte.'));
        return false;
      }
      return _applyAnnotation(_AnnotTarget.part(header), text);
    }
    final markIndex = selection.markIndex;
    final result = _applyToLine(selection.line, (line) {
      final existing = markIndex != null && markIndex < line.marks.length
          ? line.marks[markIndex]
          : null;
      return existing?.kind == MarkKind.annotation
          ? replaceMark(line, markIndex!, text)
          : addAnnotation(line, selection.offset, text);
    });
    return result != null;
  }

  // A part with no line under it can never be reached through a line: its
  // note icon stays visible.
  bool _isEmptyPart(int headerIndex) {
    for (var i = headerIndex + 1; i < _bodies.length; i++) {
      if (_bodies[i].trim().isEmpty) continue;
      return isSectionHeaderLine(_bodies[i]);
    }
    return true;
  }

  bool _partAvailableFor(int lineIndex) {
    final lines = _lines;
    for (var i = 0; i < lineIndex && i < lines.length; i++) {
      if (isSectionHeaderLine(lines[i].body)) return true;
    }
    return false;
  }

  bool _removeMarkAt(int lineIndex, int markIndex) =>
      _applyToLine(lineIndex, (line) => removeMark(line, markIndex)) != null;

  /// The syllable a chord lands on, for the screen reader's announcement.
  String _syllableAt(EditableLine line, int offset) {
    final end = _segmentsOf(line)
        .where((s) => s.$1 == offset)
        .map((s) => s.$2)
        .firstOrNull;
    if (end == null) return '';
    return line.text.substring(offset, end).trim();
  }

  /// Moves a chord one syllable, from a screen reader action. Nothing opens.
  void _moveChordBy(int lineIndex, int markIndex, int direction) {
    final previous = parseLine(_lines[lineIndex].body);
    if (markIndex >= previous.marks.length) return;
    final value = previous.marks[markIndex].value;
    final result = _applyToLine(
      lineIndex,
      (line) => shiftMarkBySyllable(line, markIndex, direction),
    );
    if (result == null) {
      setState(() => _moveNote = direction < 0
          ? 'O acorde já está na primeira sílaba.'
          : 'O acorde já está na última sílaba.');
      return;
    }
    int count(List<LineMark> marks, int offset) =>
        marks.where((m) => m.offset == offset).length;
    int? target;
    for (final mark in result.marks) {
      if (count(result.marks, mark.offset) > count(previous.marks, mark.offset)) {
        target = mark.offset;
        break;
      }
    }
    final syllable = target == null ? '' : _syllableAt(result, target);
    setState(() => _moveNote =
        'Acorde $value movido para ${syllable.isEmpty ? 'o fim da linha' : 'a sílaba “$syllable”'}.');
  }

  void _drop(_MarkDrag drag, int lineIndex, int offset) {
    if (drag.line != lineIndex) return;
    final line = parseLine(_lines[lineIndex].body);
    if (drag.markIndex >= line.marks.length) return;
    // Released where it was picked up (a slow tap): that chord is picked, as a
    // tap would. Nothing is opened for the syllable below.
    if (line.marks[drag.markIndex].offset == offset) {
      _select(_Selection(lineIndex, offset, drag.markIndex));
      return;
    }
    // A move reorders the marks, so nothing stays selected.
    _applyToLine(lineIndex, (line) => moveMark(line, drag.markIndex, offset));
    setState(() => _selected = null);
  }

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final theme = Theme.of(context);
    final lines = _lines;
    _targets.clear();
    _bodies = [for (final line in lines) line.body];
    // The note icon of a part shows only while one of its lines is the active one.
    _activePartHeader = -1;
    final active = _activeLine;
    if (active != null && active < _bodies.length) {
      for (var i = active - 1; i >= 0 && _activePartHeader < 0; i--) {
        if (isSectionHeaderLine(_bodies[i])) _activePartHeader = i;
      }
    }
    return IgnorePointer(
      ignoring: !widget.enabled,
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(LogicalKeyboardKey.keyZ, control: true): _undo,
          const SingleActivator(LogicalKeyboardKey.keyY, control: true): _redo,
          const SingleActivator(
            LogicalKeyboardKey.keyZ,
            control: true,
            shift: true,
          ): _redo,
        },
        child: Column(
          key: const ValueKey('smart_chord_visual_editor'),
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (_moveNote != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    _moveNote!,
                    style: theme.textTheme.bodySmall?.copyWith(color: tones.muted),
                  ),
                ),
              ),
            if (_notice != null && _selected == null && _annot == null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    _notice!,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: tones.accentText,
                    ),
                  ),
                ),
              ),
            if (widget.content.trim().isEmpty)
              Padding(
                padding: const EdgeInsets.all(16),
                child: Text(
                  'Ainda não há letra. Escreva ou cole a cifra no modo Texto e volte ao modo Visual para posicionar os acordes.',
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: tones.muted,
                  ),
                ),
              )
            else
              GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTapUp: (details) => _tapNearest(details.globalPosition),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: tones.card,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: tones.surface2),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (var i = 0; i < lines.length; i++)
                        _buildLine(context, tones, lines[i], i),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildLine(
    BuildContext context,
    SerenoTones tones,
    _SourceLine source,
    int lineIndex,
  ) {
    final theme = Theme.of(context);
    final body = source.body;
    if (body.trim().isEmpty) return const SizedBox(height: 14);
    if (isSectionHeaderLine(body)) {
      final partNote = getPartAnnotation(_bodies, lineIndex);
      return Padding(
        padding: const EdgeInsets.only(top: 12, bottom: 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Flexible(
                  child: Semantics(
                    header: true,
                    child: Text(
                      body.trim().replaceAll(RegExp(r'^\[|\]$'), '').toUpperCase(),
                      style: theme.textTheme.labelMedium?.copyWith(
                        color: tones.muted,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.8,
                      ),
                    ),
                  ),
                ),
                if (partNote == null &&
                    (_activePartHeader == lineIndex ||
                        _isEmptyPart(lineIndex) ||
                        (_annot?.isPart == true && _annot!.line == lineIndex)))
                  _noteIconButton(
                    key: ValueKey('annot_add_part_$lineIndex'),
                    semantics: 'Adicionar anotação à parte',
                    padding: 16,
                    onTap: () => _openAnnot(_AnnotTarget.part(lineIndex)),
                  ),
              ],
            ),
            if (partNote == null)
              _buildAnnotPicker(tones, true, lineIndex, null),
          ],
        ),
      );
    }
    // The line right below a header that holds only `{{text}}` is the annotation of that part.
    if (lineIndex > 0 &&
        isSectionHeaderLine(_bodies[lineIndex - 1]) &&
        getPartAnnotation(_bodies, lineIndex - 1) != null) {
      final text = getPartAnnotation(_bodies, lineIndex - 1)!;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _noteChipButton(
            tones,
            key: ValueKey('annot_part_$lineIndex'),
            text: text,
            semantics: 'Anotação da parte: $text. Editar',
            onTap: () => _openAnnot(_AnnotTarget.part(lineIndex - 1)),
          ),
          _buildAnnotPicker(tones, true, lineIndex - 1, text),
        ],
      );
    }
    if (isTablatureText(body)) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Text(
            body,
            style: const TextStyle(fontFamily: 'monospace', fontSize: 13),
          ),
        ),
      );
    }

    final line = parseLine(body);
    final lineNote = getLineAnnotation(line);
    final lineNoteIndex = line.marks.indexWhere(
      (m) => m.offset == 0 && m.kind == MarkKind.annotation,
    );
    final segments = _segmentsOf(line);
    var selectedHere = _selected?.line == lineIndex ? _selected : null;
    // A stale mark index (content changed under the picker) is treated as "no selection".
    if (selectedHere?.markIndex != null &&
        selectedHere!.markIndex! >= line.marks.length) {
      selectedHere = null;
    }
    final isActive = _activeLine == lineIndex;

    // Same font and size as the reader. The chord is drawn over its syllable
    // and never widens it; space is opened before a cell only where two chords
    // would touch, and inside a word the chord alone moves right
    // (chordPlacement, the rule of the reader and of the PDF).
    final baseStyle = TextStyle(
      fontFamily: widget.fontFamily,
      fontFamilyFallback: widget.fontFamilyFallback,
      fontSize: widget.fontSize,
      color: theme.colorScheme.onSurface,
      height: 1.3,
    );
    final chordStyle = baseStyle.copyWith(
      fontWeight: FontWeight.w700,
      color: theme.colorScheme.primary,
    );
    final defaultStyle = DefaultTextStyle.of(context).style;
    final noteChipStyle = defaultStyle.merge(
      const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
    );
    final pillStyle = defaultStyle.merge(
      const TextStyle(fontSize: 12, fontStyle: FontStyle.italic),
    );
    final tierHeight = _chordTierHeight(chordStyle);

    double markWidth(int index) {
      final mark = line.marks[index];
      if (mark.kind == MarkKind.chord) {
        return _textWidth(mark.value, chordStyle) + 14;
      }
      final shown = mark.value.startsWith('^')
          ? mark.value.substring(1)
          : mark.value;
      return index == lineNoteIndex
          ? _textWidth(shown, noteChipStyle) + 26
          : _textWidth(shown, pillStyle) + 20;
    }

    // Every cell of the line, in order: syllables, spaces and the end of the line.
    final isLabel = isLabelLine(line.text);
    final specs = <({int start, String label, String text, bool isEnd})>[
      for (final (start, end) in segments)
        (
          start: start,
          label: line.text.substring(start, end).trim().isEmpty
              ? 'Espaço, posição $start'
              : (isLabel
                    ? 'Rótulo ${line.text.substring(start, end).trim()}'
                    : 'Sílaba ${line.text.substring(start, end)}'),
          text: line.text.substring(start, end),
          isEnd: false,
        ),
      (start: line.text.length, label: 'Fim da linha', text: '＋', isEnd: true),
    ];
    // A cell that continues a word never gets space opened before it. The end
    // cell belongs to the last word unless the line ends with a space.
    final inWord = List<bool>.filled(specs.length, false);
    var openWord = false;
    for (var i = 0; i < specs.length; i++) {
      final spec = specs[i];
      if (spec.isEnd) {
        inWord[i] = openWord;
      } else if (spec.text.trim().isEmpty) {
        openWord = false;
      } else {
        inWord[i] = openWord;
        openWord = true;
      }
    }
    final slots = <ChordPlacementSlot>[
      for (var i = 0; i < specs.length; i++)
        (
          width:
              _textWidth(specs[i].text.replaceAll(' ', '\u00A0'), baseStyle) +
              (specs[i].isEnd ? 12 : 0),
          tier: () {
            var width = 0.0;
            var any = false;
            for (var m = 0; m < line.marks.length; m++) {
              if (line.marks[m].offset == specs[i].start &&
                  !isBarMark(line.marks[m])) {
                any = true;
                width += markWidth(m);
              }
            }
            return any ? width : null;
          }(),
          inWord: inWord[i],
        ),
    ];
    final placement = chordPlacement(slots, readerChordGap(widget.fontSize));
    final pads = placement.pads;
    final shifts = placement.shifts;

    Widget cell(int index) {
      final spec = specs[index];
      final start = spec.start;
      final isEnd = spec.isEnd;
      final here = line.marks.indexWhere(
        (m) =>
            m.kind == MarkKind.chord && m.offset == start && !isBarMark(m),
      );
      void selectCell() =>
          _select(_Selection(lineIndex, start, here >= 0 ? here : null));
      final markWidgets = <Widget>[
        for (var m = 0; m < line.marks.length; m++)
          if (line.marks[m].offset == start && !isBarMark(line.marks[m]))
            _buildMark(
              tones,
              chordStyle,
              lineIndex,
              line.marks[m],
              m,
              selectedHere,
              isLineNote: m == lineNoteIndex,
            ),
      ];
      return Padding(
        padding: EdgeInsets.only(left: pads[index]),
        child: DragTarget<_MarkDrag>(
          onWillAcceptWithDetails: (details) {
            final accepts = details.data.line == lineIndex;
            // A light tick each time the chord reaches another syllable.
            if (accepts) HapticFeedback.selectionClick();
            return accepts;
          },
          onAcceptWithDetails: (details) =>
              _drop(details.data, lineIndex, start),
          // The highlight is drawn behind the syllable only: a neighbouring
          // cell must never paint over a chord that overhangs it.
          builder: (context, candidates, _) => Stack(
            clipBehavior: Clip.none,
            children: [
              Padding(
                padding: EdgeInsets.only(
                  top: markWidgets.isEmpty ? 0 : tierHeight,
                ),
                child: Container(
                  decoration: BoxDecoration(
                    color: candidates.isNotEmpty
                        ? tones.accent
                        : (selectedHere?.offset == start
                              ? tones.surface2
                              : null),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  // Destination of a drag: filled with the accent colour and
                  // outlined (the outline is a foreground, so it never moves
                  // the layout).
                  foregroundDecoration: candidates.isNotEmpty
                      ? BoxDecoration(
                          border: Border.all(color: tones.accentText, width: 2),
                          borderRadius: BorderRadius.circular(4),
                        )
                      : null,
                  child: Semantics(
                    button: true,
                    excludeSemantics: true,
                    label: spec.label,
                    child: _target(
                      'cell:$lineIndex:$start',
                      selectCell,
                      InkWell(
                        borderRadius: BorderRadius.circular(4),
                        onTap: selectCell,
                        child: Padding(
                          padding: EdgeInsets.symmetric(
                            horizontal: isEnd ? 6 : 0,
                            vertical: 2,
                          ),
                          child: Text(
                            spec.text.replaceAll(' ', '\u00A0'),
                            style: baseStyle.copyWith(
                              color: candidates.isNotEmpty
                                  ? tones.onAccent
                                  : (isEnd ? tones.muted : null),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              if (markWidgets.isNotEmpty)
                Positioned(
                  // The chip's padding and border, so the chord text starts
                  // exactly where the syllable starts (same as the readers);
                  // inside a word the chord alone moves right (shift).
                  left: -7 + shifts[index],
                  top: 0,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: markWidgets,
                  ),
                ),
            ],
          ),
        ),
      );
    }

    // A bar progression sits in the flow of the line, after the label, wrapping
    // like text with its bars inline. It is not edited here (Text mode does).
    final items = <Widget>[];
    final word = <Widget>[];
    void flushWord() {
      if (word.isEmpty) return;
      items.add(
        Row(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.end,
          children: List<Widget>.of(word),
        ),
      );
      word.clear();
    }

    // The last bar block of the line: the end cell joins it when it comes right
    // after, so the "+" follows the last bar instead of wrapping alone.
    Widget Function(Widget? trailing)? lastBar;
    var lastBarItem = -1;

    void bars(int offset) {
      for (final mark in line.marks) {
        if (mark.offset != offset || !isBarMark(mark)) continue;
        flushWord();
        final bracketed = '[${mark.value}]';
        Widget build(Widget? trailing) => Semantics(
              label: 'Progressão ${mark.value}',
              child: Padding(
                padding: const EdgeInsets.only(right: 8, bottom: 2),
                child: SmartChordParser.progressionTokens(bracketed) != null
                    ? MusicalProgressionLine(
                        line: bracketed,
                        fontSize: widget.fontSize,
                        fontFamily: widget.fontFamily ?? 'monospace',
                        fontFamilyFallback: widget.fontFamilyFallback,
                        trailing: trailing,
                      )
                    : trailing == null
                        ? Text(mark.value, style: chordStyle)
                        : Row(
                            mainAxisSize: MainAxisSize.min,
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              Flexible(child: Text(mark.value, style: chordStyle)),
                              trailing,
                            ],
                          ),
              ),
            );
        lastBar = build;
        lastBarItem = items.length;
        items.add(build(null));
      }
    }

    // Words stay whole: the syllables of a word sit side by side, and are only
    // separate touch targets. Spaces and the end of the line are cells too.
    for (var i = 0; i < specs.length; i++) {
      bars(specs[i].start);
      // The end-of-line cell sticks to the last word, or to the last bar, so
      // it never wraps alone onto a row of its own.
      if (specs[i].isEnd && word.isNotEmpty) {
        word.add(cell(i));
      } else if (specs[i].isEnd &&
          lastBar != null &&
          lastBarItem == items.length - 1) {
        items[lastBarItem] = lastBar!(cell(i));
      } else if (specs[i].isEnd || specs[i].text.trim().isEmpty) {
        flushWord();
        items.add(cell(i));
      } else {
        word.add(cell(i));
      }
    }
    flushWord();

    return Padding(
      padding: const EdgeInsets.only(bottom: _kLineGap),
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: isActive ? tones.surface2.withValues(alpha: 0.45) : null,
          borderRadius: BorderRadius.circular(6),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // The note icon lives in a fixed column of the margin, outside the
            // flow of the lyric: it never wraps and stays next to the label.
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: _kGutter,
                  child: lineNote == null && isActive
                      ? Padding(
                          padding: EdgeInsets.only(
                            top: line.marks.isEmpty ? 0 : tierHeight,
                          ),
                          child: _noteIconButton(
                            key: ValueKey('annot_add_line_$lineIndex'),
                            semantics:
                                'Adicionar anotação à linha ${lineIndex + 1}',
                            onTap: () =>
                                _openAnnot(_AnnotTarget.line(lineIndex)),
                          ),
                        )
                      : null,
                ),
                Expanded(
                  child: Wrap(
                    crossAxisAlignment: WrapCrossAlignment.end,
                    runSpacing: _kLineGap,
                    children: items,
                  ),
                ),
              ],
            ),
            _buildAnnotPicker(tones, false, lineIndex, lineNote),
          ],
        ),
      ),
    );
  }

  Widget _buildMark(
    SerenoTones tones,
    TextStyle chordStyle,
    int lineIndex,
    LineMark mark,
    int markIndex,
    _Selection? selectedHere, {
    bool isLineNote = false,
  }) {
    if (mark.kind == MarkKind.annotation) {
      final shown = mark.value.startsWith('^')
          ? mark.value.substring(1)
          : mark.value;
      if (isLineNote) {
        return _noteChipButton(
          tones,
          key: ValueKey('annot_line_$lineIndex'),
          text: shown,
          semantics: 'Anotação da linha: $shown. Editar',
          onTap: () => _openAnnot(_AnnotTarget.line(lineIndex)),
        );
      }
      // Same gesture as a chord: tapping it opens the picker on the
      // Anotação tab to change or remove it.
      final noteSelected = selectedHere?.markIndex == markIndex;
      void selectNote() =>
          _select(_Selection(lineIndex, mark.offset, markIndex));
      return Semantics(
        button: true,
        excludeSemantics: true,
        label: 'Anotação: $shown. Editar',
        child: _target(
          'note-pill:$lineIndex:$markIndex',
          selectNote,
          InkWell(
            key: ValueKey('annot_inline_${lineIndex}_$markIndex'),
            borderRadius: BorderRadius.circular(999),
            onTap: selectNote,
            child: Container(
              margin: const EdgeInsets.only(right: 4, bottom: 6),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: noteSelected ? tones.pendingContainer : tones.surface2,
                border: Border.all(
                  color: noteSelected ? tones.accent : Colors.transparent,
                ),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                shown,
                style: TextStyle(
                  fontSize: 12,
                  fontStyle: FontStyle.italic,
                  color: noteSelected ? tones.accentText : tones.muted,
                ),
              ),
            ),
          ),
        ),
      );
    }
    final isSelected = selectedHere?.markIndex == markIndex;
    // Never use `Container.alignment` here: its Align fills the whole line and
    // breaks the chord/syllable cell. The chip is as big as the chord, in the
    // reader's chord style; the touch area is larger (see _tapNearest).
    final chip = Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 7),
      decoration: BoxDecoration(
        color: isSelected ? tones.pendingContainer : null,
        border: Border.all(
          color: isSelected ? tones.accent : Colors.transparent,
        ),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(mark.value, style: chordStyle),
    );
    void selectMark() =>
        _select(_Selection(lineIndex, mark.offset, markIndex));
    return Semantics(
      button: true,
      excludeSemantics: true,
      hint: 'Segure e arraste para outra sílaba',
      label: 'Acorde ${mark.value}',
      customSemanticsActions: {
        const CustomSemanticsAction(label: 'Mover para a sílaba anterior'): () =>
            _moveChordBy(lineIndex, markIndex, -1),
        const CustomSemanticsAction(label: 'Mover para a sílaba seguinte'): () =>
            _moveChordBy(lineIndex, markIndex, 1),
      },
      child: LongPressDraggable<_MarkDrag>(
        data: _MarkDrag(lineIndex, markIndex, mark.value),
        // A finger that moves before the hold is a scroll, not a pick-up.
        delay: const Duration(milliseconds: 300),
        // The ghost chord follows the finger, drawn above it so the finger
        // does not hide it: a filled accent chip with a shadow.
        dragAnchorStrategy: (draggable, context, position) => Offset(
          _textWidth(mark.value, chordStyle) / 2 + 16,
          72,
        ),
        feedback: Material(
          color: Colors.transparent,
          elevation: 6,
          borderRadius: BorderRadius.circular(8),
          child: Container(
            key: const ValueKey('drag_ghost'),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: tones.accent,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              mark.value,
              style: chordStyle.copyWith(color: tones.onAccent),
            ),
          ),
        ),
        childWhenDragging: Opacity(opacity: 0.35, child: chip),
        child: _target(
          'mark:$lineIndex:$markIndex',
          selectMark,
          InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: selectMark,
            child: chip,
          ),
        ),
      ),
    );
  }

  Widget _noteIconButton({
    required Key key,
    required String semantics,
    required VoidCallback onTap,
    double padding = 6,
  }) {
    final tones = SerenoTones.of(context);
    return Semantics(
      button: true,
      excludeSemantics: true,
      label: semantics,
      child: _target(
        'note-icon:$key',
        onTap,
        InkWell(
          key: key,
          borderRadius: BorderRadius.circular(999),
          onTap: onTap,
          child: Padding(
            padding: EdgeInsets.all(padding),
            child: Icon(
              Icons.sticky_note_2_outlined,
              size: 16,
              color: tones.muted,
            ),
          ),
        ),
      ),
    );
  }

  Widget _noteChipButton(
    SerenoTones tones, {
    required Key key,
    required String text,
    required String semantics,
    required VoidCallback onTap,
  }) {
    return Semantics(
      button: true,
      excludeSemantics: true,
      label: semantics,
      // Registered like cells and chords: a long note overhangs its cell, and
      // the part outside the cell is reached through _tapNearest.
      child: _target(
        'note-chip:$key',
        onTap,
        InkWell(
        key: key,
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.only(right: 4, left: 2, top: 2, bottom: 2),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
            decoration: BoxDecoration(
              color: tones.surface2,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(
              text,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: tones.accentText,
              ),
            ),
          ),
        ),
        ),
      ),
    );
  }

  Widget _buildAnnotPicker(
    SerenoTones tones,
    bool isPart,
    int line,
    String? value,
  ) {
    final annot = _annot;
    if (annot == null || annot.isPart != isPart || annot.line != line) {
      return const SizedBox.shrink();
    }
    return _absorbTaps(_AnnotationPicker(
      key: ValueKey('annot-picker-${isPart ? 'part' : 'line'}-$line'),
      tones: tones,
      title: isPart ? 'Anotação da parte' : 'Anotação da linha',
      value: value,
      error: _notice,
      onApply: (text) => _applyAnnotation(annot, text),
      onRemove: () => _applyAnnotation(annot, ''),
      onClose: _closeAnnot,
    ));
  }
}

class _AnnotationPicker extends StatefulWidget {
  final SerenoTones tones;
  final String title;
  final String? value;
  final String? error;
  final ValueChanged<String> onApply;
  final VoidCallback onRemove;
  final VoidCallback onClose;

  const _AnnotationPicker({
    super.key,
    required this.tones,
    required this.title,
    required this.value,
    required this.error,
    required this.onApply,
    required this.onRemove,
    required this.onClose,
  });

  @override
  State<_AnnotationPicker> createState() => _AnnotationPickerState();
}

class _AnnotationPickerState extends State<_AnnotationPicker> {
  late final TextEditingController _typed = TextEditingController(
    text: widget.value ?? '',
  );

  @override
  void dispose() {
    _typed.dispose();
    super.dispose();
  }

  bool get _invalid =>
      _typed.text.trim().isNotEmpty &&
      normalizeAnnotationInput(_typed.text) == null;
  bool get _canSubmit =>
      _typed.text.trim().isNotEmpty &&
      normalizeAnnotationInput(_typed.text) != null;

  void _submit() {
    if (_canSubmit) widget.onApply(_typed.text);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = widget.tones;
    final value = widget.value;
    return Container(
      key: const ValueKey('annotation_picker'),
      width: double.infinity,
      margin: const EdgeInsets.symmetric(vertical: 6),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: tones.card,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: tones.surface2, width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text.rich(
            TextSpan(
              children: [
                TextSpan(
                  text: '${widget.title} ',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                TextSpan(
                  text: value != null ? 'atual: “$value”' : 'sem anotação',
                  style: TextStyle(color: tones.muted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final suggestion in annotationSuggestions)
                OutlinedButton(
                  key: ValueKey('annot_suggestion_$suggestion'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                  ),
                  onPressed: () => widget.onApply(suggestion),
                  child: Text(suggestion),
                ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const ValueKey('annot_input'),
                  controller: _typed,
                  decoration: InputDecoration(
                    labelText: 'Digitar anotação',
                    hintText: 'Ex: Entra a bateria',
                    errorText: _invalid
                        ? 'Esse texto não pode ser salvo como anotação.'
                        : null,
                    border: serenoFieldBorder,
                  ),
                  onChanged: (_) => setState(() {}),
                  onSubmitted: (_) => _submit(),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                key: const ValueKey('annot_apply'),
                style: FilledButton.styleFrom(
                  minimumSize: const Size(_kTarget, _kTarget),
                ),
                onPressed: _canSubmit ? _submit : null,
                child: Text(value != null ? 'Trocar' : 'Adicionar'),
              ),
            ],
          ),
          if (widget.error != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Semantics(
                liveRegion: true,
                child: Text(
                  widget.error!,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: tones.accentText,
                  ),
                ),
              ),
            ),
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (value != null)
                OutlinedButton(
                  key: const ValueKey('annot_remove'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                  ),
                  onPressed: widget.onRemove,
                  child: const Text('Remover'),
                ),
              TextButton(
                key: const ValueKey('annot_close'),
                style: TextButton.styleFrom(
                  minimumSize: const Size(_kTarget, _kTarget),
                ),
                onPressed: widget.onClose,
                child: const Text('Fechar'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
