import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/smart_chord_editing.dart';

/// Where an annotation written from the syllable picker applies.
enum ChordAnnotScope { here, line, part }

const double _kTarget = 48;

/// The picker of the visual editor: a modal bottom sheet for one syllable or
/// one chord. It closes by tapping outside, dragging down or going back, and
/// has no footer. It sits above the keyboard, with the text field and the
/// "Adicionar"/"Trocar" button right under the tabs so neither is ever covered.
///
/// [onApply], [onApplyAnnotation] and [onRemove] return whether the edit was
/// applied; the sheet closes itself only then and otherwise keeps showing
/// [error].
Future<void> showChordEditPickerSheet(
  BuildContext context, {
  required String syllable,
  required LineMark? mark,
  required LineMark? annotMark,
  required bool partAvailable,
  required List<HarmonicDegree> field,
  required ValueListenable<String?> error,
  required bool Function(String chord) onApply,
  required bool Function(String text, ChordAnnotScope scope) onApplyAnnotation,
  required bool Function() onRemove,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    isDismissible: true,
    enableDrag: true,
    builder: (sheetContext) => ChordEditPickerSheet(
      syllable: syllable,
      mark: mark,
      annotMark: annotMark,
      partAvailable: partAvailable,
      field: field,
      error: error,
      onApply: onApply,
      onApplyAnnotation: onApplyAnnotation,
      onRemove: onRemove,
      onDone: () => Navigator.of(sheetContext).pop(),
    ),
  );
}

class ChordEditPickerSheet extends StatefulWidget {
  final String syllable;
  final LineMark? mark;
  final LineMark? annotMark;
  final bool partAvailable;
  final List<HarmonicDegree> field;
  final ValueListenable<String?> error;
  final bool Function(String chord) onApply;
  final bool Function(String text, ChordAnnotScope scope) onApplyAnnotation;
  final bool Function() onRemove;

  /// Closes the sheet after an edit was applied.
  final VoidCallback onDone;

  const ChordEditPickerSheet({
    super.key,
    required this.syllable,
    required this.mark,
    required this.annotMark,
    required this.partAvailable,
    required this.field,
    required this.error,
    required this.onApply,
    required this.onApplyAnnotation,
    required this.onRemove,
    required this.onDone,
  });

  @override
  State<ChordEditPickerSheet> createState() => _ChordEditPickerSheetState();
}

class _ChordEditPickerSheetState extends State<ChordEditPickerSheet> {
  late final TextEditingController _typed = TextEditingController(
    text: widget.mark?.kind == MarkKind.chord ? widget.mark!.value : '',
  );
  late final TextEditingController _annotTyped = TextEditingController(
    text: widget.annotMark?.value.replaceFirst(RegExp(r'^\^'), '') ?? '',
  );
  // 0 = Acorde, 1 = Anotação. Tapping an existing annotation opens the second.
  late int _tab = widget.annotMark != null ? 1 : 0;
  ChordAnnotScope _scope = ChordAnnotScope.here;
  bool _more = false;

  @override
  void dispose() {
    _typed.dispose();
    _annotTyped.dispose();
    super.dispose();
  }

  bool get _isAnnotation => _tab == 1;
  String? get _currentChord =>
      widget.mark?.kind == MarkKind.chord ? widget.mark!.value : null;
  String? get _currentAnnotation =>
      widget.annotMark?.value.replaceFirst(RegExp(r'^\^'), '');

  bool get _chordInvalid =>
      _typed.text.trim().isNotEmpty && normalizeChordInput(_typed.text) == null;
  bool get _annotInvalid =>
      _annotTyped.text.trim().isNotEmpty &&
      normalizeAnnotationInput(_annotTyped.text) == null;
  bool get _canSubmit => _isAnnotation
      ? _annotTyped.text.trim().isNotEmpty && !_annotInvalid
      : normalizeChordInput(_typed.text) != null;

  void _finish(bool applied) {
    if (applied) widget.onDone();
  }

