import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/simple_markdown.dart';
import '../../domain/study.dart';
import '../controllers/studies_providers.dart';
import '../widgets/simple_markdown_view.dart';
import 'study_form_screen.dart';

Future<StudyFormResult?> _openStudyForm(
        BuildContext context, String ministryId, Study? study) =>
    Navigator.of(context).push<StudyFormResult>(
      MaterialPageRoute(
        builder: (_) =>
            StudyFormScreen(ministryId: ministryId, study: study),
      ),
    );

/// Full reading of one study: reference, text (Markdown subset) and the
/// optional link, opened in the external browser. The admin can edit it.
class StudyReaderScreen extends ConsumerStatefulWidget {
  final String ministryId;
  final Study study;
  final LinkOpener onOpenLink;

  const StudyReaderScreen({
    super.key,
    required this.ministryId,
    required this.study,
    this.onOpenLink = openExternalLink,
  });

  @override
  ConsumerState<StudyReaderScreen> createState() => _StudyReaderScreenState();
}

class _StudyReaderScreenState extends ConsumerState<StudyReaderScreen> {
  late Study _study = widget.study;

  Future<void> _edit() async {
    final result = await _openStudyForm(context, widget.ministryId, _study);
    if (result == null || !mounted) return;
    final saved = result.study;
    if (saved == null) {
      Navigator.of(context).pop();
    } else {
      setState(() => _study = saved);
    }
  }

  @override
  Widget build(BuildContext context) {
    final canManage =
        ref.watch(canManageStudiesProvider(widget.ministryId));
    return Scaffold(
      appBar: serenoAppBar(
        context,
        title: 'Estudo',
        actions: [
          if (canManage)
            IconButton(
              key: const ValueKey('study_reader_edit'),
              tooltip: 'Editar estudo',
              icon: const Icon(Icons.edit_outlined),
              onPressed: _edit,
            ),
        ],
      ),
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: SingleChildScrollView(
              key: const ValueKey('study_reader_scroll'),
              padding: const EdgeInsets.fromLTRB(
                  AppShape.mobileGutter, 8, AppShape.mobileGutter, 32),
              child:
                  StudyContent(study: _study, onOpenLink: widget.onOpenLink),
            ),
          ),
        ),
      ),
    );
  }
}

/// Header + body of a study, shared by the reader and the featured block.
class StudyContent extends StatelessWidget {
  final Study study;
  final LinkOpener onOpenLink;

  const StudyContent({
    super.key,
    required this.study,
    this.onOpenLink = openExternalLink,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final link = study.linkUrl.isEmpty ? null : safeHref(study.linkUrl);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (study.weekLabel.isNotEmpty)
          Text(
            study.weekLabel,
            style: TextStyle(color: tones.muted, fontSize: 13),
          ),
        const SizedBox(height: 4),
        Semantics(
          header: true,
          child: Text(
            study.title,
            style: const TextStyle(
              fontFamily: AppFonts.display,
              fontWeight: FontWeight.w600,
              fontSize: 26,
              height: 1.2,
            ),
          ),
        ),
        if (study.bibleRef.isNotEmpty) ...[
          const SizedBox(height: 6),
          Text(
            study.bibleRef,
            key: const ValueKey('study_bible_ref'),
            style: TextStyle(
              color: tones.accentText,
              fontWeight: FontWeight.w600,
              fontSize: 15,
            ),
          ),
        ],
        const SizedBox(height: 16),
        SimpleMarkdownView(text: study.body, onOpenLink: onOpenLink),
        if (link != null) ...[
          const SizedBox(height: 16),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton.icon(
              key: const ValueKey('study_link_button'),
              icon: const Icon(Icons.open_in_new, size: 18),
              label: const Text('Abrir link do estudo'),
              onPressed: () => onOpenLink(Uri.parse(link)),
            ),
          ),
        ],
      ],
    );
  }
}

/// "Estudos": the study of the week in full, then the paginated history.
class StudiesScreen extends ConsumerStatefulWidget {
  final String ministryId;
  final LinkOpener onOpenLink;

  const StudiesScreen({
    super.key,
    required this.ministryId,
    this.onOpenLink = openExternalLink,
  });

  @override
  ConsumerState<StudiesScreen> createState() => _StudiesScreenState();
}

