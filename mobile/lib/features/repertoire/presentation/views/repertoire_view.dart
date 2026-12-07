import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../../app/providers.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../ministry_context/presentation/widgets/ministry_switcher_sheet.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/artist.dart';
import '../../domain/repertoire_folder.dart';
import '../../domain/song_detail.dart';
import '../../domain/song_summary.dart';
import '../controllers/repertoire_list_controller.dart';
import '../widgets/song_card.dart';
import 'song_detail_view.dart';
import 'song_form_screen.dart';

enum _RepertoireTab { songs, folders, artists }

Future<({String name, String? description})?> _showFolderFormDialog(
  BuildContext context, {
  RepertoireFolder? initial,
}) {
  return showDialog<({String name, String? description})>(
    context: context,
    builder: (_) => _FolderFormDialog(initial: initial),
  );
}

class _FolderFormDialog extends StatefulWidget {
  final RepertoireFolder? initial;

  const _FolderFormDialog({this.initial});

  @override
  State<_FolderFormDialog> createState() => _FolderFormDialogState();
}

class _FolderFormDialogState extends State<_FolderFormDialog> {
  late final TextEditingController _nameController;
  late final TextEditingController _descController;

  @override
  void initState() {
    super.initState();
    _nameController = TextEditingController(text: widget.initial?.name ?? '');
    _descController = TextEditingController(
      text: widget.initial?.description ?? '',
    );
  }

  @override
  void dispose() {
    _nameController.dispose();
    _descController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isEdit = widget.initial != null;
    return AlertDialog(
      title: Text(isEdit ? 'Editar pasta' : 'Nova pasta'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              key: const ValueKey('repertoire_folder_name_input'),
              controller: _nameController,
              autofocus: true,
              decoration: const InputDecoration(
                labelText: 'Nome da pasta *',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              key: const ValueKey('repertoire_folder_desc_input'),
              controller: _descController,
              maxLines: 2,
              decoration: const InputDecoration(
                labelText: 'Descrição (opcional)',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancelar'),
        ),
        FilledButton(
          key: const ValueKey('repertoire_folder_save_button'),
          onPressed: () {
            final trimmed = _nameController.text.trim();
            if (trimmed.isEmpty) return;
            Navigator.of(context).pop((
              name: trimmed,
              description: _descController.text.trim().isEmpty
                  ? null
                  : _descController.text.trim(),
            ));
          },
          child: Text(isEdit ? 'Salvar' : 'Criar'),
        ),
      ],
    );
  }
}

/// Repertoire browsing screen with administrative creation for managers.
class RepertoireView extends ConsumerStatefulWidget {
  final String? ministryId;

  /// Shell actions (notifications) shown beside the screen title.
  final List<Widget> headerActions;

  const RepertoireView({
    super.key,
    required this.ministryId,
    this.headerActions = const [],
  });

  @override
  ConsumerState<RepertoireView> createState() => _RepertoireViewState();
}

class _RepertoireViewState extends ConsumerState<RepertoireView> {
  final TextEditingController _searchController = TextEditingController();
  final TextEditingController _artistSearchController = TextEditingController();
  final ScrollController _scrollController = ScrollController();
  _RepertoireTab _activeTab = _RepertoireTab.songs;

