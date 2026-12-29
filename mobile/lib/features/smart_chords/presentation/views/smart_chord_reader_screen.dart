import 'dart:async';

import '../widgets/chord_lyric_line.dart';
import '../widgets/chord_tap_target.dart';
import '../widgets/chord_piano_diagram_sheet.dart';
import '../widgets/musical_progression_line.dart';
import '../widgets/reader_floating_bar.dart';
import '../widgets/reader_speed_control.dart';
import '../../domain/reader_bar_visibility.dart';
import '../../domain/reader_scroll_speed.dart';
import '../../services/reader_wakelock.dart';
import '../../../../app/theme/app_theme.dart' show AppFonts;
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../../../core/storage/preferences_storage.dart';
import '../../../auth/presentation/controllers/auth_controller.dart';
import '../../../auth/domain/auth_user.dart';
import '../../../repertoire/presentation/views/song_detail_view.dart';
import '../../domain/smart_chord.dart';
import '../../domain/chord_spelling.dart';
import '../../domain/smart_chord_parser.dart';
import '../../services/smart_chord_pdf_exporter.dart';
import '../controllers/chord_spelling_controller.dart';
import '../controllers/show_annotations_controller.dart';
import '../../domain/smart_chord_annotations.dart';
import '../controllers/smart_chord_detail_controller.dart' show SmartChordDetailState;
import '../controllers/smart_chord_form_controller.dart';
import '../controllers/smart_chord_repertoire_link_controller.dart';
import '../widgets/song_link_picker_modal.dart';
import 'smart_chord_form_screen.dart';

/// Resolved font family and fallback configuration for chord rendering.
class ChordFontConfig {
  final String fontFamily;
  final List<String> fallback;
  final bool isMonospace;

  const ChordFontConfig({
    required this.fontFamily,
    required this.fallback,
    required this.isMonospace,
  });
}

/// Resolves font family and system fallbacks for Android/iOS/Desktop.
/// Platform availability of specific named fonts (e.g. Arial, Georgia) is not guaranteed
/// on Android devices without bundled assets. Explicit fallback families ('serif', 'sans-serif', 'monospace')
/// ensure graceful platform rendering without external network downloads.
class ChordFontFamilyResolver {
  static const supportedFonts = [
    'monospace',
    'Arial',
    'Times New Roman',
    'Georgia',
    'Verdana',
    'Courier New',
  ];

  static bool isMonospace(String font) {
    return font == 'monospace' || font == 'Courier New';
  }

  static ChordFontConfig resolve(String? font) {
    final effectiveFont = (font != null && supportedFonts.contains(font))
        ? font
        : 'monospace';

    switch (effectiveFont) {
      case 'Arial':
        return const ChordFontConfig(
          fontFamily: 'Arial',
          fallback: ['sans-serif'],
          isMonospace: false,
        );
      case 'Times New Roman':
        return const ChordFontConfig(
          fontFamily: 'Times New Roman',
          fallback: ['serif'],
          isMonospace: false,
        );
      case 'Georgia':
        return const ChordFontConfig(
          fontFamily: 'Georgia',
          fallback: ['serif'],
          isMonospace: false,
        );
      case 'Verdana':
        return const ChordFontConfig(
          fontFamily: 'Verdana',
          fallback: ['sans-serif'],
          isMonospace: false,
        );
      case 'Courier New':
        return const ChordFontConfig(
          fontFamily: 'Courier New',
          fallback: ['monospace'],
          isMonospace: true,
        );
      case 'monospace':
      default:
        return const ChordFontConfig(
          fontFamily: 'monospace',
          fallback: [],
          isMonospace: true,
        );
    }
  }
}

class SmartChordReaderScreen extends ConsumerStatefulWidget {
  final String chordId;
  final SmartChord? initialChord;

  const SmartChordReaderScreen({
    super.key,
    required this.chordId,
    this.initialChord,
  });

  @override
  ConsumerState<SmartChordReaderScreen> createState() => _SmartChordReaderScreenState();
}