  void _applyChord(String chord) => _finish(widget.onApply(chord));

  void _submit() {
    if (!_canSubmit) return;
    if (_isAnnotation) {
      _finish(widget.onApplyAnnotation(_annotTyped.text, _scope));
    } else {
      _applyChord(_typed.text);
    }
  }

  Widget _tabButton(int index, String key, String label) {
    final tones = SerenoTones.of(context);
    final on = _tab == index;
    return Expanded(
      child: TextButton(
        key: ValueKey(key),
        style: TextButton.styleFrom(
          minimumSize: const Size.fromHeight(_kTarget),
          foregroundColor: on ? tones.accentText : tones.muted,
        ),
        onPressed: () => setState(() => _tab = index),
        child: DecoratedBox(
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(
                color: on ? tones.accent : Colors.transparent,
                width: 3,
              ),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 8),
            child: Text(
              label,
              style: TextStyle(
                fontWeight: on ? FontWeight.w700 : FontWeight.w500,
              ),
            ),
          ),
        ),
      ),
    );
  }

  /// A row of the harmonic field: one line, every button the same width. The
  /// text shrinks instead of being cut, so "F#m" and "C#º" stay whole even
  /// with the largest system font.
  Widget _fieldRow(List<HarmonicDegree> field, String Function(HarmonicDegree) pick) {
    final tones = SerenoTones.of(context);
    final current = _currentChord;
    return Row(
      children: [
        for (final degree in field)
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 2),
              child: SizedBox(
                height: _kTarget,
                child: OutlinedButton(
                  key: ValueKey('field_${pick(degree)}'),
                  style: OutlinedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(horizontal: 2),
                    minimumSize: const Size(0, _kTarget),
                    backgroundColor:
                        current == pick(degree) ? tones.pendingContainer : null,
                    side: BorderSide(
                      color: current == pick(degree)
                          ? tones.accent
                          : tones.surface2,
                      width: current == pick(degree) ? 2 : 1,
                    ),
                  ),
                  onPressed: () => _applyChord(pick(degree)),
                  child: Semantics(
                    label: '${pick(degree)} (${degree.degree})',
                    excludeSemantics: true,
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      child: Text(
                        pick(degree),
                        maxLines: 1,
                        softWrap: false,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }

  List<Widget> _chordChildren(ThemeData theme, SerenoTones tones) {
    if (widget.field.isEmpty) return const [];
    return [
      const SizedBox(height: 12),
      Text(
        'Tríades do tom',
        style: theme.textTheme.labelSmall?.copyWith(color: tones.muted),
      ),
      const SizedBox(height: 4),
      _fieldRow(widget.field, (d) => d.triad),
      TextButton(
        key: const ValueKey('chord_more'),
        style: TextButton.styleFrom(minimumSize: const Size(0, _kTarget)),
        onPressed: () => setState(() => _more = !_more),
        child: Text(_more ? 'Menos acordes' : 'Mais acordes'),
      ),
      if (_more) ...[
        Text(
          'Com sétima',
          style: theme.textTheme.labelSmall?.copyWith(color: tones.muted),
        ),
        const SizedBox(height: 4),
        _fieldRow(widget.field, (d) => d.seventh),
      ],
    ];
  }

  List<Widget> _annotationChildren(ThemeData theme, SerenoTones tones) {
    const labels = {
      ChordAnnotScope.here: 'Aqui',
      ChordAnnotScope.line: 'Linha',
      ChordAnnotScope.part: 'Parte',
    };
    return [
      const SizedBox(height: 12),
      if (widget.annotMark == null) ...[
        Wrap(
          spacing: 8,
          children: [
            for (final scope in ChordAnnotScope.values)
              ChoiceChip(
                key: ValueKey('annot_scope_${scope.name}'),
                label: Text(labels[scope]!),
                selected: _scope == scope,
                onSelected: scope == ChordAnnotScope.part && !widget.partAvailable
                    ? null
                    : (_) => setState(() => _scope = scope),
              ),
          ],
        ),
        const SizedBox(height: 8),
      ],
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
              onPressed: () =>
                  _finish(widget.onApplyAnnotation(suggestion, _scope)),
              child: Text(suggestion),
            ),
        ],
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    final where = widget.syllable.trim().isEmpty
        ? 'neste ponto'
        : 'em “${widget.syllable.trim()}”';
    final removable = _isAnnotation ? _currentAnnotation != null : _currentChord != null;
    final shownCurrent = _isAnnotation ? _currentAnnotation : _currentChord;
    final invalid = _isAnnotation ? _annotInvalid : _chordInvalid;
    final controller = _isAnnotation ? _annotTyped : _typed;
    final submitLabel = (_isAnnotation ? widget.annotMark != null : widget.mark != null)
        ? 'Trocar'
        : 'Adicionar';

    // The sheet rides above the keyboard, so the field and its button stay in
    // view; a short screen (landscape) scrolls the rest.
    return AnimatedPadding(
      duration: const Duration(milliseconds: 100),
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        top: false,
        child: SingleChildScrollView(
          key: const ValueKey('chord_picker'),
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${_isAnnotation ? 'Anotação' : 'Acorde'} $where',
                          style: theme.textTheme.bodySmall?.copyWith(
                            color: tones.muted,
                          ),
                        ),
                        Text(
                          shownCurrent ?? 'Novo',
                          key: const ValueKey('chord_current'),
                          style: theme.textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w800,
                            color: shownCurrent == null
                                ? tones.muted
                                : tones.accentText,
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (removable)
                    IconButton(
                      key: const ValueKey('chord_remove'),
                      tooltip: _isAnnotation ? 'Remover anotação' : 'Remover acorde',
                      constraints: const BoxConstraints(
                        minWidth: _kTarget,
                        minHeight: _kTarget,
                      ),
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () => _finish(widget.onRemove()),
                    ),
                ],
              ),
              const SizedBox(height: 4),
              Row(
                children: [
                  _tabButton(0, 'tab_chord', 'Acorde'),
                  _tabButton(1, 'tab_annotation', 'Anotação'),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: TextField(
                      key: ValueKey(_isAnnotation ? 'annot_input' : 'chord_input'),
                      controller: controller,
                      autocorrect: false,
                      enableSuggestions: false,
                      textCapitalization: TextCapitalization.none,
                      scrollPadding: const EdgeInsets.all(160),
                      decoration: InputDecoration(
                        labelText: _isAnnotation ? 'Digitar anotação' : 'Digitar acorde',
                        hintText: _isAnnotation ? 'Ex: Entra a bateria' : 'Ex: Am7/G',
                        errorText: invalid
                            ? (_isAnnotation
                                ? 'Esse texto não pode ser salvo como anotação.'
                                : 'Acorde não reconhecido.')
                            : null,
                        border: serenoFieldBorder,
                      ),
                      onChanged: (_) => setState(() {}),
                      onSubmitted: (_) => _submit(),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    height: 56,
                    child: FilledButton(
                      key: ValueKey(_isAnnotation ? 'annot_apply' : 'chord_apply'),
                      style: FilledButton.styleFrom(
                        minimumSize: const Size(_kTarget, _kTarget),
                      ),
                      onPressed: _canSubmit ? _submit : null,
                      child: Text(submitLabel),
                    ),
                  ),
                ],
              ),
              ValueListenableBuilder<String?>(
                valueListenable: widget.error,
                builder: (context, message, _) => message == null
                    ? const SizedBox.shrink()
                    : Padding(
                        padding: const EdgeInsets.only(top: 6),
                        child: Semantics(
                          liveRegion: true,
                          child: Text(
                            message,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: tones.accentText,
                            ),
                          ),
                        ),
                      ),
              ),
              ..._isAnnotation
                  ? _annotationChildren(theme, tones)
                  : _chordChildren(theme, tones),
            ],
          ),
        ),
      ),
    );
  }
}