  @override
  void initState() {
    super.initState();
    _scrollController.addListener(_onScroll);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load();
    });
  }

  @override
  void didUpdateWidget(RepertoireView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.ministryId != widget.ministryId) {
      _searchController.clear();
      _artistSearchController.clear();
      _activeTab = _RepertoireTab.songs;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(repertoireFoldersNotifierProvider.notifier).reset();
        ref.read(repertoireArtistsNotifierProvider.notifier).reset();
        _load();
      });
    }
  }

  void _load() {
    final ministryId = widget.ministryId;
    if (ministryId == null) return;
    ref
        .read(repertoireListNotifierProvider.notifier)
        .loadForMinistry(ministryId);
    if (_activeTab == _RepertoireTab.folders) {
      ref
          .read(repertoireFoldersNotifierProvider.notifier)
          .loadFolders(ministryId);
    } else if (_activeTab == _RepertoireTab.artists) {
      ref
          .read(repertoireArtistsNotifierProvider.notifier)
          .loadArtists(ministryId);
    }
  }

  void _selectTab(_RepertoireTab tab) {
    if (_activeTab == tab) return;
    setState(() => _activeTab = tab);
    final ministryId = widget.ministryId;
    if (ministryId == null) return;
    if (tab == _RepertoireTab.folders) {
      ref
          .read(repertoireFoldersNotifierProvider.notifier)
          .loadFolders(ministryId);
    } else if (tab == _RepertoireTab.artists) {
      ref
          .read(repertoireArtistsNotifierProvider.notifier)
          .loadArtists(ministryId);
    }
  }

  void _onScroll() {
    if (!_scrollController.hasClients) return;
    final maxScroll = _scrollController.position.maxScrollExtent;
    final currentScroll = _scrollController.position.pixels;
    if (currentScroll >= maxScroll - 200) {
      ref.read(repertoireListNotifierProvider.notifier).loadMore();
    }
  }

  @override
  void dispose() {
    _searchController.dispose();
    _artistSearchController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _openCreateSong(BuildContext context) async {
    final ministryId = widget.ministryId;
    if (ministryId == null) return;

    final created = await Navigator.of(context).push<SongDetail>(
      MaterialPageRoute(builder: (_) => SongFormScreen(ministryId: ministryId)),
    );

    if (created != null && mounted) {
      await ref
          .read(repertoireListNotifierProvider.notifier)
          .refresh(ministryId: ministryId);
    }
  }

  Future<void> _promptCreateFolder(
    BuildContext context,
    String ministryId,
  ) async {
    final messenger = ScaffoldMessenger.of(context);
    final created = await _showFolderFormDialog(context);

    if (created == null || !mounted) return;
    final err = await ref
        .read(repertoireFoldersNotifierProvider.notifier)
        .createFolder(
          ministryId,
          name: created.name,
          description: created.description,
        );
    if (!mounted) return;
    messenger.showSnackBar(
      SnackBar(
        content: Text(err ?? 'Pasta "${created.name}" criada com sucesso.'),
      ),
    );
  }

  Future<void> _promptCreateArtist(
    BuildContext context,
    String ministryId,
  ) async {
    final messenger = ScaffoldMessenger.of(context);
    final nameController = TextEditingController();
    final artistName = await showDialog<String>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text('Novo artista'),
        content: TextField(
          key: const ValueKey('repertoire_artist_name_input'),
          controller: nameController,
          autofocus: true,
          decoration: const InputDecoration(
            labelText: 'Nome do artista *',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            key: const ValueKey('repertoire_artist_save_button'),
            onPressed: () {
              final trimmed = nameController.text.trim();
              if (trimmed.isEmpty) return;
              Navigator.of(dialogCtx).pop(trimmed);
            },
            child: const Text('Salvar'),
          ),
        ],
      ),
    );
    nameController.dispose();

    if (artistName == null || !mounted) return;
    final err = await ref
        .read(repertoireArtistsNotifierProvider.notifier)
        .createArtist(ministryId, artistName);
    if (!mounted) return;
    messenger.showSnackBar(
      SnackBar(content: Text(err ?? 'Artista "$artistName" cadastrado.')),
    );
  }

  void _filterByArtist(Artist artist) {
    _searchController.text = artist.name;
    setState(() => _activeTab = _RepertoireTab.songs);
    ref
        .read(repertoireListNotifierProvider.notifier)
        .onSearchChanged(artist.name);
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(repertoireListNotifierProvider);
    final isWide = MediaQuery.sizeOf(context).width >= 600;
    final isMatchingMinistry = state.ministryId == widget.ministryId;
    final ministryState = ref.watch(ministryContextNotifierProvider);
    final isAdmin = ministryState.selectedMinistry?.isAdmin ?? false;
    final ministryId = widget.ministryId;

    if (ministryId == null) {
      return const _CenteredInfo(
        icon: Icons.church_outlined,
        message: 'Selecione um ministério para ver o repertório.',
      );
    }

    Widget? addButton;
    if (isAdmin) {
      if (_activeTab == _RepertoireTab.songs) {
        addButton = _HeaderAddButton(
          key: const ValueKey('repertoire_add_song_fab'),
          tooltip: 'Nova música',
          onPressed: () => _openCreateSong(context),
        );
      } else if (_activeTab == _RepertoireTab.folders) {
        final foldersState = ref.watch(repertoireFoldersNotifierProvider);
        if (foldersState.selectedFolder == null) {
          addButton = _HeaderAddButton(
            key: const ValueKey('repertoire_add_folder_fab'),
            tooltip: 'Nova pasta',
            onPressed: () => _promptCreateFolder(context, ministryId),
          );
        }
      } else {
        addButton = _HeaderAddButton(
          key: const ValueKey('repertoire_add_artist_fab'),
          tooltip: 'Novo artista',
          onPressed: () => _promptCreateArtist(context, ministryId),
        );
      }
    }

    final selected = ministryState.selectedMinistry;

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 800),
            child: Column(
              children: [
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    isWide ? 24 : 16,
                    12,
                    isWide ? 24 : 16,
                    0,
                  ),
                  child: SerenoScreenHeader(
                    eyebrow: selected?.id == ministryId ? selected?.name : null,
                    onEyebrowTap: ministryState.availableMinistries.length > 1
                        ? () => MinistrySwitcherSheet.show(context)
                        : null,
                    title: 'Repertório',
                    actions: [
                      ...widget.headerActions,
                      if (addButton != null) addButton,
                    ],
                  ),
                ),
                Padding(
                  padding: EdgeInsets.fromLTRB(
                    isWide ? 24 : 16,
                    12,
                    isWide ? 24 : 16,
                    0,
                  ),
                  child: SizedBox(
                    width: double.infinity,
                    child: SegmentedButton<_RepertoireTab>(
                      key: const ValueKey('repertoire_section_tabs'),
                      showSelectedIcon: false,
                      segments: const [
                        ButtonSegment(
                          value: _RepertoireTab.songs,
                          label: Text('Músicas'),
                        ),
                        ButtonSegment(
                          value: _RepertoireTab.folders,
                          label: Text('Pastas'),
                        ),
                        ButtonSegment(
                          value: _RepertoireTab.artists,
                          label: Text('Artistas'),
                        ),
                      ],
                      selected: {_activeTab},
                      onSelectionChanged: (selection) {
                        if (selection.isNotEmpty) {
                          _selectTab(selection.first);
                        }
                      },
                    ),
                  ),
                ),

                // Dev/staging only: never shown unless the flag is enabled.
                if (ref.watch(ministryAudioLibraryEnabledProvider))
                  Align(
                    alignment: Alignment.centerRight,
                    child: Padding(
                      padding: const EdgeInsets.only(right: 12),
                      child: TextButton.icon(
                        key: const ValueKey('open_ministry_audio_library'),
                        onPressed: () => context.push('/ministry-audio'),
                        icon: const Icon(
                          Icons.library_music_outlined,
                          size: 18,
                        ),
                        label: const Text('Biblioteca de Áudio'),
                      ),
                    ),
                  ),

                if (_activeTab == _RepertoireTab.songs) ...[
                  // Search bar and Classification chips
                  _SearchAndFilterHeader(
                    horizontalPadding: isWide ? 24 : 16,
                    searchController: _searchController,
                    state: state,
                    onSearchChanged: (val) {
                      ref
                          .read(repertoireListNotifierProvider.notifier)
                          .onSearchChanged(val);
                    },
                    onClearSearch: () {
                      _searchController.clear();
                      ref
                          .read(repertoireListNotifierProvider.notifier)
                          .clearSearch();
                    },
                    onSelectClassification: (id) {
                      ref
                          .read(repertoireListNotifierProvider.notifier)
                          .setClassificationFilter(id);
                    },
                  ),

                  // Content Body
                  Expanded(
                    child: Builder(
                      builder: (context) {
                        if (!isMatchingMinistry ||
                            (state.isLoading && state.songs.isEmpty)) {
                          return const Center(
                            child: CircularProgressIndicator(),
                          );
                        }

                        if (state.error != null && state.songs.isEmpty) {
                          return _ErrorState(
                            message: state.error!,
                            onRetry: () {
                              ref
                                  .read(repertoireListNotifierProvider.notifier)
                                  .retry();
                            },
                          );
                        }

                        if (state.isEmptyState) {
                          return _EmptyState(
                            isFiltered: state.isFiltered,
                            onClearFilters: () {
                              _searchController.clear();
                              ref
                                  .read(repertoireListNotifierProvider.notifier)
                                  .clearSearch();
                              ref
                                  .read(repertoireListNotifierProvider.notifier)
                                  .setClassificationFilter(null);
                            },
                          );
                        }

                        return RefreshIndicator(
                          onRefresh: () async {
                            await ref
                                .read(repertoireListNotifierProvider.notifier)
                                .refresh();
                          },
                          child: ListView.builder(
                            controller: _scrollController,
                            physics: const AlwaysScrollableScrollPhysics(),
                            padding: EdgeInsets.fromLTRB(
                              isWide ? 24 : 16,
                              4,
                              isWide ? 24 : 16,
                              24,
                            ),
                            itemCount:
                                state.songs.length +
                                (state.isLoadingMore ? 1 : 0),
                            itemBuilder: (context, index) {
                              if (index == state.songs.length) {
                                return const Padding(
                                  padding: EdgeInsets.symmetric(vertical: 16.0),
                                  child: Center(
                                    child: SizedBox(
                                      width: 24,
                                      height: 24,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    ),
                                  ),
                                );
                              }

                              final song = state.songs[index];
                              return SongCard(
                                song: song,
                                isFirst: index == 0,
                                isLast: index == state.songs.length - 1,
                                onTap: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(
                                      builder: (_) => SongDetailView(
                                        ministryId: ministryId,
                                        songId: song.id,
                                        initialTitle: song.title,
                                      ),
                                    ),
                                  );
                                },
                              );
                            },
                          ),
                        );
                      },
                    ),
                  ),
                ] else if (_activeTab == _RepertoireTab.folders) ...[
                  Expanded(
                    child: _FoldersTabContent(
                      ministryId: ministryId,
                      isAdmin: isAdmin,
                      isWide: isWide,
                    ),
                  ),
                ] else ...[
                  Expanded(
                    child: _ArtistsTabContent(
                      ministryId: ministryId,
                      isAdmin: isAdmin,
                      searchController: _artistSearchController,
                      onTapArtist: _filterByArtist,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _FoldersTabContent extends ConsumerWidget {
  final String ministryId;
  final bool isAdmin;
  final bool isWide;

  const _FoldersTabContent({
    required this.ministryId,
    required this.isAdmin,
    required this.isWide,
  });

  Future<void> _confirmDeleteFolder(
    BuildContext context,
    WidgetRef ref,
    RepertoireFolder folder,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text('Excluir pasta'),
        content: Text(
          'Deseja excluir a pasta "${folder.name}"? As músicas do repertório não serão removidas.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(dialogCtx).colorScheme.error,
              foregroundColor: Theme.of(dialogCtx).colorScheme.onError,
            ),
            onPressed: () => Navigator.of(dialogCtx).pop(true),
            child: const Text('Excluir'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final err = await ref
        .read(repertoireFoldersNotifierProvider.notifier)
        .deleteFolder(ministryId, folder.id);
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? 'Pasta "${folder.name}" excluída.')),
    );
  }

  Future<void> _openEditFolderDialog(
    BuildContext context,
    WidgetRef ref,
    RepertoireFolder folder,
  ) async {
    final edited = await _showFolderFormDialog(context, initial: folder);
    if (edited == null || !context.mounted) return;
    final err = await ref
        .read(repertoireFoldersNotifierProvider.notifier)
        .updateFolder(
          ministryId,
          folder.id,
          name: edited.name,
          description: edited.description,
        );
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? 'Pasta "${edited.name}" atualizada.')),
    );
  }

  Future<void> _openAddSongPicker(
    BuildContext context,
    WidgetRef ref,
    RepertoireFolder folder,
  ) async {
    final listState = ref.read(repertoireListNotifierProvider);
    List<SongSummary> sourceSongs = listState.songs;
    if (listState.isFiltered || listState.hasMore || sourceSongs.isEmpty) {
      try {
        final fullPage = await ref
            .read(repertoireRepositoryProvider)
            .listSongs(ministryId, limit: 200);
        sourceSongs = fullPage.songs;
      } catch (_) {
        // Keep already loaded songs when background refresh is unavailable.
      }
    }
    if (!context.mounted) return;
    final availableSongs = sourceSongs
        .where((s) => !folder.songs.any((existing) => existing.id == s.id))
        .toList();

    final pickedSongId = await showDialog<String>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: Text('Adicionar música em "${folder.name}"'),
        content: SizedBox(
          width: 360,
          height: 320,
          child: availableSongs.isEmpty
              ? const Center(
                  child: Text(
                    'Todas as músicas carregadas já estão nesta pasta.',
                    textAlign: TextAlign.center,
                  ),
                )
              : ListView.builder(
                  itemCount: availableSongs.length,
                  itemBuilder: (_, idx) {
                    final song = availableSongs[idx];
                    return ListTile(
                      leading: const Icon(Icons.music_note_outlined),
                      title: Text(song.title),
                      subtitle: Text(song.displayArtist),
                      onTap: () => Navigator.of(dialogCtx).pop(song.id),
                    );
                  },
                ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(),
            child: const Text('Fechar'),
          ),
        ],
      ),
    );

    if (pickedSongId == null || !context.mounted) return;
    final err = await ref
        .read(repertoireFoldersNotifierProvider.notifier)
        .addSongToFolder(ministryId, folder.id, pickedSongId);
    if (err != null && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(err)));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final foldersState = ref.watch(repertoireFoldersNotifierProvider);
    final isMatching = foldersState.ministryId == ministryId;

    if (!isMatching ||
        (foldersState.isLoading && foldersState.folders.isEmpty)) {
      return const Center(child: CircularProgressIndicator());
    }

    if (foldersState.error != null && foldersState.folders.isEmpty) {
      return _ErrorState(
        message: foldersState.error!,
        onRetry: () => ref
            .read(repertoireFoldersNotifierProvider.notifier)
            .loadFolders(ministryId, force: true),
      );
    }

    final selected = foldersState.selectedFolder;
    if (selected != null) {
      return Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            child: Row(
              children: [
                TextButton.icon(
                  key: const ValueKey('repertoire_folder_back_button'),
                  onPressed: () => ref
                      .read(repertoireFoldersNotifierProvider.notifier)
                      .clearSelectedFolder(),
                  icon: const Icon(Icons.arrow_back),
                  label: const Text('Pastas'),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    selected.name,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                if (isAdmin) ...[
                  IconButton(
                    key: ValueKey(
                      'repertoire_folder_detail_edit_${selected.id}',
                    ),
                    tooltip: 'Editar pasta',
                    onPressed: foldersState.isMutating
                        ? null
                        : () => _openEditFolderDialog(context, ref, selected),
                    icon: const Icon(Icons.edit_outlined),
                  ),
                  FilledButton.tonalIcon(
                    key: const ValueKey('repertoire_folder_add_song_button'),
                    onPressed: foldersState.isMutating
                        ? null
                        : () => _openAddSongPicker(context, ref, selected),
                    icon: const Icon(Icons.add, size: 18),
                    label: const Text('Adicionar'),
                  ),
                ],
              ],
            ),
          ),
          if (selected.description != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  selected.description!,
                  style: theme.textTheme.bodySmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            ),
          Expanded(
            child: foldersState.isLoadingDetail
                ? const Center(child: CircularProgressIndicator())
                : foldersState.detailError != null
                ? _ErrorState(
                    message: foldersState.detailError!,
                    onRetry: () => ref
                        .read(repertoireFoldersNotifierProvider.notifier)
                        .openFolder(ministryId, selected.id),
                  )
                : selected.songs.isEmpty
                ? const _CenteredInfo(
                    icon: Icons.folder_open_outlined,
                    message: 'Nenhuma música nesta pasta ainda.',
                  )
                : ListView.builder(
                    padding: EdgeInsets.symmetric(
                      horizontal: isWide ? 24 : 16,
                      vertical: 8,
                    ),
                    itemCount: selected.songs.length,
                    itemBuilder: (_, idx) {
                      final song = selected.songs[idx];
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Row(
                          children: [
                            Expanded(
                              child: SongCard(
                                song: song,
                                onTap: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(
                                      builder: (_) => SongDetailView(
                                        ministryId: ministryId,
                                        songId: song.id,
                                        initialTitle: song.title,
                                      ),
                                    ),
                                  );
                                },
                              ),
                            ),
                            if (isAdmin)
                              IconButton(
                                key: ValueKey(
                                  'remove_song_from_folder_${song.id}',
                                ),
                                tooltip: 'Remover da pasta',
                                icon: const Icon(Icons.remove_circle_outline),
                                onPressed: foldersState.isMutating
                                    ? null
                                    : () async {
                                        final err = await ref
                                            .read(
                                              repertoireFoldersNotifierProvider
                                                  .notifier,
                                            )
                                            .removeSongFromFolder(
                                              ministryId,
                                              selected.id,
                                              song.id,
                                            );
                                        if (err != null && context.mounted) {
                                          ScaffoldMessenger.of(
                                            context,
                                          ).showSnackBar(
                                            SnackBar(content: Text(err)),
                                          );
                                        }
                                      },
                              ),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ],
      );
    }

    if (foldersState.folders.isEmpty) {
      return const _CenteredInfo(
        icon: Icons.folder_outlined,
        message: 'Nenhuma pasta criada no repertório.',
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(repertoireFoldersNotifierProvider.notifier)
          .loadFolders(ministryId, force: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: EdgeInsets.symmetric(
          horizontal: isWide ? 24 : 16,
          vertical: 12,
        ),
        itemCount: foldersState.folders.length,
        itemBuilder: (context, index) {
          final folder = foldersState.folders[index];
          return Card(
            key: ValueKey('repertoire_folder_card_${folder.id}'),
            margin: const EdgeInsets.only(bottom: 10),
            child: ListTile(
              leading: CircleAvatar(
                backgroundColor: theme.colorScheme.primaryContainer,
                child: Icon(
                  Icons.folder_outlined,
                  color: theme.colorScheme.onPrimaryContainer,
                ),
              ),
              title: Text(
                folder.name,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              subtitle: Text(
                folder.description ??
                    '${folder.songCount} ${folder.songCount == 1 ? 'música' : 'músicas'}',
              ),
              trailing: isAdmin
                  ? Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          '${folder.songCount}',
                          style: theme.textTheme.labelMedium,
                        ),
                        IconButton(
                          key: ValueKey(
                            'repertoire_folder_edit_button_${folder.id}',
                          ),
                          tooltip: 'Editar pasta',
                          icon: const Icon(Icons.edit_outlined),
                          onPressed: () =>
                              _openEditFolderDialog(context, ref, folder),
                        ),
                        IconButton(
                          tooltip: 'Excluir pasta',
                          icon: const Icon(Icons.delete_outline),
                          onPressed: () =>
                              _confirmDeleteFolder(context, ref, folder),
                        ),
                      ],
                    )
                  : const Icon(Icons.chevron_right),
              onTap: () => ref
                  .read(repertoireFoldersNotifierProvider.notifier)
                  .openFolder(ministryId, folder.id),
            ),
          );
        },
      ),
    );
  }
}