class _SmartChordReaderScreenState extends ConsumerState<SmartChordReaderScreen>
    with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  final ScrollController _scrollController = ScrollController();
  Ticker? _ticker;
  Duration _lastTick = Duration.zero;
  /// Where the auto-scroll wants to be; applied rounded to a physical pixel so
  /// 0,25x stays smooth. Resynced when the user moves the page.
  double _exactOffset = 0;
  double _appliedOffset = 0;
  bool _isAutoScrolling = false;
  /// Started and not stopped: the speed button stays while paused.
  bool _scrollStarted = false;
  double _speed = readerSpeedDefault;
  ReaderSpeedStore? _speedStore;
  bool _isFullscreen = false;
  bool _appActive = true;
  bool _wakelockOn = false;
  late final ReaderWakelock _wakelock;
  /// Bumped to rebuild an open Aa or speed sheet when the reader's own state changes.
  final ValueNotifier<int> _sheetTick = ValueNotifier<int>(0);
  void _refreshSheet() => _sheetTick.value++;
  void _refreshSheetSafe() {
    if (mounted) _refreshSheet();
  }
  final ReaderBarVisibility _bar = ReaderBarVisibility();
  Timer? _barIdleTimer;
  static const _barIdle = Duration(milliseconds: 2500);

  double _fontSize = 15.0;
  String? _boundUserId;
  bool _isDismissed = false;
  bool _isSavingFont = false;
  int _fontSaveRequestId = 0;
  int? _lineSpacingOverride;
  int _spacingSaveRequestId = 0;

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _ticker?.dispose();
    _ticker = null;
    _barIdleTimer?.cancel();
    _scrollController.removeListener(_onScrollChanged);
    _scrollController.dispose();
    _sheetTick.dispose();
    if (_wakelockOn) {
      _wakelockOn = false;
      _wakelock.disable();
    }
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    // `inactive` is a notification shade or a system dialog, not a minimize.
    if (state == AppLifecycleState.inactive) return;
    final active = state == AppLifecycleState.resumed;
    if (active == _appActive) return;
    _appActive = active;
    // Minimized: the cifra stops scrolling by itself and the screen may sleep.
    if (!active) _pauseAutoScroll();
    _syncWakelock();
  }

  /// The screen stays on while the cifra scrolls by itself or is in full
  /// screen, and only while the app is in front.
  void _syncWakelock() {
    final want = _appActive && !_isDismissed && (_isAutoScrolling || _isFullscreen);
    if (want == _wakelockOn) return;
    _wakelockOn = want;
    if (want) {
      _wakelock.enable();
    } else {
      _wakelock.disable();
    }
  }

  bool get _barAlwaysVisible => MediaQuery.accessibleNavigationOf(context);

  void _onScrollChanged() {
    if (!_scrollController.hasClients || !mounted) return;
    final changed = _bar.onScroll(
      offset: _scrollController.position.pixels,
      autoScrolling: _isAutoScrolling,
      alwaysVisible: _barAlwaysVisible,
    );
    if (changed) setState(() {});
  }

  void _armBarIdle() {
    _barIdleTimer?.cancel();
    if (!_isAutoScrolling) return;
    _barIdleTimer = Timer(_barIdle, () {
      if (!mounted || !_isAutoScrolling) return;
      if (_bar.hide(alwaysVisible: _barAlwaysVisible)) setState(() {});
    });
  }

  /// A tap on the lyric brings the bar back; while scrolling by itself it
  /// steps aside again after a moment.
  void _onLyricTap() {
    if (_bar.show()) setState(() {});
    _armBarIdle();
  }

  void _stopTicker() {
    _ticker?.stop();
    _barIdleTimer?.cancel();
  }

  void _pauseAutoScroll() {
    if (!_isAutoScrolling) return;
    _stopTicker();
    _isAutoScrolling = false;
    _bar.show();
    if (mounted) setState(() {});
    _refreshSheetSafe();
    _syncWakelock();
  }

  void _stopAutoScroll({bool updateState = true}) {
    _stopTicker();
    final changed = _isAutoScrolling || _scrollStarted;
    _isAutoScrolling = false;
    _scrollStarted = false;
    _bar.show();
    if (changed && updateState && mounted) setState(() {});
    _refreshSheetSafe();
    _syncWakelock();
  }

  ChordNeighbours? _tappedNeighbours;

  /// Key shown on screen, used as the chord analysis key.
  String? _diagramKey;

  void _openChordDiagram(String chord) {
    _stopAutoScroll();
    showChordPianoDiagramSheet(
      context,
      chord,
      previousChord: _tappedNeighbours?.previous,
      nextChord: _tappedNeighbours?.next,
      keyContext: _diagramKey,
    );
  }

  void _rememberNeighbours(ChordNeighbours value) => _tappedNeighbours = value;

  void _toggleAutoScroll() {
    if (_isAutoScrolling) {
      _pauseAutoScroll();
      return;
    }
    if (!_scrollController.hasClients) return;
    _exactOffset = _scrollController.position.pixels;
    _appliedOffset = _exactOffset;
    _lastTick = Duration.zero;
    _ticker ??= createTicker(_onTick);
    setState(() {
      _isAutoScrolling = true;
      _scrollStarted = true;
      _bar.hide(alwaysVisible: _barAlwaysVisible);
    });
    _ticker!.stop();
    _ticker!.start();
    _syncWakelock();
  }

  /// Scrolling is driven by elapsed time, not by frames: the same speed at
  /// 60, 90 and 120 Hz.
  void _onTick(Duration elapsed) {
    var dt = elapsed - _lastTick;
    _lastTick = elapsed;
    if (!mounted || _isDismissed || !_isAutoScrolling || !_scrollController.hasClients) {
      return;
    }
    final position = _scrollController.position;
    if (!position.hasContentDimensions) return;
    // After a stalled frame, advance a little instead of jumping.
    const maxStep = Duration(milliseconds: 100);
    if (dt > maxStep) dt = maxStep;
    // The user moved the page: continue from where it is now.
    if ((position.pixels - _appliedOffset).abs() > 1) {
      _exactOffset = position.pixels;
    }
    _exactOffset +=
        readerScrollDelta(readerSpeedToPxPerSec(_speed, _fontSize), dt);
    if (_exactOffset >= position.maxScrollExtent) {
      _scrollController.jumpTo(position.maxScrollExtent);
      _stopAutoScroll();
      return;
    }
    final ratio = MediaQuery.devicePixelRatioOf(context);
    final target = (_exactOffset * ratio).round() / ratio;
    _appliedOffset = target;
    if (target != position.pixels) _scrollController.jumpTo(target);
  }

  void _setSpeed(double value) {
    final next = clampReaderSpeed(value);
    if (next == _speed) return;
    setState(() => _speed = next);
    _refreshSheet();
    final store = _speedStore;
    if (store != null) {
      store.save(widget.chordId, next).catchError((_) {});
    }
  }

  Future<void> _loadSpeed() async {
    final userId = _boundUserId;
    if (userId == null || userId.isEmpty) return;
    try {
      final store = await ReaderSpeedStore.open(userId: userId);
      if (!mounted || _isDismissed || ref.read(authNotifierProvider).user?.id != userId) {
        return;
      }
      _speedStore = store;
      setState(() => _speed = store.load(widget.chordId));
    } catch (_) {
      // No local storage: the speed is just not remembered.
    }
  }

  void _toggleFullscreen() {
    setState(() => _isFullscreen = !_isFullscreen);
    _syncWakelock();
  }

  Future<void> _setLineSpacing(int value) async {
    final spacing = value.clamp(0, 24).round();
    final requestId = ++_spacingSaveRequestId;
    setState(() => _lineSpacingOverride = spacing);
    if (_boundUserId == null || _boundUserId!.isEmpty) return;
    try {
      await ref.read(authNotifierProvider.notifier).updateChordLineSpacingPreference(spacing);
      if (!mounted || _isDismissed || requestId != _spacingSaveRequestId ||
          ref.read(authNotifierProvider).user?.id != _boundUserId) {
        return;
      }
      setState(() => _lineSpacingOverride = null);
    } catch (_) {
      if (mounted && requestId == _spacingSaveRequestId) {
        setState(() => _lineSpacingOverride = null);
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Não foi possível salvar o espaçamento.')),
        );
      }
    }
  }

  Future<void> _showLineSpacingSettings(int current) async {
    var spacing = current;
    await showModalBottomSheet<void>(
      context: context,
      builder: (sheetContext) => StatefulBuilder(
        builder: (context, update) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text('Espaçamento entre linhas: ${spacing}px',
                  style: Theme.of(context).textTheme.titleMedium),
              Slider(min: 0, max: 24, divisions: 12, value: spacing.toDouble(),
                label: '${spacing}px',
                onChanged: (v) {
                  update(() => spacing = v.round());
                  setState(() => _lineSpacingOverride = spacing);
                },
                onChangeEnd: (v) => _setLineSpacing(v.round())),
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                IconButton(tooltip: 'Diminuir espaçamento',
                  onPressed: spacing == 0 ? null : () {
                    update(() => spacing -= 2); _setLineSpacing(spacing);
                  }, icon: const Icon(Icons.remove)),
                Text('${spacing}px'),
                IconButton(tooltip: 'Aumentar espaçamento',
                  onPressed: spacing == 24 ? null : () {
                    update(() => spacing += 2); _setLineSpacing(spacing);
                  }, icon: const Icon(Icons.add)),
                TextButton(onPressed: () {
                  update(() => spacing = AuthUser.defaultChordLineSpacingPx);
                  _setLineSpacing(AuthUser.defaultChordLineSpacingPx);
                }, child: const Text('Padrão')),
              ]),
            ]),
          ),
        ),
      ),
    );
  }

  Future<void> _onSelectChordFont(String newFont, String currentFont) async {
    if (newFont == currentFont) return;
    if (_boundUserId == null || _boundUserId!.isEmpty) return;

    final requestId = ++_fontSaveRequestId;
    setState(() {
      _isSavingFont = true;
    });
    _refreshSheet();

    try {
      await ref
          .read(authNotifierProvider.notifier)
          .updateChordFontPreference(newFont);

      if (!mounted || _isDismissed) return;
      final currentUid = ref.read(authNotifierProvider).user?.id;
      if (requestId == _fontSaveRequestId && currentUid == _boundUserId) {
        setState(() {
          _isSavingFont = false;
        });
        _refreshSheet();
      }
    } catch (e) {
      if (!mounted || _isDismissed) return;
      final currentUid = ref.read(authNotifierProvider).user?.id;
      if (requestId == _fontSaveRequestId && currentUid == _boundUserId) {
        setState(() {
          _isSavingFont = false;
        });
        _refreshSheet();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: const Text('Erro ao salvar preferência de fonte.'),
            backgroundColor: Theme.of(context).colorScheme.error,
          ),
        );
      }
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _wakelock = ref.read(readerWakelockProvider);
    _scrollController.addListener(_onScrollChanged);
    final user = ref.read(authNotifierProvider).user;
    _boundUserId = user?.id;
    _loadSpeed();

    if (_boundUserId == null || _boundUserId!.isEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _dismissScreen();
      });
    }

    WidgetsBinding.instance.addPostFrameCallback((_) {
      ref.read(smartChordDetailNotifierProvider.notifier).load(widget.chordId);
      final activeMinistryId = ref.read(ministryContextNotifierProvider).selectedMinistry?.id;
      if (activeMinistryId != null && activeMinistryId.isNotEmpty) {
        ref.read(smartChordRepertoireLinkNotifierProvider.notifier).load(
              ministryId: activeMinistryId,
              chordId: widget.chordId,
            );
      }
    });
  }

  void _dismissScreen() {
    if (_isDismissed) return;
    _isDismissed = true;
    _stopAutoScroll(updateState: false);
    _syncWakelock();
    if (mounted) {
      // A sheet or dialog may be open above the reader: close down to it, then it.
      final route = ModalRoute.of(context);
      final navigator = Navigator.of(context);
      if (route != null && route.isActive) {
        navigator.popUntil((candidate) => identical(candidate, route));
      }
      navigator.pop();
    }
  }

  void _increaseFontSize() {
    setState(() {
      _fontSize = (_fontSize + 1.0).clamp(11.0, 24.0);
    });
    _refreshSheet();
  }

  void _decreaseFontSize() {
    setState(() {
      _fontSize = (_fontSize - 1.0).clamp(11.0, 24.0);
    });
    _refreshSheet();
  }

  Future<void> _confirmDelete(SmartChord chord) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return AlertDialog(
          title: const Text('Excluir Cifra'),
          content: Text(
            'Deseja realmente excluir a cifra "${chord.title}"? Esta ação não pode ser desfeita.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: Theme.of(dialogContext).colorScheme.error,
              ),
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: const Text('Excluir'),
            ),
          ],
        );
      },
    );

    if (confirmed != true || !mounted || _isDismissed) return;

    final mutationResult = await ref
        .read(smartChordFormNotifierProvider.notifier)
        .deleteSmartChord(chord.id, userId: _boundUserId);

    if (!mounted || _isDismissed) return;

    final currentUserId = ref.read(authNotifierProvider).user?.id;
    if (currentUserId == null || currentUserId != _boundUserId) {
      _dismissScreen();
      return;
    }

    switch (mutationResult.outcome) {
      case MutationOutcome.success:
        ref.read(smartChordListNotifierProvider.notifier).removeChord(chord.id);
        if (chord.songId != null) {
          ref.read(songSmartChordsNotifierProvider.notifier).removeChord(chord.id);
        }
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Cifra excluída com sucesso.')),
        );
        Navigator.of(context).pop(true);
        break;

      case MutationOutcome.failure:
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(mutationResult.errorMessage ?? 'Erro ao excluir cifra.'),
            backgroundColor: Theme.of(context).colorScheme.error,
          ),
        );
        break;

      case MutationOutcome.discarded:
        // Discarded stale delete: do NOTHING. No snackbars, no pop, no evict.
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    // Session switch protection: if active user changes away or logs out, close immediately
    ref.listen<AuthState>(authNotifierProvider, (previous, next) {
      final currentUid = next.user?.id;
      final isUnauthenticated = !next.isAuthenticated || currentUid == null || currentUid.isEmpty;
      final userChanged = _boundUserId != null && currentUid != _boundUserId;
      if (isUnauthenticated || userChanged) {
        _dismissScreen();
      }
    });

    final theme = Theme.of(context);
    final detailState = ref.watch(smartChordDetailNotifierProvider);
    final linkState = ref.watch(smartChordRepertoireLinkNotifierProvider);
    final activeMinistry = ref.watch(ministryContextNotifierProvider).selectedMinistry;
    final chordFont = ref.watch(chordFontPreferenceProvider);
    final chordSpelling = ref.watch(chordSpellingProvider);
    final showAnnotations = ref.watch(showAnnotationsProvider);
    final int lineSpacing = _lineSpacingOverride ??
        ref.watch(chordLineSpacingPreferenceProvider) ?? AuthUser.defaultChordLineSpacingPx;
    final fontConfig = ChordFontFamilyResolver.resolve(chordFont);
    final chord = detailState.chord ?? widget.initialChord;
    final effectiveUserId = _boundUserId ?? ref.watch(authNotifierProvider).user?.id;
    final trimmedOwnerId = chord?.userId.trim();
    final trimmedEffectiveUserId = effectiveUserId?.trim();
    final canModifyPersonalChord = chord != null &&
        trimmedOwnerId != null &&
        trimmedOwnerId.isNotEmpty &&
        trimmedEffectiveUserId != null &&
        trimmedEffectiveUserId.isNotEmpty &&
        trimmedOwnerId == trimmedEffectiveUserId;
    final canManageRepertoireLinks =
        (activeMinistry?.isAdmin ?? false) && canModifyPersonalChord;

    ref.listen(ministryContextNotifierProvider, (previous, next) {
      final nextMinId = next.selectedMinistry?.id;
      if (nextMinId != null && nextMinId.isNotEmpty && nextMinId != previous?.selectedMinistry?.id) {
        Future.microtask(() {
          if (!mounted) return;
          if (ref.read(ministryContextNotifierProvider).selectedMinistry?.id != nextMinId) {
            return;
          }
          ref.read(smartChordRepertoireLinkNotifierProvider.notifier).load(
                ministryId: nextMinId,
                chordId: widget.chordId,
                force: true,
              );
        });
      }
    });

    return Scaffold(
      body: SafeArea(
        bottom: false,
        child: Builder(
        builder: (context) {
          if (detailState.isLoading && chord == null) {
            return const Center(child: CircularProgressIndicator());
          }

          if (detailState.isNotFound) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24.0),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.search_off_rounded, size: 56, color: theme.colorScheme.error),
                    const SizedBox(height: 16),
                    Text(
                      'Cifra não encontrada',
                      style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 8),
                    const Text('A cifra pode ter sido excluída ou não está disponível.'),
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: () => Navigator.of(context).pop(),
                      child: const Text('Voltar'),
                    ),
                  ],
                ),
              ),
            );
          }

          if (detailState.errorMessage != null && chord == null) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24.0),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.error_outline_rounded, size: 56, color: theme.colorScheme.error),
                    const SizedBox(height: 16),
                    Text(
                      detailState.errorMessage!,
                      textAlign: TextAlign.center,
                      style: theme.textTheme.titleMedium,
                    ),
                    const SizedBox(height: 20),
                    FilledButton.icon(
                      onPressed: () {
                        ref.read(smartChordDetailNotifierProvider.notifier).load(widget.chordId, force: true);
                      },
                      icon: const Icon(Icons.refresh),
                      label: const Text('Tentar novamente'),
                    ),
                  ],
                ),
              ),
            );
          }

          if (chord == null) {
            return const SizedBox.shrink();
          }

          final semitones = detailState.semitones;
          final preferFlats = resolvePreferFlats(chord.originalKey, semitones, chordSpelling);
          final currentKey = SmartChordParser.transposeKey(chord.originalKey, semitones, preferFlats: preferFlats);
          _diagramKey = currentKey;
          final lines = _collapseBlankLines((showAnnotations ? chord.content : withoutAnnotations(chord.content)).replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n'));
          final bottomInset = MediaQuery.viewPaddingOf(context).bottom;
          final scrollState = _isAutoScrolling
              ? ReaderScrollState.playing
              : _scrollStarted
                  ? ReaderScrollState.paused
                  : ReaderScrollState.stopped;
          final barHidden = _bar.hidden && !_barAlwaysVisible;

          return Stack(
            children: [
              // One vertical scroll area: header, banner and cifra scroll together.
              GestureDetector(
                behavior: HitTestBehavior.translucent,
                onTap: _onLyricTap,
                child: SingleChildScrollView(
                  key: const ValueKey('reader-scroll'),
                  controller: _scrollController,
                  physics: const AlwaysScrollableScrollPhysics(),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 720 + 48),
                      child: ChordHitSlopScope(child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (!_isFullscreen) ...[
                            _buildReaderHeader(
                              context,
                              theme,
                              chord: chord,
                              detailState: detailState,
                              chordFont: chordFont,
                              chordSpelling: chordSpelling,
                              lineSpacing: lineSpacing,
                              canModifyPersonalChord: canModifyPersonalChord,
                            ),
                            _buildRepertoireLinkBanner(
                              context,
                              theme,
                              linkState,
                              activeMinistry?.id,
                              chord,
                              canManageRepertoireLinks: canManageRepertoireLinks,
                            ),
                          ],
                          Padding(
                            padding: EdgeInsets.fromLTRB(
                                24, _isFullscreen ? 16 : 12, 24, 0),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                for (int i = 0; i < lines.length; i++) ...[
                                  _buildRenderedLine(lines[i], semitones, theme, fontConfig,
                                    preferFlats: preferFlats,
                                    spacingPx: lineSpacing.toDouble(),
                                    alignedLyrics: i > 0 && SmartChordParser.progressionTokens(lines[i - 1]) != null),
                                  SizedBox(height: lineSpacing.toDouble()),
                                ],
                              ],
                            ),
                          ),
                          // The bar never covers the last line.
                          SizedBox(height: ReaderFloatingBar.clearance + bottomInset),
                        ],
                      )),
                    ),
                  ),
                ),
              ),
              Positioned(
                left: 12,
                right: 12,
                bottom: 16 + bottomInset,
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 460),
                    child: ReaderFloatingBar(
                      hidden: barHidden,
                      keyLabel: currentKey,
                      scrollState: scrollState,
                      speedLabel: formatReaderSpeed(_speed),
                      fullscreen: _isFullscreen,
                      onTransposeDown: () => ref.read(smartChordDetailNotifierProvider.notifier).transposeBy(-1),
                      onTransposeUp: () => ref.read(smartChordDetailNotifierProvider.notifier).transposeBy(1),
                      onKeyTap: () => _showKeySheet(chord.originalKey, currentKey, semitones),
                      onTogglePlay: _toggleAutoScroll,
                      onSpeedTap: _showSpeedSheet,
                      onAa: () => _showAaSheet(chord, lineSpacing),
                      onFullscreen: _toggleFullscreen,
                    ),
                  ),
                ),
              ),
            ],
          );
        },
        ),
      ),
    );
  }

  /// Consecutive empty lines read as one.
  List<String> _collapseBlankLines(List<String> lines) {
    final result = <String>[];
    for (final line in lines) {
      if (line.trim().isEmpty && result.isNotEmpty && result.last.trim().isEmpty) continue;
      result.add(line);
    }
    return result;
  }

  /// Back on the left; pencil and "⋯" (export PDF and the rest) on the right;
  /// the title once. It scrolls with the cifra.
  Widget _buildReaderHeader(
    BuildContext context,
    ThemeData theme, {
    required SmartChord chord,
    required SmartChordDetailState detailState,
    required String chordFont,
    required ChordSpelling chordSpelling,
    required int lineSpacing,
    required bool canModifyPersonalChord,
  }) {
    final artist = chord.artistName;
    return Padding(
      padding: const EdgeInsets.fromLTRB(4, 4, 4, 0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          IconButton(
            key: const ValueKey('reader-back'),
            tooltip: 'Voltar',
            constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
            icon: const Icon(Icons.arrow_back),
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Semantics(
                    header: true,
                    child: Text(
                      chord.title,
                      key: const ValueKey('reader-title'),
                      style: theme.textTheme.titleLarge?.copyWith(
                          fontFamily: AppFonts.display, fontWeight: FontWeight.w700),
                    ),
                  ),
                  if (artist != null && artist.isNotEmpty)
                    Text(artist,
                        style: theme.textTheme.bodySmall
                            ?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                  if (chord.capo != null && chord.capo! > 0)
                    Text('Capo: ${chord.capo}ª casa',
                        key: const ValueKey('reader_capo'),
                        style: theme.textTheme.bodySmall
                            ?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                ],
              ),
            ),
          ),
          if (canModifyPersonalChord)
            IconButton(
              tooltip: 'Editar Cifra',
              constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
              icon: const Icon(Icons.edit_outlined),
              onPressed: () async {
                // Editing is not reading: release the screen and stop scrolling.
                _pauseAutoScroll();
                final updated = await Navigator.of(context).push<SmartChord>(
                  MaterialPageRoute(
                    builder: (_) => SmartChordFormScreen(initialChord: chord),
                  ),
                );
                if (updated != null && mounted) {
                  ref.read(smartChordDetailNotifierProvider.notifier).updateLocalChord(updated);
                  ref.read(smartChordListNotifierProvider.notifier).upsertChord(updated);
                }
              },
            ),
          PopupMenuButton<String>(
            key: const ValueKey('reader-more-menu'),
            tooltip: 'Mais ações',
            constraints: const BoxConstraints(minWidth: 200),
            icon: const Icon(Icons.more_vert),
            onSelected: (value) {
              switch (value) {
                case 'pdf':
                  final semitones = detailState.semitones;
                  final preferFlats = resolvePreferFlats(chord.originalKey, semitones, chordSpelling);
                  _showPdfSheetPreview(
                    chord: chord,
                    semitones: semitones,
                    preferFlats: preferFlats,
                    currentKey: SmartChordParser.transposeKey(
                        chord.originalKey, semitones, preferFlats: preferFlats),
                    chordFont: chordFont,
                    lineSpacing: lineSpacing,
                  );
                case 'source':
                  _showSourceDialog(chord);
                case 'delete':
                  _confirmDelete(chord);
              }
            },
            itemBuilder: (_) => [
              const PopupMenuItem<String>(
                key: ValueKey('smart_chord_pdf_preview_button'),
                value: 'pdf',
                child: ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(Icons.picture_as_pdf_outlined),
                    title: Text('Exportar PDF')),
              ),
              if (chord.sourceUrl != null || chord.displayedKey != null || chord.capo != null)
                const PopupMenuItem<String>(
                  value: 'source',
                  child: ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(Icons.link),
                      title: Text('Origem da cifra')),
                ),
              if (canModifyPersonalChord)
                const PopupMenuItem<String>(
                  key: ValueKey('reader-delete'),
                  value: 'delete',
                  child: ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: Icon(Icons.delete_outline),
                      title: Text('Excluir Cifra')),
                ),
            ],
          ),
        ],
      ),
    );
  }

  void _showSourceDialog(SmartChord chord) {
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Origem da cifra'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (chord.sourceUrl != null) SelectableText(chord.sourceUrl!),
              if (chord.displayedKey != null) Text('Tom exibido na fonte: ${chord.displayedKey}'),
              if (chord.capo != null) Text('Capotraste: casa ${chord.capo}'),
            ],
          ),
        ),
        actions: [
          TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Fechar')),
        ],
      ),
    );
  }

  void _showKeySheet(String originalKey, String currentKey, int semitones) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) => Consumer(builder: (context, ref, _) {
        final current = ref.watch(smartChordDetailNotifierProvider).semitones;
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('Tom', style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 8),
              Text('Tom original $originalKey · atual $currentKey · ${current > 0 ? '+$current' : '$current'}',
                  key: const ValueKey('reader-key-info')),
              const SizedBox(height: 12),
              FilledButton.tonal(
                key: const ValueKey('reader-key-reset'),
                onPressed: current == 0
                    ? null
                    : () => ref.read(smartChordDetailNotifierProvider.notifier).resetTransposition(),
                child: const Text('Voltar ao tom original'),
              ),
            ]),
          ),
        );
      }),
    );
  }

  void _showSpeedSheet() {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) => ValueListenableBuilder<int>(
        valueListenable: _sheetTick,
        builder: (context, _, __) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('Velocidade da rolagem', style: Theme.of(context).textTheme.titleMedium),
              ReaderSpeedControl(
                speed: _speed,
                keyPrefix: 'reader-speed-control',
                onChanged: _setSpeed,
              ),
            ]),
          ),
        ),
      ),
    );
  }

  /// "Aa": size, spelling, font, annotations, line spacing and speed.
  void _showAaSheet(SmartChord chord, int lineSpacing) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (sheetContext) => Consumer(builder: (context, sheetRef, _) {
        final theme = Theme.of(context);
        final spelling = sheetRef.watch(chordSpellingProvider);
        final show = sheetRef.watch(showAnnotationsProvider);
        final font = sheetRef.watch(chordFontPreferenceProvider);
        final spacing = _lineSpacingOverride ??
            sheetRef.watch(chordLineSpacingPreferenceProvider) ??
            AuthUser.defaultChordLineSpacingPx;
        return ValueListenableBuilder<int>(
          valueListenable: _sheetTick,
          builder: (context, _, __) => SafeArea(
            child: SingleChildScrollView(
              key: const ValueKey('reader-aa-panel'),
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 20),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text('Leitura', style: theme.textTheme.titleMedium),
                const SizedBox(height: 8),
                Row(children: [
                  const Expanded(child: Text('Tamanho da letra')),
                  IconButton(
                    key: const ValueKey('reader-font-minus'),
                    tooltip: 'Diminuir fonte',
                    constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                    icon: const Icon(Icons.text_decrease),
                    onPressed: _fontSize <= 11 ? null : _decreaseFontSize,
                  ),
                  Text('${(_fontSize / 17 * 100).round()}%',
                      key: const ValueKey('reader-font-size-value')),
                  IconButton(
                    key: const ValueKey('reader-font-plus'),
                    tooltip: 'Aumentar fonte',
                    constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                    icon: const Icon(Icons.text_increase),
                    onPressed: _fontSize >= 24 ? null : _increaseFontSize,
                  ),
                ]),
                const SizedBox(height: 4),
                Text('Grafia dos acordes', style: theme.textTheme.labelLarge),
                const SizedBox(height: 4),
                Wrap(spacing: 8, runSpacing: 4, children: [
                  for (final option in ChordSpelling.values)
                    ChoiceChip(
                      key: ValueKey('reader-spelling-${option.name}'),
                      materialTapTargetSize: MaterialTapTargetSize.padded,
                      label: Text(option.label),
                      selected: option == spelling,
                      onSelected: (_) => sheetRef.read(chordSpellingProvider.notifier).select(option),
                    ),
                ]),
                const SizedBox(height: 12),
                Row(children: [
                  Text('Fonte', style: theme.textTheme.labelLarge),
                  if (_isSavingFont) ...[
                    const SizedBox(width: 8),
                    const SizedBox(width: 14, height: 14, child: CircularProgressIndicator(strokeWidth: 2)),
                  ],
                ]),
                const SizedBox(height: 4),
                Wrap(spacing: 8, runSpacing: 4, children: [
                  for (final option in ChordFontFamilyResolver.supportedFonts)
                    ChoiceChip(
                      key: ValueKey('reader-font-$option'),
                      materialTapTargetSize: MaterialTapTargetSize.padded,
                      label: Text(option == 'monospace' ? 'Padrão' : option),
                      selected: option == font,
                      onSelected: _isSavingFont ? null : (_) => _onSelectChordFont(option, font),
                    ),
                ]),
                if (hasAnnotations(chord.content))
                  SwitchListTile(
                    key: const ValueKey('reader-annotations-toggle'),
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Mostrar anotações'),
                    value: show,
                    onChanged: (value) => sheetRef.read(showAnnotationsProvider.notifier).set(value),
                  ),
                ListTile(
                  key: const ValueKey('reader-line-spacing'),
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Espaçamento entre linhas'),
                  trailing: Text('${spacing}px'),
                  onTap: () => _showLineSpacingSettings(spacing),
                ),
                const Divider(),
                Text('Velocidade da rolagem', style: theme.textTheme.labelLarge),
                ReaderSpeedControl(
                  speed: _speed,
                  keyPrefix: 'auto-scroll-speed',
                  onChanged: _setSpeed,
                ),
                if (_scrollStarted)
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      key: const ValueKey('auto-scroll-stop'),
                      onPressed: _stopAutoScroll,
                      child: const Text('Parar rolagem'),
                    ),
                  ),
              ]),
            ),
          ),
        );
      }),
    );
  }

  Widget _buildRenderedLine(
    String lineText,
    int semitones,
    ThemeData theme,
    ChordFontConfig fontConfig, {
    bool preferFlats = false,
    bool alignedLyrics = false,
    double spacingPx = AuthUser.defaultChordLineSpacingPxDouble,
  }) {
    if (SmartChordParser.progressionTokens(lineText) != null) {
      return MusicalProgressionLine(line: lineText, semitones: semitones, preferFlats: preferFlats, fontSize: _fontSize,
        fontFamily: fontConfig.fontFamily, fontFamilyFallback: fontConfig.fallback,
        onChordNeighbours: _rememberNeighbours,
        onChordTap: _openChordDiagram);
    }
    if (alignedLyrics && !SmartChordParser.parse(lineText).any(
        (line) => line.segments.any((segment) => segment.hasChord))) {
      return SingleChildScrollView(scrollDirection: Axis.horizontal,
        child: SelectableText(lineText, style: TextStyle(fontFamily: 'monospace',
          fontSize: _fontSize, height: 1.4)));
    }
    if (fontConfig.isMonospace) {
      return _buildMonospaceLine(
        lineText,
        semitones,
        theme,
        fontConfig.fontFamily,
        fontConfig.fallback,
        spacingPx,
        preferFlats,
      );
    } else {
      return _buildProportionalLine(
        lineText,
        semitones,
        theme,
        fontConfig.fontFamily,
        fontConfig.fallback,
        spacingPx,
        preferFlats,
      );
    }
  }

  Widget _buildMonospaceLine(
    String lineText,
    int semitones,
    ThemeData theme,
    String fontFamily,
    List<String> fontFamilyFallback,
    double spacingPx,
    bool preferFlats,
  ) => ChordLyricLine(line: lineText, semitones: semitones, preferFlats: preferFlats, fontSize: _fontSize,
      fontFamily: fontFamily, fontFamilyFallback: fontFamilyFallback, monospace: true, spacingPx: spacingPx,
      onChordNeighbours: _rememberNeighbours,
      onChordTap: _openChordDiagram);

  Widget _buildProportionalLine(
    String lineText,
    int semitones,
    ThemeData theme,
    String fontFamily,
    List<String> fontFamilyFallback,
    double spacingPx,
    bool preferFlats,
  ) => ChordLyricLine(line: lineText, semitones: semitones, preferFlats: preferFlats, fontSize: _fontSize,
      fontFamily: fontFamily, fontFamilyFallback: fontFamilyFallback, monospace: false, spacingPx: spacingPx,
      onChordNeighbours: _rememberNeighbours,
      onChordTap: _openChordDiagram);

  Widget _buildRepertoireLinkBanner(
    BuildContext context,
    ThemeData theme,
    SmartChordRepertoireLinkState linkState,
    String? ministryId,
    SmartChord chord, {
    required bool canManageRepertoireLinks,
  }) {
    if (ministryId == null || ministryId.isEmpty) {
      return const SizedBox.shrink();
    }

    if (!canManageRepertoireLinks && !linkState.isLinked) {
      return const SizedBox.shrink();
    }

    if (linkState.isLoading) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.3),
        child: const Row(
          children: [
            SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            SizedBox(width: 8),
            Expanded(child: Text('Verificando vínculo com o repertório...')),
          ],
        ),
      );
    }

    if (linkState.isPendingClassification && linkState.link?.song != null) {
      final songTitle = linkState.link?.songTitle ?? 'Música vinculada';
      final songId = linkState.link?.songId;
      final pendingReason = linkState.link?.pendingLink?.pendingReason;
      final reasonText = pendingReason == 'version_removed'
          ? 'A versão vinculada foi removida. Selecione qual versão usar em "$songTitle".'
          : 'Selecione qual versão de "$songTitle" esta cifra acompanha.';

      return Container(
        key: const ValueKey('smart_chord_pending_classification_banner'),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        decoration: BoxDecoration(
          color: theme.colorScheme.tertiaryContainer.withValues(alpha: 0.45),
          border: Border(
            bottom: BorderSide(
              color: theme.colorScheme.tertiary.withValues(alpha: 0.35),
            ),
          ),
        ),
        child: Row(
          children: [
            Icon(
              Icons.warning_amber_rounded,
              size: 20,
              color: theme.colorScheme.onTertiaryContainer,
            ),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    'Classificação de versão pendente: $songTitle',
                    style: theme.textTheme.bodySmall?.copyWith(
                      fontWeight: FontWeight.bold,
                      color: theme.colorScheme.onTertiaryContainer,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  Text(
                    reasonText,
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: theme.colorScheme.onTertiaryContainer,
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            TextButton.icon(
              key: const ValueKey('smart_chord_classify_version_button'),
              style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
              icon: const Icon(Icons.layers_outlined, size: 16),
              label: const Text('Classificar versão'),
              onPressed: () {
                SongLinkPickerModal.show(
                  context,
                  ministryId: ministryId,
                  chordId: chord.id,
                  chordTitle: chord.title,
                  currentLinkedSongId: songId,
                  currentLinkedVersionId: null,
                );
              },
            ),
            PopupMenuButton<String>(
              tooltip: 'Opções de vínculo',
              icon: const Icon(Icons.more_vert, size: 20),
              onSelected: (val) async {
                if (val == 'change') {
                  await SongLinkPickerModal.show(
                    context,
                    ministryId: ministryId,
                    chordId: chord.id,
                    chordTitle: chord.title,
                    currentLinkedSongId: songId,
                    currentLinkedVersionId: null,
                  );
                } else if (val == 'unlink') {
                  _confirmUnlink(ministryId, chord);
                }
              },
              itemBuilder: (_) => [
                const PopupMenuItem(
                  value: 'change',
                  child: Row(
                    children: [
                      Icon(Icons.swap_horiz, size: 18),
                      SizedBox(width: 8),
                      Text('Alterar música/versão'),
                    ],
                  ),
                ),
                const PopupMenuItem(
                  value: 'unlink',
                  child: Row(
                    children: [
                      Icon(Icons.link_off, size: 18),
                      SizedBox(width: 8),
                      Text('Desvincular'),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ),
      );
    }

    if (linkState.isLinked) {
      final songTitle = linkState.link?.songTitle ?? 'Música vinculada';
      final artistName = linkState.link?.artistName;
      final songId = linkState.link?.songId;
      final versionId = linkState.link?.versionId;
      final versionName = linkState.link?.linkedVersion?.name;
      final subtitleParts = <String>[
        if (versionName != null && versionName.isNotEmpty)
          'Versão: $versionName',
        if (artistName != null && artistName.isNotEmpty) artistName,
      ];

      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        decoration: BoxDecoration(
          color: theme.colorScheme.primaryContainer.withValues(alpha: 0.3),
          border: Border(
            bottom: BorderSide(
              color: theme.dividerColor.withValues(alpha: 0.2),
            ),
          ),
        ),
        child: Row(
          children: [
            Icon(Icons.link, size: 20, color: theme.colorScheme.primary),
            const SizedBox(width: 8),
            Expanded(
              child: InkWell(
                onTap: songId != null
                    ? () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => SongDetailView(
                              ministryId: ministryId,
                              songId: songId,
                              initialTitle: songTitle,
                              initialVersionId: versionId,
                            ),
                          ),
                        );
                      }
                    : null,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'Vinculada: $songTitle',
                      style: theme.textTheme.bodySmall?.copyWith(
                        fontWeight: FontWeight.bold,
                        color: theme.colorScheme.primary,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    if (subtitleParts.isNotEmpty)
                      Text(
                        subtitleParts.join(' • '),
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                  ],
                ),
              ),
            ),
            if (canManageRepertoireLinks)
              PopupMenuButton<String>(
                tooltip: 'Opções de vínculo',
                icon: const Icon(Icons.more_vert, size: 20),
                onSelected: (val) async {
                  if (val == 'change') {
                    await SongLinkPickerModal.show(
                      context,
                      ministryId: ministryId,
                      chordId: chord.id,
                      chordTitle: chord.title,
                      currentLinkedSongId: songId,
                      currentLinkedVersionId: versionId,
                    );
                  } else if (val == 'unlink') {
                    _confirmUnlink(ministryId, chord);
                  }
                },
                itemBuilder: (_) => [
                  const PopupMenuItem(
                    value: 'change',
                    child: Row(
                      children: [
                        Icon(Icons.swap_horiz, size: 18),
                        SizedBox(width: 8),
                        Text('Alterar música'),
                      ],
                    ),
                  ),
                  const PopupMenuItem(
                    value: 'unlink',
                    child: Row(
                      children: [
                        Icon(Icons.link_off, size: 18),
                        SizedBox(width: 8),
                        Text('Desvincular'),
                      ],
                    ),
                  ),
                ],
              ),
          ],
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      decoration: BoxDecoration(
        color: theme.colorScheme.surfaceContainerHighest.withValues(alpha: 0.25),
        border: Border(
          bottom: BorderSide(
            color: theme.dividerColor.withValues(alpha: 0.2),
          ),
        ),
      ),
      child: Row(
        children: [
          Icon(Icons.link_off, size: 18, color: theme.colorScheme.outline),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Não vinculada ao repertório ativo',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ),
          TextButton.icon(
            style: TextButton.styleFrom(visualDensity: VisualDensity.compact),
            icon: const Icon(Icons.add_link, size: 16),
            label: const Text('Vincular'),
            onPressed: () {
              SongLinkPickerModal.show(
                context,
                ministryId: ministryId,
                chordId: chord.id,
                chordTitle: chord.title,
              );
            },
          ),
        ],
      ),
    );
  }

  Future<void> _confirmUnlink(String ministryId, SmartChord chord) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) {
        return AlertDialog(
          title: const Text('Desvincular do Repertório'),
          content: const Text(
            'Deseja desvincular esta cifra do repertório deste ministério? A cifra continuará salva na sua conta pessoal.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              child: const Text('Desvincular'),
            ),
          ],
        );
      },
    );

    if (confirmed == true && mounted) {
      final success = await ref
          .read(smartChordRepertoireLinkNotifierProvider.notifier)
          .unlink(ministryId: ministryId, chordId: chord.id);
      if (success && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Vínculo removido com sucesso.')),
        );
      }
    }
  }

  List<List<String>> _paginateSheetLines(List<String> lines, int lineSpacing) {
    final maxUnitsPerPage = (34 - (lineSpacing ~/ 2)).clamp(18, 36);
    final pages = <List<String>>[];
    var currentPage = <String>[];
    var currentUnits = 0;

    for (int i = 0; i < lines.length; i++) {
      final line = lines[i];
      final isProg = SmartChordParser.progressionTokens(line) != null;
      final hasBracket = line.contains('[');
      int lineCost = (isProg || hasBracket) ? 2 : 1;

      String? pairedNextLine;
      if (isProg && i + 1 < lines.length) {
        final nextLine = lines[i + 1];
        if (nextLine.trim().isNotEmpty &&
            SmartChordParser.progressionTokens(nextLine) == null &&
            !nextLine.contains('[')) {
          pairedNextLine = nextLine;
          lineCost = 2;
        }
      }

      if (currentPage.isNotEmpty &&
          currentUnits + lineCost > maxUnitsPerPage) {
        pages.add(currentPage);
        currentPage = <String>[];
        currentUnits = 0;
      }

      currentPage.add(line);
      if (pairedNextLine != null) {
        currentPage.add(pairedNextLine);
        i++;
      }
      currentUnits += lineCost;
    }

    if (currentPage.isNotEmpty || pages.isEmpty) {
      pages.add(currentPage);
    }
    return pages;
  }

  Future<void> _showPdfSheetPreview({
    required SmartChord chord,
    required int semitones,
    required bool preferFlats,
    required String currentKey,
    required String chordFont,
    required int lineSpacing,
  }) async {
    _pauseAutoScroll();
    final userId = _boundUserId ?? '';
    final prefs = ref.read(preferencesStorageProvider);
    final exporter = ref.read(smartChordPdfExporterProvider);
    final savedMarkerText =
        userId.isNotEmpty ? (prefs.getUserPdfMarkerText(userId) ?? '') : '';
    final savedMarkerEnabled = userId.isNotEmpty
        ? (prefs.getUserPdfMarkerEnabled(userId) ||
            savedMarkerText.trim().isNotEmpty)
        : false;

    // The PDF follows the reading preference: hidden annotations stay out of the sheet.
    final shownChord = ref.read(showAnnotationsProvider)
        ? chord
        : chord.copyWith(content: withoutAnnotations(chord.content));
    final rawLines = shownChord.content
        .replaceAll('\r\n', '\n')
        .replaceAll('\r', '\n')
        .split('\n');
    final pages = _paginateSheetLines(rawLines, lineSpacing);
    final fontConfig = ChordFontFamilyResolver.resolve(chordFont);

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _SmartChordPdfPreviewSheet(
        chord: shownChord,
        semitones: semitones,
        preferFlats: preferFlats,
        currentKey: currentKey,
        chordFont: chordFont,
        fontSizePt: (_fontSize * 0.65).clamp(7.0, 16.0),
        lineSpacing: lineSpacing,
        rawLines: rawLines,
        pages: pages,
        exporter: exporter,
        initialMarkerText: savedMarkerText,
        initialMarkerEnabled: savedMarkerEnabled,
        onPersistMarkerEnabled: userId.isEmpty
            ? null
            : (val) => prefs.setUserPdfMarkerEnabled(userId, val),
        onPersistMarkerText: userId.isEmpty
            ? null
            : (val) => prefs.setUserPdfMarkerText(userId, val),
        buildRenderedLine: (line, alignedLyrics) => _buildRenderedLine(
          line,
          semitones,
          Theme.of(context),
          fontConfig,
          preferFlats: preferFlats,
          spacingPx: lineSpacing.toDouble(),
          alignedLyrics: alignedLyrics,
        ),
      ),
    );
  }
}

