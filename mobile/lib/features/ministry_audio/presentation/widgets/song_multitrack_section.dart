import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../../app/providers.dart';
import '../../../../core/errors/app_failure.dart';
import '../../../../core/storage/preferences_storage.dart';
import '../../domain/ministry_audio_models.dart';
import '../views/ministry_audio_library_screen.dart';

// A song rarely has more than a handful of multitracks; this only bounds a runaway cursor.
const int _maxPages = 5;

const String _accented = 'áàâãäéèêëíìîïóòôõöúùûüç';
const String _plain = 'aaaaaeeeeiiiiooooouuuuc';

/// Orders titles as a Portuguese reader expects, like the web: "Água" before
/// "Zimbro" and "Base 2" before "Base 10".
String _titleKey(String title) => title
    .toLowerCase()
    .split('')
    .map((char) {
      final index = _accented.indexOf(char);
      return index < 0 ? char : _plain[index];
    })
    .join()
    .replaceAllMapped(RegExp(r'\d+'), (digits) => digits[0]!.padLeft(12, '0'));

/// "Ensaiar com multitrack" on the song screen: the multitracks linked to the
/// version on screen. Shown only in builds with the audio library enabled, and
/// only when there is something to rehearse with.
class SongMultitrackSection extends ConsumerWidget {
  const SongMultitrackSection({
    super.key,
    required this.ministryId,
    required this.songId,
    required this.versionId,
  });

  final String ministryId;
  final String songId;
  final String? versionId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(ministryAudioLibraryEnabledProvider)) {
      return const SizedBox.shrink();
    }
    final userId = ref.watch(authNotifierProvider.select((s) => s.user?.id));
    final activeMinistry = ref.watch(
      ministryContextNotifierProvider.select((s) => s.selectedMinistry?.id),
    );
    if (userId == null || activeMinistry != ministryId) {
      return const SizedBox.shrink();
    }
    // Another user, ministry, song or version is another state: late answers
    // reach a disposed one and are dropped.
    return _SongMultitracks(
      key: ValueKey('song_multitrack_${userId}_${ministryId}_${songId}_$versionId'),
      userId: userId,
      ministryId: ministryId,
      songId: songId,
      versionId: versionId,
    );
  }
}

class _SongMultitracks extends ConsumerStatefulWidget {
  const _SongMultitracks({
    super.key,
    required this.userId,
    required this.ministryId,
    required this.songId,
    required this.versionId,
  });

  final String userId;
  final String ministryId;
  final String songId;
  final String? versionId;

  @override
  ConsumerState<_SongMultitracks> createState() => _SongMultitracksState();
}

class _SongMultitracksState extends ConsumerState<_SongMultitracks> {
  final CancelToken _cancel = CancelToken();
  /// The version's own recordings first, then those of the whole song.
  List<({MinistryAudioRecording recording, bool wholeSong})> _items = const [];
  ModalRoute<Object?>? _sheet;
  bool _failed = false;

  String get _scope => '${widget.ministryId}/${widget.songId}/${widget.versionId}';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _cancel.cancel();
    // An open list belongs to this user, ministry, song and version: it goes
    // with them instead of keeping the previous titles on screen.
    final sheet = _sheet;
    if (sheet != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (sheet.isActive) sheet.navigator?.removeRoute(sheet);
      });
    }
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _failed = false);
    try {
      final versionId = widget.versionId;
      final own = versionId == null
          ? const <MinistryAudioRecording>[]
          : await _listed(versionId);
      if (!mounted) return;
      final whole = await _listed(null);
      if (!mounted) return;
      setState(() => _items = [
            for (final recording in own) (recording: recording, wholeSong: false),
            // A relink between the two queries could return the same recording in both.
            for (final recording in whole)
              if (!own.any((item) => item.id == recording.id))
                (recording: recording, wholeSong: true),
          ]);
    } on AppFailure {
      if (mounted) setState(() => _failed = true);
    }
  }

  /// One set, ordered by title; without a version it is the whole-song one.
  Future<List<MinistryAudioRecording>> _listed(String? versionId) async {
    final source = ref.read(songMultitrackSourceProvider);
    final items = <MinistryAudioRecording>[];
    String? cursor;
    for (var page = 0; page < _maxPages; page++) {
      final response = await source.listSongRecordings(
        ministryId: widget.ministryId,
        songId: widget.songId,
        versionId: versionId,
        cursor: cursor,
        cancelToken: _cancel,
      );
      items.addAll(response.items);
      cursor = response.nextCursor;
      if (cursor == null || !mounted) break;
    }
    return items
      ..sort((a, b) {
        final byTitle = _titleKey(a.title).compareTo(_titleKey(b.title));
        return byTitle != 0 ? byTitle : a.id.compareTo(b.id);
      });
  }

  UserMultitrackChoiceStorage? get _choices {
    final storage = ref.read(preferencesStorageProvider);
    return storage is UserMultitrackChoiceStorage
        ? storage as UserMultitrackChoiceStorage
        : null;
  }

  void _openMixer(MinistryAudioRecording recording) {
    _choices?.setUserMultitrackChoice(widget.userId, _scope, recording.id);
    context.push(
      '${MinistryAudioLibraryScreen.routePath}/mixer/${recording.id}',
      extra: recording,
    );
  }

  Future<void> _rehearse() async {
    if (_items.length == 1) return _openMixer(_items.single.recording);
    final last = _choices?.getUserMultitrackChoice(widget.userId, _scope);
    final chosen = await showModalBottomSheet<MinistryAudioRecording>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (sheet) {
        _sheet = ModalRoute.of(sheet);
        return ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.symmetric(vertical: 8),
        children: [
          for (final (:recording, :wholeSong) in _items)
            ListTile(
              key: ValueKey('song_multitrack_option_${recording.id}'),
              minVerticalPadding: 12,
              title: Text(recording.title),
              subtitle: Text([
                if (recording.artist.isNotEmpty) recording.artist,
                if (recording.version.isNotEmpty) recording.version,
                if (wholeSong) 'Música inteira',
                if (recording.id == last) 'Última escolha',
              ].join(' · ')),
              selected: recording.id == last,
              trailing: const Icon(Icons.chevron_right),
              onTap: () => Navigator.of(sheet).pop(recording),
            ),
        ],
      );
      },
    );
    _sheet = null;
    if (chosen != null && mounted) _openMixer(chosen);
  }

  @override
  Widget build(BuildContext context) {
    if (_failed) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Row(
          children: [
            const Expanded(child: Text('Não foi possível consultar as multitracks.')),
            TextButton(
              key: const ValueKey('song_multitrack_retry'),
              onPressed: _load,
              child: const Text('Tentar novamente'),
            ),
          ],
        ),
      );
    }
    if (_items.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: SizedBox(
        width: double.infinity,
        height: 52,
        child: FilledButton.icon(
          key: const ValueKey('song_multitrack_rehearse'),
          onPressed: _rehearse,
          icon: const Icon(Icons.equalizer),
          label: const Text('Ensaiar com multitrack'),
        ),
      ),
    );
  }
}
