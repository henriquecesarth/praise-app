import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/smart_chord_editing.dart';

/// Chords above the syllable they sit on. Edits the same bracket text the Text
/// mode edits; every edit goes through the pure model in
/// `smart_chord_editing.dart`, which refuses anything that would not read back
/// as the same marks.
///
/// Touch targets are at least 48 dp. A chord is moved with a long press and
/// drag, or with the "← sílaba" / "sílaba →" buttons.
class SmartChordVisualEditor extends StatefulWidget {
  final String content;
  final String originalKey;
  final ValueChanged<String> onChanged;

  /// Off while the form is being saved: the editor shows the content but ignores taps.
  final bool enabled;

  const SmartChordVisualEditor({
    super.key,
    required this.content,
    required this.originalKey,
    required this.onChanged,
    this.enabled = true,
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

class _MarkDrag {
  final int line;
  final int markIndex;
  final String value;
  const _MarkDrag(this.line, this.markIndex, this.value);
}

const double _kTarget = 48;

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
/// that already holds a mark.
List<(int, int)> _segmentsOf(EditableLine line) {
  final text = line.text;
  final bounds = <int>{0, ...syllableStarts(text)};
  for (final mark in line.marks) {
    bounds.add(mark.offset);
  }
  for (final run in RegExp(r'\s+').allMatches(text)) {
    bounds
      ..add(run.start)
      ..add(run.end);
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
  String? _notice;

  @override
  void initState() {
    super.initState();
    _present = widget.content;
    _history = EditHistory<String>.initial(widget.content);
  }

  @override
  void didUpdateWidget(covariant SmartChordVisualEditor oldWidget) {
    super.didUpdateWidget(oldWidget);
    // Content changed from outside (Text mode edit, another chord): fresh history.
    if (widget.content != _present) {
      _present = widget.content;
      _history = EditHistory<String>.initial(widget.content);
      _selected = null;
      _notice = null;
    }
  }

  List<_SourceLine> get _lines => _splitContent(widget.content);

  void _commit(String next) {
    _present = next;
    _history = _history.commit(next);
    widget.onChanged(next);
  }

  EditableLine? _applyToLine(
    int lineIndex,
    EditableLine? Function(EditableLine line) edit,
  ) {
    final lines = _lines;
    final result = edit(parseLine(lines[lineIndex].body));
    if (result == null) {
      setState(() => _notice = 'Não foi possível aplicar essa alteração aqui.');
      return null;
    }
    setState(() => _notice = null);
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
      _notice = null;
    });
    widget.onChanged(next.present);
  }

  void _select(_Selection selection) => setState(() {
    _notice = null;
    _selected = selection;
  });

  void _closePicker() => setState(() {
    _selected = null;
    _notice = null;
  });

  void _applyChord(_Selection selection, String chord) {
    final result = _applyToLine(
      selection.line,
      (line) => selection.markIndex != null
          ? replaceMark(line, selection.markIndex!, chord)
          : addChord(line, selection.offset, chord),
    );
    if (result != null) _closePicker();
  }

  void _removeMarkAt(int lineIndex, int markIndex) {
    if (_applyToLine(lineIndex, (line) => removeMark(line, markIndex)) !=
        null) {
      _closePicker();
    }
  }

  void _shiftSelected(_Selection selection, int direction) {
    final markIndex = selection.markIndex;
    if (markIndex == null) return;
    final previous = parseLine(_lines[selection.line].body).marks;
    final result = _applyToLine(
      selection.line,
      (line) => shiftMarkBySyllable(line, markIndex, direction),
    );
    if (result == null) return;
    // The moved mark lands at the end of the marks that share its new offset:
    // the offset whose count grew.
    int count(List<LineMark> marks, int offset) =>
        marks.where((m) => m.offset == offset).length;
    int? target;
    for (final mark in result.marks) {
      if (count(result.marks, mark.offset) > count(previous, mark.offset)) {
        target = mark.offset;
        break;
      }
    }
    var index = -1;
    for (var i = 0; i < result.marks.length; i++) {
      if (result.marks[i].offset == target) index = i;
    }
    setState(() {
      _selected = index >= 0 && target != null
          ? _Selection(selection.line, target, index)
          : null;
    });
  }

  void _drop(_MarkDrag drag, int lineIndex, int offset) {
    if (drag.line != lineIndex) return;
    // A move reorders the marks, so an open picker would point at another chord: close it.
    if (_applyToLine(
          lineIndex,
          (line) => moveMark(line, drag.markIndex, offset),
        ) !=
        null) {
      _closePicker();
    }
  }

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final theme = Theme.of(context);
    final lines = _lines;
    return IgnorePointer(
      ignoring: !widget.enabled,
      child: CallbackShortcuts(
        bindings: {
          const SingleActivator(LogicalKeyboardKey.keyZ, control: true): () {
            if (_history.canUndo) _travel(_history.undo());
          },
          const SingleActivator(LogicalKeyboardKey.keyY, control: true): () {
            if (_history.canRedo) _travel(_history.redo());
          },
          const SingleActivator(
            LogicalKeyboardKey.keyZ,
            control: true,
            shift: true,
          ): () {
            if (_history.canRedo) _travel(_history.redo());
          },
        },
        child: Column(
          key: const ValueKey('smart_chord_visual_editor'),
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                OutlinedButton.icon(
                  key: const ValueKey('visual_undo'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                  ),
                  onPressed: _history.canUndo
                      ? () => _travel(_history.undo())
                      : null,
                  icon: const Icon(Icons.undo, size: 18),
                  label: const Text('Desfazer'),
                ),
                OutlinedButton.icon(
                  key: const ValueKey('visual_redo'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                  ),
                  onPressed: _history.canRedo
                      ? () => _travel(_history.redo())
                      : null,
                  icon: const Icon(Icons.redo, size: 18),
                  label: const Text('Refazer'),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Text(
                'Toque numa sílaba para pôr um acorde; toque num acorde para trocar, mover ou remover. Segure e arraste o acorde para outra sílaba.',
                style: theme.textTheme.bodySmall?.copyWith(color: tones.muted),
              ),
            ),
            if (_notice != null && _selected == null)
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
              Container(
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
      return Padding(
        padding: const EdgeInsets.only(top: 12, bottom: 4),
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
    final segments = _segmentsOf(line);
    var selectedHere = _selected?.line == lineIndex ? _selected : null;
    // A stale mark index (content changed under the picker) is treated as "no selection".
    if (selectedHere?.markIndex != null &&
        selectedHere!.markIndex! >= line.marks.length) {
      selectedHere = null;
    }
    final selectedMark = selectedHere?.markIndex != null
        ? line.marks[selectedHere!.markIndex!]
        : null;
    final picked = selectedHere;

    Widget cell(int start, String label, String text, {bool isEnd = false}) {
      final here = line.marks.indexWhere(
        (m) => m.kind == MarkKind.chord && m.offset == start,
      );
      return DragTarget<_MarkDrag>(
        onWillAcceptWithDetails: (details) => details.data.line == lineIndex,
        onAcceptWithDetails: (details) => _drop(details.data, lineIndex, start),
        builder: (context, candidates, _) => Container(
          decoration: BoxDecoration(
            color: candidates.isNotEmpty
                ? tones.successContainer
                : (selectedHere?.offset == start ? tones.surface2 : null),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.end,
                children: [
                  for (var m = 0; m < line.marks.length; m++)
                    if (line.marks[m].offset == start)
                      _buildMark(
                        tones,
                        lineIndex,
                        line.marks[m],
                        m,
                        selectedHere,
                      ),
                ],
              ),
              Semantics(
                button: true,
                excludeSemantics: true,
                label: label,
                child: InkWell(
                  borderRadius: BorderRadius.circular(8),
                  onTap: () => _select(
                    _Selection(lineIndex, start, here >= 0 ? here : null),
                  ),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: _kTarget,
                      minWidth: isEnd ? _kTarget : 28,
                    ),
                    child: Center(
                      widthFactor: 1,
                      child: Text(
                        text.replaceAll(' ', ' '),
                        style: theme.textTheme.bodyLarge?.copyWith(
                          color: isEnd ? tones.muted : null,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.end,
            children: [
              for (final (start, end) in segments)
                cell(
                  start,
                  line.text.substring(start, end).trim().isEmpty
                      ? 'Espaço, posição $start'
                      : 'Sílaba ${line.text.substring(start, end)}',
                  line.text.substring(start, end),
                ),
              cell(line.text.length, 'Fim da linha', '＋', isEnd: true),
            ],
          ),
          if (picked != null)
            _buildPicker(
              context,
              tones,
              picked,
              selectedMark,
              line.text.substring(
                picked.offset,
                segments
                        .where((s) => s.$1 == picked.offset)
                        .map((s) => s.$2)
                        .firstOrNull ??
                    picked.offset,
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildMark(
    SerenoTones tones,
    int lineIndex,
    LineMark mark,
    int markIndex,
    _Selection? selectedHere,
  ) {
    if (mark.kind == MarkKind.annotation) {
      return Container(
        margin: const EdgeInsets.only(right: 4, bottom: 6),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(
          color: tones.surface2,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(
          mark.value.startsWith('^') ? mark.value.substring(1) : mark.value,
          style: TextStyle(
            fontSize: 12,
            fontStyle: FontStyle.italic,
            color: tones.muted,
          ),
        ),
      );
    }
    final isSelected = selectedHere?.markIndex == markIndex;
    final chip = Container(
      constraints: const BoxConstraints(
        minHeight: _kTarget,
        minWidth: _kTarget,
      ),
      padding: const EdgeInsets.symmetric(horizontal: 10),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: isSelected ? tones.pendingContainer : null,
        border: Border.all(
          color: isSelected ? tones.accent : Colors.transparent,
        ),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        mark.value,
        style: TextStyle(fontWeight: FontWeight.w700, color: tones.accentText),
      ),
    );
    return Semantics(
      button: true,
      excludeSemantics: true,
      hint: 'Segure e arraste para outra sílaba',
      label: 'Acorde ${mark.value}',
      child: LongPressDraggable<_MarkDrag>(
        data: _MarkDrag(lineIndex, markIndex, mark.value),
        feedback: Material(color: Colors.transparent, child: chip),
        childWhenDragging: Opacity(opacity: 0.35, child: chip),
        child: InkWell(
          borderRadius: BorderRadius.circular(8),
          onTap: () => _select(_Selection(lineIndex, mark.offset, markIndex)),
          child: chip,
        ),
      ),
    );
  }

  Widget _buildPicker(
    BuildContext context,
    SerenoTones tones,
    _Selection selection,
    LineMark? mark,
    String syllable,
  ) {
    return _ChordPicker(
      key: ValueKey(
        'picker-${selection.line}:${selection.offset}:${selection.markIndex}',
      ),
      tones: tones,
      syllable: syllable,
      mark: mark,
      field: harmonicField(widget.originalKey),
      error: _notice,
      onApply: (chord) => _applyChord(selection, chord),
      onShift: (direction) => _shiftSelected(selection, direction),
      onRemove: () => _removeMarkAt(selection.line, selection.markIndex!),
      onClose: _closePicker,
    );
  }
}

class _ChordPicker extends StatefulWidget {
  final SerenoTones tones;
  final String syllable;
  final LineMark? mark;
  final List<HarmonicDegree> field;
  final String? error;
  final ValueChanged<String> onApply;
  final ValueChanged<int> onShift;
  final VoidCallback onRemove;
  final VoidCallback onClose;

  const _ChordPicker({
    super.key,
    required this.tones,
    required this.syllable,
    required this.mark,
    required this.field,
    required this.error,
    required this.onApply,
    required this.onShift,
    required this.onRemove,
    required this.onClose,
  });

  @override
  State<_ChordPicker> createState() => _ChordPickerState();
}

class _ChordPickerState extends State<_ChordPicker> {
  late final TextEditingController _typed = TextEditingController(
    text: widget.mark?.kind == MarkKind.chord ? widget.mark!.value : '',
  );

  @override
  void dispose() {
    _typed.dispose();
    super.dispose();
  }

  void _submit() {
    if (normalizeChordInput(_typed.text) != null) widget.onApply(_typed.text);
  }

  Widget _chordButton(String chord, String degree) => OutlinedButton(
    key: ValueKey('field_$chord'),
    style: OutlinedButton.styleFrom(
      minimumSize: const Size(_kTarget, _kTarget),
      padding: const EdgeInsets.symmetric(horizontal: 12),
    ),
    onPressed: () => widget.onApply(chord),
    child: Semantics(
      label: '$chord ($degree)',
      excludeSemantics: true,
      child: Text(chord),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = widget.tones;
    final mark = widget.mark;
    final invalid =
        _typed.text.trim().isNotEmpty &&
        normalizeChordInput(_typed.text) == null;
    final where = widget.syllable.trim().isEmpty
        ? 'neste ponto'
        : 'em “${widget.syllable.trim()}”';
    return Container(
      key: const ValueKey('chord_picker'),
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
                  text: mark != null ? 'Acorde ${mark.value} ' : 'Novo acorde ',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                TextSpan(
                  text: where,
                  style: TextStyle(color: tones.muted),
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          if (widget.field.isNotEmpty) ...[
            Text(
              'Tríades',
              style: theme.textTheme.labelSmall?.copyWith(color: tones.muted),
            ),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final d in widget.field) _chordButton(d.triad, d.degree),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'Com sétima',
              style: theme.textTheme.labelSmall?.copyWith(color: tones.muted),
            ),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final d in widget.field) _chordButton(d.seventh, d.degree),
              ],
            ),
            const SizedBox(height: 10),
          ],
          Row(
            children: [
              Expanded(
                child: TextField(
                  key: const ValueKey('chord_input'),
                  controller: _typed,
                  autocorrect: false,
                  enableSuggestions: false,
                  textCapitalization: TextCapitalization.none,
                  decoration: InputDecoration(
                    labelText: 'Digitar acorde',
                    hintText: 'Ex: Am7/G',
                    errorText: invalid ? 'Acorde não reconhecido.' : null,
                    border: serenoFieldBorder,
                  ),
                  onChanged: (_) => setState(() {}),
                  onSubmitted: (_) => _submit(),
                ),
              ),
              const SizedBox(width: 8),
              FilledButton(
                key: const ValueKey('chord_apply'),
                style: FilledButton.styleFrom(
                  minimumSize: const Size(_kTarget, _kTarget),
                ),
                onPressed: normalizeChordInput(_typed.text) == null
                    ? null
                    : _submit,
                child: Text(mark != null ? 'Trocar' : 'Adicionar'),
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
              if (mark != null) ...[
                OutlinedButton(
                  key: const ValueKey('chord_shift_left'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                  ),
                  onPressed: () => widget.onShift(-1),
                  child: const Text('← sílaba'),
                ),
                OutlinedButton(
                  key: const ValueKey('chord_shift_right'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                  ),
                  onPressed: () => widget.onShift(1),
                  child: const Text('sílaba →'),
                ),
                OutlinedButton(
                  key: const ValueKey('chord_remove'),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(_kTarget, _kTarget),
                    foregroundColor: tones.accentText,
                  ),
                  onPressed: widget.onRemove,
                  child: const Text('Remover'),
                ),
              ],
              OutlinedButton(
                key: const ValueKey('chord_close'),
                style: OutlinedButton.styleFrom(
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
