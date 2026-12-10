import 'package:fleather/fleather.dart';
import 'package:flutter/material.dart';

import '../../domain/study_markdown.dart';

/// The formats a study supports, as 48 dp buttons above the keyboard.
class StudyEditorToolbar extends StatelessWidget {
  final FleatherController controller;
  final FocusNode editorFocus;
  final bool enabled;

  const StudyEditorToolbar({
    super.key,
    required this.controller,
    required this.editorFocus,
    this.enabled = true,
  });

  void _toggleInline(ParchmentAttribute<bool> attribute) {
    final on = controller.getSelectionStyle().containsSame(attribute);
    controller.formatSelection(on ? attribute.unset : attribute);
    editorFocus.requestFocus();
  }

  /// A line has one kind: heading, list, quote or plain paragraph.
  void _toggleLine(ParchmentAttribute attribute) {
    final on = controller.getSelectionStyle().containsSame(attribute);
    controller.formatSelection(ParchmentAttribute.heading.unset);
    controller.formatSelection(ParchmentAttribute.block.unset);
    if (!on) controller.formatSelection(attribute);
    editorFocus.requestFocus();
  }

  Future<void> _editLink(BuildContext context) async {
    var selection = controller.selection;
    final existing = studyLinkAt(controller.document, selection.start);
    if (selection.isCollapsed && existing != null) {
      selection = TextSelection(
          baseOffset: existing.start, extentOffset: existing.end);
    }

    final result = await showDialog<({String text, String? href})>(
      context: context,
      builder: (_) => _LinkDialog(
        initialHref: existing?.href,
        askText: selection.isCollapsed,
      ),
    );
    if (result == null || !context.mounted) return;

    final start = selection.start;
    final href = result.href;
    if (href == null) {
      controller.formatText(
          start, selection.end - start, ParchmentAttribute.link.unset);
    } else {
      var length = selection.end - start;
      if (length == 0) {
        final text = result.text.isEmpty ? href : result.text;
        controller.replaceText(start, 0, text,
            selection: TextSelection.collapsed(offset: start + text.length));
        length = text.length;
      }
      controller.formatText(
          start, length, ParchmentAttribute.link.fromString(href));
    }
    editorFocus.requestFocus();
  }

  @override
  Widget build(BuildContext context) {
    return TextFieldTapRegion(
      child: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final style = controller.getSelectionStyle();
          Widget button(String id, String label, Widget icon,
              ParchmentAttribute? attribute, VoidCallback onPressed) {
            final selected =
                attribute != null && style.containsSame(attribute);
            final colors = Theme.of(context).colorScheme;
            return IconButton(
              key: ValueKey('study_format_$id'),
              tooltip: label,
              icon: icon,
              isSelected: selected,
              style: IconButton.styleFrom(
                minimumSize: const Size(48, 48),
                backgroundColor: selected ? colors.secondaryContainer : null,
              ),
              onPressed: enabled ? onPressed : null,
            );
          }

          return SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 4),
            child: Row(
              children: [
                button(
                    'bold',
                    'Negrito',
                    const Icon(Icons.format_bold),
                    ParchmentAttribute.bold,
                    () => _toggleInline(ParchmentAttribute.bold)),
                button(
                    'italic',
                    'Itálico',
                    const Icon(Icons.format_italic),
                    ParchmentAttribute.italic,
                    () => _toggleInline(ParchmentAttribute.italic)),
                button(
                    'h1',
                    'Título',
                    const Icon(Icons.title, size: 26),
                    ParchmentAttribute.h1,
                    () => _toggleLine(ParchmentAttribute.h1)),
                button(
                    'h2',
                    'Subtítulo',
                    const Icon(Icons.title, size: 18),
                    ParchmentAttribute.h2,
                    () => _toggleLine(ParchmentAttribute.h2)),
                button(
                    'ul',
                    'Lista com marcadores',
                    const Icon(Icons.format_list_bulleted),
                    ParchmentAttribute.ul,
                    () => _toggleLine(ParchmentAttribute.ul)),
                button(
                    'ol',
                    'Lista numerada',
                    const Icon(Icons.format_list_numbered),
                    ParchmentAttribute.ol,
                    () => _toggleLine(ParchmentAttribute.ol)),
                button(
                    'quote',
                    'Citação',
                    const Icon(Icons.format_quote),
                    ParchmentAttribute.bq,
                    () => _toggleLine(ParchmentAttribute.bq)),
                button('link', 'Link', const Icon(Icons.link), null,
                    () => _editLink(context)),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// Returns the normalized address (null to remove the link) and, when nothing
/// was selected, the text to insert.
class _LinkDialog extends StatefulWidget {
  final String? initialHref;
  final bool askText;

  const _LinkDialog({this.initialHref, required this.askText});

  @override
  State<_LinkDialog> createState() => _LinkDialogState();
}

class _LinkDialogState extends State<_LinkDialog> {
  late final _href = TextEditingController(text: widget.initialHref ?? '');
  final _text = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _href.dispose();
    _text.dispose();
    super.dispose();
  }

  void _apply() {
    final href = normalizeStudyLink(_href.text);
    if (href == null) {
      setState(() => _error = 'Use um endereço http ou https.');
      return;
    }
    Navigator.of(context).pop((text: _text.text.trim(), href: href));
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Link'),
      scrollable: true,
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (widget.askText)
            TextField(
              key: const ValueKey('study_link_text_field'),
              controller: _text,
              decoration:
                  const InputDecoration(labelText: 'Texto (opcional)'),
              textCapitalization: TextCapitalization.sentences,
            ),
          TextField(
            key: const ValueKey('study_link_url_field'),
            controller: _href,
            autofocus: true,
            keyboardType: TextInputType.url,
            autocorrect: false,
            decoration: InputDecoration(
              labelText: 'Endereço',
              hintText: 'https://',
              errorText: _error,
            ),
            onSubmitted: (_) => _apply(),
          ),
        ],
      ),
      actions: [
        if (widget.initialHref != null)
          TextButton(
            key: const ValueKey('study_link_remove'),
            onPressed: () =>
                Navigator.of(context).pop((text: '', href: null)),
            child: const Text('Remover link'),
          ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancelar'),
        ),
        FilledButton(
          key: const ValueKey('study_link_apply'),
          onPressed: _apply,
          child: const Text('Aplicar'),
        ),
      ],
    );
  }
}
