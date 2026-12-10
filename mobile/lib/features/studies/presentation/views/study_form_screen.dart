import 'package:fleather/fleather.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../app/theme/app_theme.dart';
import '../../../../core/errors/app_failure.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/study.dart';
import '../../domain/study_markdown.dart';
import '../controllers/studies_providers.dart';
import '../widgets/study_editor_toolbar.dart';

/// What the form did; [study] is null when the study was deleted.
class StudyFormResult {
  final Study? study;
  const StudyFormResult(this.study);
}

/// Publish, edit or delete a study. Only reachable by the ministry admin; the
/// API applies the same rule.
class StudyFormScreen extends ConsumerStatefulWidget {
  final String ministryId;
  final Study? study;

  const StudyFormScreen({super.key, required this.ministryId, this.study});

  @override
  ConsumerState<StudyFormScreen> createState() => _StudyFormScreenState();
}

class _StudyFormScreenState extends ConsumerState<StudyFormScreen> {
  final _formKey = GlobalKey<FormState>();
  late final _title = TextEditingController(text: widget.study?.title ?? '');
  late final _bibleRef =
      TextEditingController(text: widget.study?.bibleRef ?? '');
  late final _link = TextEditingController(text: widget.study?.linkUrl ?? '');
  late final FleatherController _body;
  final _bodyFocus = FocusNode();

  /// The opened body, rewritten by our converter: the reference for "changed"
  /// and for the counter, so merely opening a study changes nothing.
  late final String _openedBody;
  late String _markdown;

  bool _saving = false;
  bool _leaving = false;

  bool get _editing => widget.study != null;
  bool get _bodyChanged => _markdown != _openedBody;
  int get _bodyLength =>
      _editing && !_bodyChanged ? widget.study!.body.length : _markdown.length;
  bool get _dirty =>
      _title.text != (widget.study?.title ?? '') ||
      _bibleRef.text != (widget.study?.bibleRef ?? '') ||
      _link.text != (widget.study?.linkUrl ?? '') ||
      _bodyChanged;

  @override
  void initState() {
    super.initState();
    _body = FleatherController(
      document: studyDocumentFromMarkdown(widget.study?.body ?? ''),
      // No typing shortcuts: formatting comes only from the toolbar.
      autoFormats: AutoFormats(autoFormats: []),
    );
    _openedBody = _markdown = studyMarkdownFromDocument(_body.document);
    _body.addListener(_onBodyChanged);
    for (final field in [_title, _bibleRef, _link]) {
      field.addListener(_onFieldChanged);
    }
  }

  void _onBodyChanged() {
    final markdown = studyMarkdownFromDocument(_body.document);
    if (markdown != _markdown && mounted) {
      setState(() => _markdown = markdown);
    }
  }

  void _onFieldChanged() {
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _body.removeListener(_onBodyChanged);
    _body.dispose();
    _bodyFocus.dispose();
    _title.dispose();
    _bibleRef.dispose();
    _link.dispose();
    super.dispose();
  }

  /// Closes this screen and any dialog it opened.
  void _close([StudyFormResult? result]) {
    final route = ModalRoute.of(context);
    if (_leaving || route == null || !route.isActive) return;
    _leaving = true;
    final navigator = Navigator.of(context);
    navigator.popUntil((r) => r == route);
    navigator.pop(result);
  }