class _SmartChordPdfPreviewSheet extends StatefulWidget {
  final SmartChord chord;
  final int semitones;
  final bool preferFlats;
  final String currentKey;
  final String chordFont;
  final double fontSizePt;
  final int lineSpacing;
  final List<String> rawLines;
  final List<List<String>> pages;
  final SmartChordPdfExporter exporter;
  final String initialMarkerText;
  final bool initialMarkerEnabled;
  final Future<void> Function(bool)? onPersistMarkerEnabled;
  final Future<void> Function(String?)? onPersistMarkerText;
  final Widget Function(String line, bool alignedLyrics) buildRenderedLine;

  const _SmartChordPdfPreviewSheet({
    required this.chord,
    required this.semitones,
    required this.preferFlats,
    required this.currentKey,
    required this.chordFont,
    required this.fontSizePt,
    required this.lineSpacing,
    required this.rawLines,
    required this.pages,
    required this.exporter,
    required this.initialMarkerText,
    required this.initialMarkerEnabled,
    required this.onPersistMarkerEnabled,
    required this.onPersistMarkerText,
    required this.buildRenderedLine,
  });

  @override
  State<_SmartChordPdfPreviewSheet> createState() =>
      _SmartChordPdfPreviewSheetState();
}

class _SmartChordPdfPreviewSheetState extends State<_SmartChordPdfPreviewSheet> {
  late final TextEditingController _markerController;
  late bool _markerEnabled;
  int _pageIndex = 0;
  bool _isExporting = false;