class _ArtistsTabContent extends ConsumerWidget {
  final String ministryId;
  final bool isAdmin;
  final TextEditingController searchController;
  final ValueChanged<Artist> onTapArtist;

  const _ArtistsTabContent({
    required this.ministryId,
    required this.isAdmin,
    required this.searchController,
    required this.onTapArtist,
  });

  Future<void> _confirmDeleteArtist(
    BuildContext context,
    WidgetRef ref,
    Artist artist,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogCtx) => AlertDialog(
        title: const Text('Excluir artista'),
        content: Text('Deseja excluir o artista "${artist.name}"?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogCtx).pop(false),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            key: ValueKey('confirm_delete_artist_button_${artist.id}'),
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(dialogCtx).colorScheme.error,
              foregroundColor: Theme.of(dialogCtx).colorScheme.onError,
            ),
            onPressed: () => Navigator.of(dialogCtx).pop(true),
            child: const Text('Excluir'),
          ),
        ],
      ),
    );
    if (confirmed != true || !context.mounted) return;
    final err = await ref
        .read(repertoireArtistsNotifierProvider.notifier)
        .deleteArtist(ministryId, artist.id);
    if (!context.mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(err ?? 'Artista "${artist.name}" excluído.')),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final artistsState = ref.watch(repertoireArtistsNotifierProvider);
    final isMatching = artistsState.ministryId == ministryId;

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
          child: TextField(
            key: const ValueKey('repertoire_artists_search_input'),
            controller: searchController,
            onChanged: (q) => ref
                .read(repertoireArtistsNotifierProvider.notifier)
                .setSearchQuery(q),
            decoration: InputDecoration(
              hintText: 'Filtrar artistas...',
              prefixIcon: const Icon(Icons.search, size: 20),
              suffixIcon: searchController.text.isNotEmpty
                  ? IconButton(
                      icon: const Icon(Icons.clear, size: 18),
                      onPressed: () {
                        searchController.clear();
                        ref
                            .read(repertoireArtistsNotifierProvider.notifier)
                            .setSearchQuery('');
                      },
                    )
                  : null,
              isDense: true,
              filled: true,
              fillColor: theme.colorScheme.surfaceContainerHighest.withValues(
                alpha: 0.4,
              ),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide.none,
              ),
            ),
          ),
        ),
        Expanded(
          child: Builder(
            builder: (context) {
              if (!isMatching ||
                  (artistsState.isLoading && artistsState.artists.isEmpty)) {
                return const Center(child: CircularProgressIndicator());
              }
              if (artistsState.error != null && artistsState.artists.isEmpty) {
                return _ErrorState(
                  message: artistsState.error!,
                  onRetry: () => ref
                      .read(repertoireArtistsNotifierProvider.notifier)
                      .loadArtists(ministryId, force: true),
                );
              }
              final filtered = artistsState.filteredArtists;
              if (filtered.isEmpty) {
                return const _CenteredInfo(
                  icon: Icons.person_outline,
                  message: 'Nenhum artista encontrado.',
                );
              }
              return RefreshIndicator(
                onRefresh: () => ref
                    .read(repertoireArtistsNotifierProvider.notifier)
                    .loadArtists(ministryId, force: true),
                child: ListView.builder(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  itemCount: filtered.length,
                  itemBuilder: (context, index) {
                    final artist = filtered[index];
                    return Card(
                      key: ValueKey('repertoire_artist_card_${artist.id}'),
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: theme.colorScheme.secondaryContainer,
                          child: Text(
                            artist.name.isNotEmpty
                                ? artist.name[0].toUpperCase()
                                : '?',
                            style: TextStyle(
                              color: theme.colorScheme.onSecondaryContainer,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                        ),
                        title: Text(artist.name),
                        subtitle: const Text('Toque para filtrar músicas'),
                        trailing: isAdmin
                            ? IconButton(
                                tooltip: 'Excluir artista',
                                icon: const Icon(Icons.delete_outline),
                                onPressed: () =>
                                    _confirmDeleteArtist(context, ref, artist),
                              )
                            : const Icon(Icons.chevron_right),
                        onTap: () => onTapArtist(artist),
                      ),
                    );
                  },
                ),
              );
            },
          ),
        ),
      ],
    );
  }
}