  Future<bool> _confirm({
    required String title,
    required String message,
    required String cancel,
    required String action,
  }) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(message),
        actions: [
          TextButton(
            key: const ValueKey('study_confirm_cancel'),
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(cancel),
          ),
          FilledButton(
            key: const ValueKey('study_confirm_action'),
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(ctx).colorScheme.error,
              foregroundColor: Theme.of(ctx).colorScheme.onError,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(action),
          ),
        ],
      ),
    );
    return confirmed ?? false;
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Theme.of(context).colorScheme.error,
      ),
    );
  }

  Future<void> _save() async {
    if (_saving) return;
    if (!_formKey.currentState!.validate()) {
      // The field in question may be scrolled out of sight.
      _showError('Revise o título, a referência e o link.');
      return;
    }
    if (_markdown.trim().isEmpty) {
      _showError('Escreva o texto do estudo.');
      return;
    }
    if (_bodyLength > studyBodyMax) {
      _showError('O texto passou de $studyBodyMax caracteres.');
      return;
    }

    final link = _link.text.trim();
    final draft = StudyDraft(
      title: _title.text.trim(),
      bibleRef: _bibleRef.text.trim(),
      linkUrl: link.isEmpty ? '' : normalizeStudyLink(link)!,
      // An untouched body is not sent: the stored text stays byte for byte.
      body: _editing && !_bodyChanged ? null : _markdown,
    );

    await _run(
      () {
        final repository = ref.read(studyRepositoryProvider);
        return _editing
            ? repository.updateStudy(
                widget.ministryId, widget.study!.id, draft)
            : repository.createStudy(widget.ministryId, draft);
      },
      onDone: (study) {
        final notifier = ref.read(studiesNotifierProvider.notifier);
        notifier.replace(widget.ministryId, study);
        notifier.load(widget.ministryId, force: true);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
            content: Text(_editing ? 'Estudo salvo.' : 'Estudo publicado.')));
        _close(StudyFormResult(study));
      },
      failure: 'Não foi possível salvar o estudo.',
    );
  }

  Future<void> _delete() async {
    if (_saving) return;
    final confirmed = await _confirm(
      title: 'Excluir estudo?',
      message: 'O estudo deixa de aparecer para todo o ministério.',
      cancel: 'Cancelar',
      action: 'Excluir',
    );
    if (!confirmed || !mounted || _leaving) return;

    final id = widget.study!.id;
    await _run(
      () => ref
          .read(studyRepositoryProvider)
          .deleteStudy(widget.ministryId, id),
      onDone: (_) {
        final notifier = ref.read(studiesNotifierProvider.notifier);
        notifier.remove(widget.ministryId, id);
        notifier.load(widget.ministryId, force: true);
        ScaffoldMessenger.of(context)
            .showSnackBar(const SnackBar(content: Text('Estudo excluído.')));
        _close(const StudyFormResult(null));
      },
      failure: 'Não foi possível excluir o estudo.',
    );
  }

  Future<void> _run<T>(
    Future<T> Function() request, {
    required void Function(T) onDone,
    required String failure,
  }) async {
    setState(() => _saving = true);
    try {
      final value = await request();
      // The session or ministry may have changed while waiting.
      if (!mounted || _leaving) return;
      onDone(value);
    } catch (e) {
      if (!mounted || _leaving) return;
      setState(() => _saving = false);
      _showError(e is AppFailure ? e.message : failure);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Ministry switch, logout or loss of the admin role closes the form, with
    // no "discard" question.
    ref.listen<bool>(canManageStudiesProvider(widget.ministryId),
        (previous, allowed) {
      if (!allowed) _close();
    });
    final allowed = ref.watch(canManageStudiesProvider(widget.ministryId));
    final tones = SerenoTones.of(context);
    final colors = Theme.of(context).colorScheme;
    final over = _bodyLength > studyBodyMax;

    return PopScope<StudyFormResult>(
      canPop: _leaving || (!_dirty && !_saving),
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _saving) return;
        final leave = await _confirm(
          title: 'Descartar alterações?',
          message:
              'Existem alterações não salvas. Se sair agora, elas serão perdidas.',
          cancel: 'Continuar editando',
          action: 'Descartar',
        );
        if (leave && mounted) _close();
      },
      child: Scaffold(
        appBar: serenoAppBar(
          context,
          title: _editing ? 'Editar estudo' : 'Novo estudo',
          actions: [
            if (_editing && allowed)
              IconButton(
                key: const ValueKey('study_form_delete'),
                tooltip: 'Excluir estudo',
                icon: const Icon(Icons.delete_outline),
                onPressed: _saving ? null : _delete,
              ),
            if (allowed)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: FilledButton(
                  key: const ValueKey('study_form_save'),
                  onPressed: _saving || over ? null : _save,
                  child: _saving
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Text(_editing ? 'Salvar' : 'Publicar'),
                ),
              ),
          ],
        ),
        body: !allowed
            ? const Center(
                key: ValueKey('study_form_forbidden'),
                child: Text('Só administradores publicam estudos.'),
              )
            : SafeArea(
                child: Align(
                  alignment: Alignment.topCenter,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 720),
                    child: Column(
                      children: [
                        Expanded(
                          child: SingleChildScrollView(
                            padding: const EdgeInsets.fromLTRB(
                                AppShape.mobileGutter,
                                12,
                                AppShape.mobileGutter,
                                16),
                            child: Form(
                              key: _formKey,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: _fields(tones, colors, over),
                              ),
                            ),
                          ),
                        ),
                        const Divider(height: 1),
                        StudyEditorToolbar(
                          controller: _body,
                          editorFocus: _bodyFocus,
                          enabled: !_saving,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
      ),
    );
  }

  List<Widget> _fields(SerenoTones tones, ColorScheme colors, bool over) => [
        TextFormField(
          key: const ValueKey('study_form_title'),
          controller: _title,
          enabled: !_saving,
          maxLength: 120,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
              labelText: 'Título *', border: OutlineInputBorder()),
          // `length` counts as the API does; the field counter counts emoji
          // as one.
          validator: (value) {
            final title = value?.trim() ?? '';
            if (title.isEmpty) return 'Informe o título.';
            return title.length > 120 ? 'Título longo demais.' : null;
          },
        ),
        const SizedBox(height: 8),
        TextFormField(
          key: const ValueKey('study_form_bible_ref'),
          controller: _bibleRef,
          enabled: !_saving,
          maxLength: 80,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
              labelText: 'Referência bíblica (opcional)',
              border: OutlineInputBorder()),
          validator: (value) => (value?.trim().length ?? 0) > 80
              ? 'Referência longa demais.'
              : null,
        ),
        const SizedBox(height: 8),
        TextFormField(
          key: const ValueKey('study_form_link'),
          controller: _link,
          enabled: !_saving,
          maxLength: 500,
          keyboardType: TextInputType.url,
          autocorrect: false,
          decoration: const InputDecoration(
              labelText: 'Link (opcional)',
              hintText: 'https://',
              border: OutlineInputBorder()),
          validator: (value) {
            final link = value?.trim() ?? '';
            if (link.isEmpty) return null;
            final normalized = normalizeStudyLink(link);
            if (normalized == null) return 'Use um endereço http ou https.';
            return normalized.length > 500 ? 'Link longo demais.' : null;
          },
        ),
        const SizedBox(height: 8),
        Text('Texto do estudo *', style: TextStyle(color: tones.muted)),
        const SizedBox(height: 6),
        DecoratedBox(
          decoration: BoxDecoration(
            border: Border.all(color: over ? colors.error : colors.outline),
            borderRadius: BorderRadius.circular(8),
          ),
          child: Semantics(
            label: 'Texto do estudo',
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 220),
              child: FleatherEditor(
                key: const ValueKey('study_form_body'),
                controller: _body,
                focusNode: _bodyFocus,
                scrollable: false,
                readOnly: _saving,
                padding: const EdgeInsets.all(12),
              ),
            ),
          ),
        ),
        const SizedBox(height: 4),
        Text(
          '$_bodyLength / $studyBodyMax',
          key: const ValueKey('study_form_counter'),
          textAlign: TextAlign.end,
          style: TextStyle(
              fontSize: 12, color: over ? colors.error : tones.muted),
        ),
      ];
}