  /// The pages of the real PDF (the file that is shared and printed), drawn by the platform;
  /// null while it is being drawn or when the platform cannot (then the widget sheet is shown).
  List<Uint8List>? _renderedPages;
  int _renderSeq = 0;

  @override
  void initState() {
    super.initState();
    _markerController = TextEditingController(text: widget.initialMarkerText);
    _markerEnabled = widget.initialMarkerEnabled;
    _renderPreview();
  }

  Uint8List _buildPdfBytes() => SmartChordPdfBuilder.build(
        SmartChordPdfDocumentOptions(
          chord: widget.chord,
          semitones: widget.semitones,
          preferFlats: widget.preferFlats,
          currentKey: widget.currentKey,
          chordFont: widget.chordFont,
          fontSizePt: widget.fontSizePt,
          lineSpacingPx: widget.lineSpacing,
          markerEnabled: _markerEnabled,
          markerText: _markerController.text.trim(),
        ),
      );

  /// Draws the PDF that would be shared right now; a result that arrives after a newer request is dropped.
  Future<void> _renderPreview() async {
    final seq = ++_renderSeq;
    final pages = await widget.exporter.renderPdfPages(bytes: _buildPdfBytes());
    if (!mounted || seq != _renderSeq) return;
    setState(() {
      _renderedPages = pages;
      if (pages != null) _pageIndex = _pageIndex.clamp(0, pages.length - 1);
    });
  }