/// Square brand button beside the title, only rendered for managers.
class _HeaderAddButton extends StatelessWidget {
  final String tooltip;
  final VoidCallback onPressed;

  const _HeaderAddButton({
    super.key,
    required this.tooltip,
    required this.onPressed,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Padding(
      padding: const EdgeInsets.only(left: 4),
      child: IconButton.filled(
        tooltip: tooltip,
        onPressed: onPressed,
        icon: const Icon(Icons.add),
        style: IconButton.styleFrom(
          minimumSize: const Size.square(AppShape.minTouchTarget),
          backgroundColor: isDark ? AppColors.darkAccent : AppColors.green,
          foregroundColor: isDark ? AppColors.darkOnAccent : AppColors.cream,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
      ),
    );
  }
}

class _SearchAndFilterHeader extends StatelessWidget {
  final double horizontalPadding;
  final TextEditingController searchController;
  final RepertoireListState state;
  final ValueChanged<String> onSearchChanged;
  final VoidCallback onClearSearch;
  final ValueChanged<String?> onSelectClassification;

  const _SearchAndFilterHeader({
    required this.horizontalPadding,
    required this.searchController,
    required this.state,
    required this.onSearchChanged,
    required this.onClearSearch,
    required this.onSelectClassification,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final hasSearchText = searchController.text.isNotEmpty;

    Widget chip({
      required String label,
      required bool selected,
      required VoidCallback onTap,
      Color? dot,
    }) {
      final selectedText = isDark ? AppColors.darkOnAccent : AppColors.cream;
      return FilterChip(
        selected: selected,
        showCheckmark: false,
        label: Text(label),
        avatar: dot == null
            ? null
            : CircleAvatar(radius: 5, backgroundColor: dot),
        onSelected: (_) => onTap(),
        backgroundColor: tones.surface2,
        selectedColor: isDark ? AppColors.darkAccent : AppColors.green,
        side: BorderSide.none,
        shape: const StadiumBorder(),
        labelStyle: TextStyle(
          fontSize: 13,
          fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
          color: selected
              ? selectedText
              : Theme.of(context).colorScheme.onSurface,
        ),
      );
    }

    final hasResults =
        !state.isLoading && state.error == null && state.songs.isNotEmpty;

    return Padding(
      padding: EdgeInsets.fromLTRB(horizontalPadding, 12, horizontalPadding, 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Search input field
          TextField(
            controller: searchController,
            onChanged: onSearchChanged,
            decoration: InputDecoration(
              hintText: 'Buscar música, artista ou letra',
              prefixIcon: const Icon(Icons.search, size: 20),
              suffixIcon: hasSearchText
                  ? IconButton(
                      tooltip: 'Limpar busca',
                      icon: const Icon(Icons.clear, size: 18),
                      onPressed: onClearSearch,
                    )
                  : null,
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 16,
                vertical: 14,
              ),
              filled: true,
              fillColor: tones.card,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: BorderSide.none,
              ),
              enabledBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(14),
                borderSide: BorderSide.none,
              ),
            ),
          ),

          // Classification filter chips (if available)
          if (state.availableClassifications.isNotEmpty) ...[
            const SizedBox(height: 8),
            SizedBox(
              height: 48,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: state.availableClassifications.length + 1,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, index) {
                  if (index == 0) {
                    return chip(
                      label: 'Todas',
                      selected: state.selectedClassificationId == null,
                      onTap: () => onSelectClassification(null),
                    );
                  }

                  final item = state.availableClassifications[index - 1];
                  return chip(
                    label: item.name,
                    selected: state.selectedClassificationId == item.id,
                    dot: item.displayColor,
                    onTap: () => onSelectClassification(item.id),
                  );
                },
              ),
            ),
          ],
          if (hasResults) ...[
            const SizedBox(height: 4),
            Text(
              state.total == 1 ? '1 música' : '${state.total} músicas',
              style: TextStyle(fontSize: 12, color: tones.muted),
            ),
          ],
        ],
      ),
    );
  }
}

