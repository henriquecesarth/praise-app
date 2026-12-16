import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../domain/smart_chord_import.dart';
import '../../domain/smart_chord_preview.dart';
import '../controllers/smart_chord_providers.dart';

/// Paste a chord sheet written "chords above the lyric", convert it with the API normalizer (no
/// write), look at the result and only then apply it. Returns the converted bracket text, or null
/// when the user cancels.
Future<String?> showSmartChordPasteDialog(
  BuildContext context, {
  required bool replacesContent,
}) {
  return showDialog<String>(
    context: context,
    builder: (_) => SmartChordPasteDialog(replacesContent: replacesContent),
  );
}

class SmartChordPasteDialog extends ConsumerStatefulWidget {
  final bool replacesContent;

  const SmartChordPasteDialog({super.key, required this.replacesContent});

  @override
  ConsumerState<SmartChordPasteDialog> createState() => _SmartChordPasteDialogState();
}

class _SmartChordPasteDialogState extends ConsumerState<SmartChordPasteDialog> {
  final _controller = TextEditingController();
  SmartChordImportDraft? _draft;
  bool _loading = false;
  String? _error;
  int _request = 0;

  @override
  void dispose() {
    _request++;
    _controller.dispose();
    super.dispose();
  }

  Future<void> _convert() async {
    final id = ++_request;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final draft = await ref.read(smartChordRepositoryProvider).importTextDraft(_controller.text);
      if (!mounted || id != _request) return;
      if (draft.content.trim().isEmpty) {
        setState(() {
          _loading = false;
          _error = 'Não encontrei uma cifra nesse texto.';
        });
        return;
      }
      setState(() {
        _loading = false;
        _draft = draft;
      });
    } catch (_) {
      if (!mounted || id != _request) return;
      setState(() {
        _loading = false;
        _error = 'Não foi possível converter a cifra.';
      });
    }
  }

  void _back() {
    _request++;
    setState(() {
      _draft = null;
      _error = null;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final draft = _draft;
    return AlertDialog(
      title: const Text('Colar cifra'),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                draft == null
                    ? 'Cole a cifra com os acordes em cima e a letra embaixo. Cada acorde vai para a sílaba que ele marca, e você confere o resultado antes de aplicar.'
                    : (widget.replacesContent
                        ? 'Confira a prévia. Ao aplicar, ela substitui o conteúdo atual do editor.'
                        : 'Confira a prévia antes de aplicar.'),
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              if (draft == null)
                TextField(
                  key: const ValueKey('paste_input'),
                  controller: _controller,
                  enabled: !_loading,
                  minLines: 8,
                  maxLines: 14,
                  autofocus: true,
                  style: const TextStyle(fontFamily: 'monospace', fontSize: 13),
                  decoration: const InputDecoration(
                    labelText: 'Cifra para converter',
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (_) => setState(() {}),
                )
              else ...[
                Semantics(
                  label: 'Prévia da cifra convertida',
                  child: Container(
                    key: const ValueKey('paste_preview'),
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: theme.colorScheme.surfaceContainerHighest,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Text(
                        chordOverLyric(draft.content),
                        softWrap: false,
                        style: const TextStyle(fontFamily: 'monospace', fontSize: 13, height: 1.4),
                      ),
                    ),
                  ),
                ),
                for (final warning in draft.warnings)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Text('• ${warning.message}', style: theme.textTheme.bodySmall),
                  ),
              ],
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Semantics(
                    liveRegion: true,
                    child: Text(_error!, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error)),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          key: const ValueKey('paste_cancel'),
          style: TextButton.styleFrom(minimumSize: const Size(64, 48)),
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancelar'),
        ),
        if (draft != null) ...[
          TextButton(
            key: const ValueKey('paste_back'),
            style: TextButton.styleFrom(minimumSize: const Size(64, 48)),
            onPressed: _back,
            child: const Text('Voltar'),
          ),
          FilledButton(
            key: const ValueKey('paste_apply'),
            style: FilledButton.styleFrom(minimumSize: const Size(64, 48)),
            onPressed: () => Navigator.of(context).pop(draft.content),
            child: Text(widget.replacesContent ? 'Substituir conteúdo' : 'Aplicar'),
          ),
        ] else
          FilledButton(
            key: const ValueKey('paste_convert'),
            style: FilledButton.styleFrom(minimumSize: const Size(64, 48)),
            onPressed: _loading || _controller.text.trim().isEmpty ? null : _convert,
            child: Text(_loading ? 'Convertendo…' : 'Converter'),
          ),
      ],
    );
  }
}