  @override
  void dispose() {
    _markerController.dispose();
    super.dispose();
  }

  Future<void> _exportPdf({required bool printMode}) async {
    if (_isExporting) return;
    setState(() => _isExporting = true);
    try {
      final bytes = _buildPdfBytes();
      final fileName =
          SmartChordPdfExporter.buildPdfFileName(widget.chord.title);
      if (printMode) {
        await widget.exporter.printPdf(
          bytes: bytes,
          jobName: '${widget.chord.title} (${widget.currentKey})',
        );
      } else {
        await widget.exporter.sharePdf(
          bytes: bytes,
          fileName: fileName,
          title: '${widget.chord.title} - Tom ${widget.currentKey}',
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              printMode
                  ? 'Não foi possível iniciar a impressão do PDF neste dispositivo.'
                  : 'Não foi possível exportar/compartilhar o arquivo PDF.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isExporting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final pages = widget.pages;
    final rendered = _renderedPages;
    final pageCount = rendered?.length ?? pages.length;
    final safePageIndex = _pageIndex.clamp(0, pageCount - 1);
    // The widget pages only matter for the fallback sheet; the real PDF has its own page count.
    final activePageLines = rendered == null ? pages[safePageIndex] : const <String>[];
    final markerText = _markerController.text.trim();

    final pageWidgets = <Widget>[];
    for (int i = 0; i < activePageLines.length; i++) {
      final line = activePageLines[i];
      pageWidgets.add(
        widget.buildRenderedLine(
          line,
          i > 0 && SmartChordParser.progressionTokens(activePageLines[i - 1]) != null,
        ),
      );
      pageWidgets.add(SizedBox(height: widget.lineSpacing.toDouble()));
    }

    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
            child: Row(
              children: [
                Icon(
                  Icons.picture_as_pdf_outlined,
                  color: theme.colorScheme.primary,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Visualização de Folha / PDF',
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Fechar visualização',
                  icon: const Icon(Icons.close),
                  onPressed: () => Navigator.of(context).pop(),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton.icon(
                  key: const ValueKey('pdf_share_button'),
                  onPressed: _isExporting ? null : () => _exportPdf(printMode: false),
                  icon: _isExporting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.ios_share_rounded, size: 16),
                  label: const Text('Compartilhar PDF'),
                ),
                OutlinedButton.icon(
                  key: const ValueKey('pdf_print_button'),
                  onPressed: _isExporting ? null : () => _exportPdf(printMode: true),
                  icon: const Icon(Icons.print_outlined, size: 16),
                  label: const Text('Imprimir PDF'),
                ),
                TextButton.icon(
                  key: const ValueKey('pdf_copy_sheet_button'),
                  onPressed: () async {
                    final buffer = StringBuffer();
                    if (_markerEnabled && markerText.isNotEmpty) {
                      buffer.writeln('[$markerText]');
                    }
                    buffer.writeln(widget.chord.title);
                    if (widget.chord.artistName != null &&
                        widget.chord.artistName!.trim().isNotEmpty) {
                      buffer.writeln(widget.chord.artistName!.trim());
                    }
                    buffer.writeln('Tom: ${widget.currentKey}');
                    if (widget.chord.capo != null && widget.chord.capo! > 0) {
                      buffer.writeln('Capo: ${widget.chord.capo}ª casa');
                    }
                    buffer.writeln('');
                    for (final l in widget.rawLines) {
                      final rendered =
                          SmartChordParser.renderLine(l, widget.semitones, preferFlats: widget.preferFlats);
                      if (rendered.hasChords) {
                        buffer.writeln(rendered.chordLine);
                      }
                      buffer.writeln(rendered.lyricsLine);
                    }
                    await Clipboard.setData(
                      ClipboardData(text: buffer.toString()),
                    );
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text(
                            'Folha copiada para a área de transferência.',
                          ),
                        ),
                      );
                    }
                  },
                  icon: const Icon(Icons.copy, size: 16),
                  label: const Text('Copiar folha'),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 8,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Switch(
                      key: const ValueKey('pdf_marker_toggle'),
                      value: _markerEnabled,
                      onChanged: (val) {
                        setState(() => _markerEnabled = val);
                        widget.onPersistMarkerEnabled?.call(val);
                        _renderPreview();
                      },
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        key: const ValueKey('pdf_marker_input'),
                        controller: _markerController,
                        maxLength: 40,
                        decoration: const InputDecoration(
                          labelText: 'Marcador no topo da 1ª página',
                          hintText: 'Ex: Culto de Domingo / Ensaio',
                          isDense: true,
                          counterText: '',
                          border: OutlineInputBorder(),
                        ),
                        onChanged: (val) {
                          final trimmed = val.trim();
                          setState(() {
                            if (trimmed.isNotEmpty && !_markerEnabled) {
                              _markerEnabled = true;
                            }
                          });
                          _renderPreview();
                          widget.onPersistMarkerText
                              ?.call(trimmed.isEmpty ? null : trimmed);
                          if (trimmed.isNotEmpty) {
                            widget.onPersistMarkerEnabled?.call(true);
                          }
                        },
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    IconButton(
                      key: const ValueKey('pdf_prev_page_button'),
                      tooltip: 'Página anterior',
                      onPressed: safePageIndex > 0
                          ? () => setState(() => _pageIndex--)
                          : null,
                      icon: const Icon(Icons.chevron_left),
                    ),
                    Text(
                      'Página ${safePageIndex + 1} de $pageCount',
                      key: const ValueKey('pdf_page_indicator'),
                      style: theme.textTheme.labelLarge?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    IconButton(
                      key: const ValueKey('pdf_next_page_button'),
                      tooltip: 'Próxima página',
                      onPressed: safePageIndex < pageCount - 1
                          ? () => setState(() => _pageIndex++)
                          : null,
                      icon: const Icon(Icons.chevron_right),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: rendered != null
                ? SingleChildScrollView(
                    padding: const EdgeInsets.all(16),
                    child: DecoratedBox(
                      key: ValueKey('pdf_rendered_page_${safePageIndex + 1}'),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        border: Border.all(
                          color: theme.dividerColor.withValues(alpha: 0.4),
                        ),
                      ),
                      child: Image.memory(
                        rendered[safePageIndex],
                        fit: BoxFit.fitWidth,
                        gaplessPlayback: true,
                        errorBuilder: (_, __, ___) => const SizedBox(height: 240),
                      ),
                    ),
                  )
                : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Container(
                key: ValueKey('pdf_sheet_page_${safePageIndex + 1}'),
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: theme.colorScheme.surface,
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(
                    color: theme.dividerColor.withValues(alpha: 0.4),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (safePageIndex == 0) ...[
                      if (_markerEnabled && markerText.isNotEmpty)
                        Align(
                          alignment: Alignment.centerRight,
                          child: Container(
                            key: const ValueKey('pdf_top_marker_badge'),
                            margin: const EdgeInsets.only(bottom: 8),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: theme.colorScheme.primaryContainer,
                              borderRadius: BorderRadius.circular(6),
                            ),
                            child: Text(
                              markerText,
                              style: theme.textTheme.labelMedium?.copyWith(
                                fontWeight: FontWeight.bold,
                                color: theme.colorScheme.onPrimaryContainer,
                              ),
                            ),
                          ),
                        ),
                      Text(
                        widget.chord.title,
                        style: theme.textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      if (widget.chord.artistName != null &&
                          widget.chord.artistName!.trim().isNotEmpty)
                        Text(
                          widget.chord.artistName!.trim(),
                          style: theme.textTheme.bodyMedium?.copyWith(
                            color: theme.colorScheme.onSurfaceVariant,
                          ),
                        ),
                      const SizedBox(height: 4),
                      Wrap(
                        spacing: 12,
                        children: [
                          Text(
                            'Tom: ${widget.currentKey}',
                            style: theme.textTheme.labelMedium?.copyWith(
                              fontWeight: FontWeight.bold,
                              color: theme.colorScheme.primary,
                            ),
                          ),
                          if (widget.chord.capo != null &&
                              widget.chord.capo! > 0)
                            Text(
                              'Capo: ${widget.chord.capo}ª casa',
                              style: theme.textTheme.labelMedium,
                            ),
                        ],
                      ),
                      const Divider(height: 20),
                    ],
                    ...pageWidgets,
                    const SizedBox(height: 16),
                    Align(
                      alignment: Alignment.centerRight,
                      child: Text(
                        'Página ${safePageIndex + 1} / ${pages.length}',
                        style: theme.textTheme.labelSmall?.copyWith(
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