class _EmptyState extends StatelessWidget {
  final bool isFiltered;
  final VoidCallback onClearFilters;

  const _EmptyState({required this.isFiltered, required this.onClearFilters});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            CircleAvatar(
              radius: 36,
              backgroundColor: theme.colorScheme.primary.withValues(alpha: 0.1),
              child: Icon(
                isFiltered
                    ? Icons.search_off_rounded
                    : Icons.queue_music_outlined,
                size: 36,
                color: theme.colorScheme.primary,
              ),
            ),
            const SizedBox(height: 18),
            Text(
              isFiltered ? 'Nenhuma música encontrada' : 'Repertório Vazio',
              style: theme.textTheme.titleLarge?.copyWith(
                fontWeight: FontWeight.bold,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              isFiltered
                  ? 'Não encontramos nenhuma música com os critérios informados.'
                  : 'Nenhuma música cadastrada no repertório deste ministério.',
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyMedium?.copyWith(
                color: theme.colorScheme.onSurface.withValues(alpha: 0.65),
                height: 1.4,
              ),
            ),
            if (isFiltered) ...[
              const SizedBox(height: 16),
              OutlinedButton.icon(
                onPressed: onClearFilters,
                icon: const Icon(Icons.clear, size: 18),
                label: const Text('Limpar busca e filtros'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _ErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              Icons.error_outline_rounded,
              size: 52,
              color: theme.colorScheme.error,
            ),
            const SizedBox(height: 16),
            Text(
              message,
              textAlign: TextAlign.center,
              style: theme.textTheme.titleMedium,
            ),
            const SizedBox(height: 20),
            FilledButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('Tentar novamente'),
            ),
          ],
        ),
      ),
    );
  }
}

class _CenteredInfo extends StatelessWidget {
  final IconData icon;
  final String message;

  const _CenteredInfo({required this.icon, required this.message});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32.0),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              icon,
              size: 48,
              color: theme.colorScheme.onSurface.withValues(alpha: 0.4),
            ),
            const SizedBox(height: 16),
            Text(
              message,
              textAlign: TextAlign.center,
              style: theme.textTheme.bodyLarge?.copyWith(
                color: theme.colorScheme.onSurface.withValues(alpha: 0.7),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
