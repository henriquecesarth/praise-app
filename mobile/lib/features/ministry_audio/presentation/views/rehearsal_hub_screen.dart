import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/providers.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../../core/errors/app_failure.dart';
import '../../../repertoire/presentation/views/song_detail_view.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../domain/ministry_audio_models.dart';

/// The "Ensaio" tab while the audio library exists: vocal exercises, or the
/// songs the ministry's admin gave a multitrack.
class RehearsalHubScreen extends StatelessWidget {
  final String ministryId;

  const RehearsalHubScreen({super.key, required this.ministryId});

  @override
  Widget build(BuildContext context) {
    final accent = SerenoTones.of(context).accentText;
    return Scaffold(
      appBar: _appBar(context, 'Ensaio'),
      body: _Page(
        children: [
          SerenoList(children: [
            ListTile(
              key: const ValueKey('rehearsal_hub_exercises'),
              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
              leading: Icon(Icons.mic_outlined, color: accent),
              title: const Text('Exercícios vocais'),
              subtitle: const Text('Aquecimento vocal e treino guiado'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => GoRouter.of(context).push('/vocal'),
            ),
            ListTile(
              key: const ValueKey('rehearsal_hub_multitracks'),
              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
              leading: Icon(Icons.multitrack_audio_outlined, color: accent),
              title: const Text('Músicas com multitrack'),
              subtitle: const Text(
                'Ensaie com as faixas que o administrador importou',
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => MultitrackSongsScreen(ministryId: ministryId),
                ),
              ),
            ),
          ]),
        ],
      ),
    );
  }
}

class MultitrackSongsScreen extends ConsumerWidget {
  final String ministryId;

  const MultitrackSongsScreen({super.key, required this.ministryId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // The list belongs to one ministry: leave it when another is selected.
    ref.listen(ministryContextNotifierProvider, (_, next) {
      final selected = next.selectedMinistry?.id;
      final route = ModalRoute.of(context);
      if (selected != ministryId && route != null && route.isActive) {
        Navigator.of(context).removeRoute(route);
      }
    });
    final songs = ref.watch(ministryMultitrackSongsProvider(ministryId));
    return Scaffold(
      appBar: _appBar(context, 'Músicas com multitrack'),
      body: songs.when(
        skipLoadingOnRefresh: false,
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => _Page(
          children: [
            Text(
              error is AppFailure
                  ? error.message
                  : 'Não foi possível carregar as músicas.',
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 12),
            Center(
              child: FilledButton(
                onPressed: () =>
                    ref.invalidate(ministryMultitrackSongsProvider(ministryId)),
                child: const Text('Tentar novamente'),
              ),
            ),
          ],
        ),
        data: (list) => _SongList(ministryId: ministryId, list: list),
      ),
    );
  }
}

class _SongList extends StatelessWidget {
  final String ministryId;
  final MultitrackSongList list;

  const _SongList({required this.ministryId, required this.list});

  @override
  Widget build(BuildContext context) {
    if (list.items.isEmpty) {
      return const _Page(
        children: [
          Text(
            'Nenhuma música com multitrack ainda.',
            textAlign: TextAlign.center,
          ),
        ],
      );
    }
    final accent = SerenoTones.of(context).accentText;
    return _Page(
      children: [
        SerenoList(children: [
          for (final song in list.items)
            ListTile(
              key: ValueKey('multitrack_song_${song.songId}'),
              contentPadding: const EdgeInsets.symmetric(horizontal: 16),
              leading: Icon(Icons.multitrack_audio_outlined, color: accent),
              title: Text(song.title),
              subtitle: Text(
                [
                  if (song.artist.isNotEmpty) song.artist,
                  song.count == 1 ? '1 multitrack' : '${song.count} multitracks',
                ].join(' · '),
              ),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => SongDetailView(
                    ministryId: ministryId,
                    songId: song.songId,
                    initialTitle: song.title,
                    initialVersionId: song.versionId,
                  ),
                ),
              ),
            ),
        ]),
        if (list.truncated) ...[
          const SizedBox(height: 12),
          const Text('A lista mostra apenas parte das gravações do ministério.'),
        ],
      ],
    );
  }
}

PreferredSizeWidget _appBar(BuildContext context, String title) {
  final theme = Theme.of(context);
  return AppBar(
    backgroundColor: theme.scaffoldBackgroundColor,
    foregroundColor: theme.colorScheme.onSurface,
    surfaceTintColor: Colors.transparent,
    elevation: 0,
    scrolledUnderElevation: 0,
    systemOverlayStyle: AppTheme.systemOverlayFor(theme.brightness),
    title: Text(
      title,
      style: const TextStyle(
        fontFamily: AppFonts.display,
        fontWeight: FontWeight.w400,
        fontSize: 26,
      ),
    ),
  );
}

class _Page extends StatelessWidget {
  final List<Widget> children;

  const _Page({required this.children});

  @override
  Widget build(BuildContext context) => Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 900),
          child: ListView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 24),
            children: children,
          ),
        ),
      );
}