class _StudiesScreenState extends ConsumerState<StudiesScreen> {
  @override
  void initState() {
    super.initState();
    Future.microtask(() {
      if (mounted) {
        ref
            .read(studiesNotifierProvider.notifier)
            .load(widget.ministryId, force: true);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(studiesNotifierProvider);
    final tones = SerenoTones.of(context);
    final current = state.ministryId == widget.ministryId;
    final items = current ? state.items : const <Study>[];
    final featured = current ? state.ofTheWeek : null;
    final canManage =
        ref.watch(canManageStudiesProvider(widget.ministryId));
    final history = items.where((s) => s.id != featured?.id).toList();
    final loading = !current || (state.isLoading && !state.loaded);

    Widget body;
    if (loading && items.isEmpty) {
      body = const Center(child: CircularProgressIndicator());
    } else if (current && state.error != null && items.isEmpty) {
      body = Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(state.error!,
                  key: const ValueKey('studies_error'),
                  textAlign: TextAlign.center),
              const SizedBox(height: 12),
              FilledButton(
                key: const ValueKey('studies_retry'),
                onPressed: () =>
                    ref.read(studiesNotifierProvider.notifier).refresh(),
                child: const Text('Tentar de novo'),
              ),
            ],
          ),
        ),
      );
    } else if (items.isEmpty) {
      body = Center(
        child: Text(
          'Nenhum estudo publicado ainda.',
          key: const ValueKey('studies_empty'),
          style: TextStyle(color: tones.muted),
        ),
      );
    } else {
      body = RefreshIndicator(
        onRefresh: () => ref.read(studiesNotifierProvider.notifier).refresh(),
        child: ListView(
          key: const ValueKey('studies_list'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: EdgeInsets.fromLTRB(AppShape.mobileGutter, 8,
              AppShape.mobileGutter, canManage ? 96 : 32),
          children: [
            if (current && state.error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Text(
                  'Não foi possível atualizar: ${state.error}',
                  key: const ValueKey('studies_refresh_error'),
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            if (featured != null) ...[
              const SerenoLabel('Estudo da semana'),
              const SizedBox(height: 8),
              StudyContent(study: featured, onOpenLink: widget.onOpenLink),
              if (canManage) ...[
                const SizedBox(height: 12),
                Align(
                  alignment: Alignment.centerLeft,
                  child: OutlinedButton.icon(
                    key: const ValueKey('study_featured_edit'),
                    icon: const Icon(Icons.edit_outlined, size: 18),
                    label: const Text('Editar estudo'),
                    onPressed: () => _openStudyForm(
                        context, widget.ministryId, featured),
                  ),
                ),
              ],
              const SizedBox(height: 28),
            ],
            if (history.isNotEmpty) ...[
              const SerenoSectionTitle('Estudos anteriores'),
              const SizedBox(height: 10),
              SerenoList(children: [
                for (final study in history)
                  ListTile(
                    key: ValueKey('study_tile_${study.id}'),
                    title: Text(study.title),
                    subtitle: Text([
                      if (study.weekLabel.isNotEmpty) study.weekLabel,
                      if (study.bibleRef.isNotEmpty) study.bibleRef,
                    ].join(' · ')),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => StudyReaderScreen(
                          ministryId: widget.ministryId,
                          study: study,
                          onOpenLink: widget.onOpenLink,
                        ),
                      ),
                    ),
                  ),
              ]),
            ],
            if (current && state.loadMoreError != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  state.loadMoreError!,
                  key: const ValueKey('studies_more_error'),
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            if (current && state.hasMore)
              Padding(
                padding: const EdgeInsets.only(top: 12),
                child: OutlinedButton(
                  key: const ValueKey('studies_load_more'),
                  onPressed: state.isLoadingMore
                      ? null
                      : () =>
                          ref.read(studiesNotifierProvider.notifier).loadMore(),
                  child: Text(
                      state.isLoadingMore ? 'Carregando…' : 'Carregar mais'),
                ),
              ),
          ],
        ),
      );
    }

    return Scaffold(
      appBar: serenoAppBar(context, title: 'Estudos'),
      floatingActionButton: canManage
          ? FloatingActionButton.extended(
              key: const ValueKey('studies_publish'),
              icon: const Icon(Icons.add),
              label: const Text('Publicar estudo'),
              onPressed: () =>
                  _openStudyForm(context, widget.ministryId, null),
            )
          : null,
      body: SafeArea(
        child: Align(
          alignment: Alignment.topCenter,
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 720),
            child: body,
          ),
        ),
      ),
    );
  }
}
