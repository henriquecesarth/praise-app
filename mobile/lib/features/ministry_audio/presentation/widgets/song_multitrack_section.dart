import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../app/providers.dart';
import '../../../../core/errors/app_failure.dart';
import '../../../../core/storage/preferences_storage.dart';
import '../../domain/ministry_audio_models.dart';
import '../controllers/ministry_audio_playback_controller.dart';
import '../controllers/ministry_audio_playback_poller.dart';
import '../views/ministry_audio_mixer_screen.dart';
import 'rehearsal_widgets.dart';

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
/// version on screen, and the rehearsal played from them. Shown only in builds
/// with the audio library enabled, and only when there is something to rehearse
/// with.
///
/// The sheet, the minimal bar and full screen are views over one playback, which
/// ends when this section goes away: leaving the song, changing the song or the
/// version, or changing user or ministry.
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
  /// The open list of multitracks, the rehearsal sheet or full screen.
  Route<Object?>? _list;
  Route<Object?>? _sheet;
  Route<Object?>? _full;
  /// Whether the sheet is showing; its route outlives this while it slides out.
  bool _sheetOpen = false;
  /// The rehearsal this section started and must end.
  MinistryAudioRecording? _owned;
  MinistryAudioPlaybackController? _playback;
  MinistryAudioPlaybackPoller? _poller;
  ProviderSubscription<(MinistryAudioPlaybackPhase, String?)>? _watch;
  /// The owned playback was seen alive, so going idle means it ended.
  bool _wasActive = false;
  final OverlayPortalController _bar = OverlayPortalController();
  bool _failed = false;

  String get _scope => '${widget.ministryId}/${widget.songId}/${widget.versionId}';

  @override
  void initState() {
    super.initState();
    _bar.show();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _cancel.cancel();
    _poller?.dispose();
    final owned = _owned;
    _owned = null; // changes reported while closing are not for this screen
    // After the frame: a provider cannot change while widgets are being removed.
    if (owned != null) unawaited(Future.microtask(_playback!.close));
    // What is open over the screen belongs to this user, ministry, song and
    // version: it goes with them instead of keeping the previous titles there.
    final routes = [_list, _sheet, _full].nonNulls.toList();
    if (routes.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        for (final route in routes) {
          if (route.isActive) route.navigator?.removeRoute(route);
        }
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

  void _remember(MinistryAudioRecording recording) =>
      _choices?.setUserMultitrackChoice(widget.userId, _scope, recording.id);

  /// Loads [recording] unless it is already the one being rehearsed.
  void _start(MinistryAudioRecording recording) {
    _remember(recording);
    final notifier = ref.read(ministryAudioPlaybackControllerProvider.notifier);
    if (!identical(notifier, _playback)) {
      _poller?.dispose();
      _playback = notifier;
      _poller = MinistryAudioPlaybackPoller(notifier);
    }
    // Listening starts before the first open, so no change goes unseen.
    _watch ??= ref.listenManual(
      ministryAudioPlaybackControllerProvider.select((s) => (s.phase, s.recordingId)),
      (_, next) => _onPlayback(next.$1, next.$2),
    );
    final state = ref.read(ministryAudioPlaybackControllerProvider);
    final loaded = state.recordingId == recording.id &&
        state.phase != MinistryAudioPlaybackPhase.idle &&
        state.phase != MinistryAudioPlaybackPhase.error &&
        state.phase != MinistryAudioPlaybackPhase.completed;
    setState(() {
      _owned = recording;
      _wasActive = loaded;
    });
    if (!loaded) _open(recording);
  }

  void _open(MinistryAudioRecording recording, {bool play = false}) {
    final playback = _playback!;
    unawaited(playback.open(recording.id).then((_) async {
      if (play && mounted && _owned?.id == recording.id) await playback.play();
    }).catchError((Object error) {
      // The playback state already carries the failure the views show.
      if (error is! AppFailure) throw error;
    }));
  }

  /// Retries a failure, or plays again after the end (which closed the player).
  void _reopen() {
    final recording = _owned;
    if (recording == null) return;
    final ended = ref.read(ministryAudioPlaybackControllerProvider).phase ==
        MinistryAudioPlaybackPhase.completed;
    _open(recording, play: ended);
  }

  Future<void> _showSheet() async {
    if (_sheetOpen || _owned == null) return;
    _sheetOpen = true;
    final result = showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (sheet) {
        _sheet = ModalRoute.of(sheet);
        return RehearsalSheet(
          title: _owned?.title ?? '',
          onReopen: _reopen,
          onFullscreen: () {
            Navigator.of(sheet).pop();
            _showFullscreen();
          },
          onEnd: () {
            Navigator.of(sheet).pop();
            _end();
          },
        );
      },
    );
    setState(() {}); // hides the minimal bar
    await result;
    _sheetOpen = false;
    if (mounted) setState(() {});
  }

  Future<void> _showFullscreen() async {
    final recording = _owned;
    if (recording == null || _full != null) return;
    final route = MaterialPageRoute<void>(
      builder: (_) => MinistryAudioMixerScreen(
        recordingId: recording.id,
        title: recording.title,
        subtitle: [recording.artist, recording.version]
            .where((part) => part.isNotEmpty)
            .join(' · '),
        attached: true,
      ),
    );
    _full = route;
    _sheetOpen = false; // a sheet that asked for full screen is on its way out
    await Navigator.of(context).push(route);
    _full = null;
    // Only on the way back to this song: not when the screen is being dismissed
    // or another destination is replacing what was above it.
    if (mounted && (ModalRoute.of(context)?.isCurrent ?? false)) {
      unawaited(_showSheet());
    }
  }

  void _end() {
    _poller?.dispose();
    if (_owned == null) return;
    setState(() => _owned = null);
    unawaited(_playback!.close());
  }

  void _onPlayback(MinistryAudioPlaybackPhase phase, String? recordingId) {
    final owned = _owned;
    if (owned == null) return;
    if (recordingId == null && phase == MinistryAudioPlaybackPhase.idle) {
      if (_wasActive) _endedElsewhere();
      return;
    }
    if (recordingId != owned.id) {
      // A failure still naming the previous recording is our own switch;
      // anything else means another screen took the player.
      if (phase != MinistryAudioPlaybackPhase.error) {
        _poller?.dispose();
        setState(() => _owned = null);
        return;
      }
    } else {
      _wasActive = true;
    }
    _poller?.sync(phase);
    setState(() {});
  }

  /// The player closed the owned playback on its own (the app went to the
  /// background): the views over it go away instead of waiting forever.
  void _endedElsewhere() {
    _poller?.dispose();
    final sheet = _sheetOpen ? _sheet : null;
    final full = _full;
    setState(() => _owned = null);
    for (final route in [sheet, full].nonNulls) {
      if (route.isActive) route.navigator?.removeRoute(route);
    }
    ScaffoldMessenger.maybeOf(context)?.showSnackBar(
        const SnackBar(content: Text('A reprodução foi encerrada.')));
  }

  Future<MinistryAudioRecording?> _choose() async {
    if (_items.length == 1) return _items.single.recording;
    final last = _choices?.getUserMultitrackChoice(widget.userId, _scope);
    final chosen = await showModalBottomSheet<MinistryAudioRecording>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      builder: (sheet) {
        _list = ModalRoute.of(sheet);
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
    _list = null;
    return chosen;
  }

  Future<void> _rehearse() async {
    final chosen = await _choose();
    if (chosen == null || !mounted) return;
    _start(chosen);
    await _showSheet();
  }

  /// Straight to full screen, with the last chosen (or first) multitrack.
  void _rehearseFullscreen() {
    final last = _choices?.getUserMultitrackChoice(widget.userId, _scope);
    final item = _items.where((item) => item.recording.id == last).firstOrNull ?? _items.first;
    _start(item.recording);
    unawaited(_showFullscreen());
  }

  @override
  Widget build(BuildContext context) {
    return OverlayPortal(
      controller: _bar,
      overlayChildBuilder: _miniBar,
      child: _content(),
    );
  }

  Widget _miniBar(BuildContext context) {
    final recording = _owned;
    if (recording == null || _sheetOpen) return const SizedBox.shrink();
    return Consumer(
      builder: (context, ref, _) {
        final state = ref.watch(ministryAudioPlaybackControllerProvider
            .select((s) => (s.phase, s.recordingId)));
        if (state.$1 == MinistryAudioPlaybackPhase.idle || state.$2 != recording.id) {
          return const SizedBox.shrink();
        }
        return Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: SafeArea(
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 640),
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: RehearsalMiniBar(
                    title: recording.title,
                    onReopen: _reopen,
                    onExpand: _showSheet,
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _content() {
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
        height: 52,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: FilledButton.icon(
                key: const ValueKey('song_multitrack_rehearse'),
                onPressed: _rehearse,
                icon: const Icon(Icons.equalizer),
                label: const Text('Ensaiar com multitrack'),
              ),
            ),
            const SizedBox(width: 8),
            IconButton.outlined(
              key: const ValueKey('song_multitrack_fullscreen'),
              tooltip: 'Tela cheia',
              constraints: const BoxConstraints(minWidth: 52, minHeight: 52),
              onPressed: _rehearseFullscreen,
              icon: const Icon(Icons.fullscreen),
            ),
          ],
        ),
      ),
    );
  }
}
