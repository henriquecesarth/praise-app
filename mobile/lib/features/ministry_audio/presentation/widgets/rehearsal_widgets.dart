import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../app/providers.dart';
import '../../../../app/theme/app_theme.dart';
import '../../../../core/errors/app_failure.dart';
import '../../domain/ministry_audio_models.dart';
import '../controllers/ministry_audio_playback_controller.dart';
import '../views/ministry_audio_mixer_screen.dart' show ministryAudioErrorText;

const _stemNames = <MinistryStemId, String>{
  MinistryStemId.vocals: 'Voz',
  MinistryStemId.drums: 'Bateria',
  MinistryStemId.bass: 'Baixo',
  MinistryStemId.guitar: 'Guitarra',
  MinistryStemId.piano: 'Piano',
  MinistryStemId.other: 'Outros',
};

/// Studio instrument colour by track name; other names cycle through the same palette.
final _instruments = <(RegExp, Color)>[
  (RegExp('voz|vocal|coro|back', caseSensitive: false), StudioColors.vocals),
  (RegExp('bateria|drum|percu', caseSensitive: false), StudioColors.drums),
  (RegExp('baixo|bass', caseSensitive: false), StudioColors.bass),
  (RegExp('viol[aã]o|acoustic', caseSensitive: false), StudioColors.acousticGuitar),
  (RegExp('guitar', caseSensitive: false), StudioColors.electricGuitar),
  (RegExp('tecl|piano|key|pad', caseSensitive: false), StudioColors.keys),
  (RegExp('click|metr[oô]nomo', caseSensitive: false), StudioColors.click),
  (RegExp('guia|guide', caseSensitive: false), StudioColors.guide),
];

Color _trackColor(String name, int index) {
  for (final (pattern, color) in _instruments) {
    if (pattern.hasMatch(name)) return color;
  }
  return StudioColors.instrumentCycle[index % StudioColors.instrumentCycle.length];
}

String _trackName(MinistryAudioChannelInfo track) =>
    track.name ?? _stemNames[track.id] ?? track.id.name;

String _clock(int frames, int sampleRate) {
  if (sampleRate <= 0) return '0:00';
  final seconds = frames ~/ sampleRate;
  return '${seconds ~/ 60}:${(seconds % 60).toString().padLeft(2, '0')}';
}

bool _silent(MinistryAudioPlaybackState state, int index) =>
    state.muted[index] ||
    (state.solo.contains(true) && !state.solo[index]) ||
    state.gains[index] == 0;

String _summary(MinistryAudioPlaybackState state) {
  final total = '${state.channels.length} faixas';
  final silent = [
    for (final track in state.channels)
      if (_silent(state, track.id.index)) _trackName(track).toLowerCase(),
  ];
  if (silent.isEmpty) return total;
  if (silent.length > 3) return '$total · ${silent.length} sem som';
  final names = silent.length == 1
      ? silent.single
      : '${silent.sublist(0, silent.length - 1).join(', ')} e ${silent.last}';
  return '$total · $names sem som';
}

bool _hasTracks(MinistryAudioPlaybackPhase phase) =>
    phase != MinistryAudioPlaybackPhase.idle &&
    phase != MinistryAudioPlaybackPhase.loading &&
    phase != MinistryAudioPlaybackPhase.error;

ThemeData _studioTheme(BuildContext context) {
  final base = Theme.of(context);
  return base.copyWith(
    colorScheme: const ColorScheme.dark(
      primary: StudioColors.accent,
      onPrimary: StudioColors.background,
      surface: StudioColors.background,
      onSurface: StudioColors.text,
      onSurfaceVariant: StudioColors.textSecondary,
    ),
    textTheme: base.textTheme.apply(bodyColor: StudioColors.text, displayColor: StudioColors.text),
    iconTheme: const IconThemeData(color: StudioColors.text),
    sliderTheme: base.sliderTheme.copyWith(
      inactiveTrackColor: StudioColors.rail,
      activeTrackColor: StudioColors.accent,
      thumbColor: StudioColors.accent,
    ),
  );
}

Future<void> _run(BuildContext context, Future<void> Function() action) async {
  try {
    await action();
  } on AppFailure catch (failure) {
    if (!context.mounted) return;
    ScaffoldMessenger.maybeOf(context)
        ?.showSnackBar(SnackBar(content: Text(ministryAudioErrorText(failure.code))));
  }
}

/// Play, pause, resume or, after the end, open again.
class _PlayButton extends ConsumerWidget {
  const _PlayButton({super.key, required this.onReopen, required this.size});

  final VoidCallback onReopen;
  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final phase = ref.watch(ministryAudioPlaybackControllerProvider.select((s) => s.phase));
    final controller = ref.read(ministryAudioPlaybackControllerProvider.notifier);
    final playing = phase == MinistryAudioPlaybackPhase.playing ||
        phase == MinistryAudioPlaybackPhase.buffering;
    final VoidCallback? action = switch (phase) {
      MinistryAudioPlaybackPhase.playing ||
      MinistryAudioPlaybackPhase.buffering =>
        () => _run(context, controller.pause),
      MinistryAudioPlaybackPhase.paused => () => _run(context, controller.resume),
      MinistryAudioPlaybackPhase.ready => () => _run(context, controller.play),
      MinistryAudioPlaybackPhase.completed || MinistryAudioPlaybackPhase.error => onReopen,
      _ => null,
    };
    return IconButton.filled(
      tooltip: playing ? 'Pausar' : 'Tocar',
      constraints: BoxConstraints(minWidth: size, minHeight: size),
      onPressed: action,
      icon: Icon(playing ? Icons.pause : Icons.play_arrow),
    );
  }
}

/// The dark sheet over the chord sheet. Closing it only hides the controls.
class RehearsalSheet extends ConsumerStatefulWidget {
  const RehearsalSheet({
    super.key,
    required this.title,
    required this.onReopen,
    required this.onFullscreen,
    required this.onEnd,
  });

  final String title;
  final VoidCallback onReopen;
  final VoidCallback onFullscreen;
  final VoidCallback onEnd;

  @override
  ConsumerState<RehearsalSheet> createState() => _RehearsalSheetState();
}

class _RehearsalSheetState extends ConsumerState<RehearsalSheet> {
  double? _drag;

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(ministryAudioPlaybackControllerProvider);
    final controller = ref.read(ministryAudioPlaybackControllerProvider.notifier);
    final progress = state.durationFrames <= 0
        ? 0.0
        : (state.positionFrames / state.durationFrames).clamp(0.0, 1.0);
    return Theme(
      data: _studioTheme(context),
      child: Builder(
        builder: (context) => Material(
          color: StudioColors.background,
          borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
          clipBehavior: Clip.antiAlias,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.82),
            child: ListView(
              key: const ValueKey('rehearsal_sheet'),
              shrinkWrap: true,
              padding: const EdgeInsets.fromLTRB(24, 16, 24, 16),
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Faixas', style: Theme.of(context).textTheme.titleLarge),
                          Text(widget.title,
                              style: const TextStyle(color: StudioColors.textSecondary)),
                        ],
                      ),
                    ),
                    TextButton(
                      key: const ValueKey('rehearsal_fullscreen'),
                      onPressed: widget.onFullscreen,
                      child: const Text('Tela cheia'),
                    ),
                    IconButton(
                      key: const ValueKey('rehearsal_minimize'),
                      tooltip: 'Minimizar e voltar para a cifra',
                      onPressed: () => Navigator.of(context).pop(),
                      icon: const Icon(Icons.keyboard_arrow_down),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                if (state.phase == MinistryAudioPlaybackPhase.error) ...[
                  Text(ministryAudioErrorText(state.errorCode),
                      key: const ValueKey('rehearsal_error')),
                  TextButton(onPressed: widget.onReopen, child: const Text('Tentar novamente')),
                ] else if (!_hasTracks(state.phase)) ...[
                  const Center(child: CircularProgressIndicator()),
                  const SizedBox(height: 8),
                  const Center(child: Text('Carregando as faixas…')),
                ] else ...[
                  Material(
                    color: StudioColors.surface,
                    borderRadius: BorderRadius.circular(18),
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: Column(
                        children: [
                          _PlayButton(
                              key: const ValueKey('rehearsal_play'),
                              onReopen: widget.onReopen,
                              size: 56),
                          Slider(
                            key: const ValueKey('rehearsal_progress'),
                            value: _drag ?? progress,
                            onChanged: (value) => setState(() => _drag = value),
                            onChangeEnd: (value) {
                              setState(() => _drag = null);
                              _run(context,
                                  () => controller.seek((value * state.durationFrames).round()));
                            },
                            semanticFormatterCallback: (v) => 'Posição ${(v * 100).round()}%',
                          ),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(_clock(state.positionFrames, state.sampleRate)),
                              Text(_clock(state.durationFrames, state.sampleRate)),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  for (final (index, track) in state.channels.indexed)
                    _TrackRow(track: track, position: index),
                ],
                TextButton(
                  key: const ValueKey('rehearsal_end'),
                  onPressed: widget.onEnd,
                  child: const Text('Encerrar ensaio'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _TrackRow extends ConsumerWidget {
  const _TrackRow({required this.track, required this.position});

  final MinistryAudioChannelInfo track;
  final int position;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final index = track.id.index;
    final (gain, muted, solo, silent) = ref.watch(ministryAudioPlaybackControllerProvider
        .select((s) => (s.gains[index], s.muted[index], s.solo[index], _silent(s, index))));
    final controller = ref.read(ministryAudioPlaybackControllerProvider.notifier);
    final name = _trackName(track);
    final color = _trackColor(name, position);
    Widget toggle(String key, String letter, String tooltip, bool on, VoidCallback action) =>
        Padding(
          padding: const EdgeInsets.only(left: 6),
          child: IconButton(
            key: ValueKey(key),
            tooltip: tooltip,
            isSelected: on,
            style: IconButton.styleFrom(
              backgroundColor: on ? StudioColors.accent : StudioColors.control,
              foregroundColor: on ? StudioColors.background : StudioColors.text,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
            ),
            constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
            onPressed: action,
            icon: Text(letter, style: const TextStyle(fontWeight: FontWeight.bold)),
          ),
        );
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Material(
        color: StudioColors.trackRow,
        borderRadius: BorderRadius.circular(14),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          child: Row(
            children: [
              Opacity(
                opacity: silent ? 0.5 : 1,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                        width: 10,
                        height: 10,
                        decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
                    const SizedBox(width: 8),
                    SizedBox(
                      width: 72,
                      child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: Slider(
                  key: ValueKey('rehearsal_gain_${track.id.name}'),
                  value: gain,
                  activeColor: silent ? color.withValues(alpha: 0.5) : color,
                  thumbColor: color,
                  semanticFormatterCallback: (v) => 'Volume $name ${(v * 100).round()}%',
                  onChanged: (v) => _run(context, () => controller.setTrackGain(track.id, v)),
                ),
              ),
              toggle('rehearsal_mute_${track.id.name}', 'M', 'Mudo $name', muted,
                  () => _run(context, () => controller.setTrackMuted(track.id, !muted))),
              toggle('rehearsal_solo_${track.id.name}', 'S', 'Solo $name', solo,
                  () => _run(context, () => controller.setTrackSolo(track.id, !solo))),
            ],
          ),
        ),
      ),
    );
  }
}

/// The minimal bar left over the chord sheet once the sheet is closed.
class RehearsalMiniBar extends ConsumerWidget {
  const RehearsalMiniBar({
    super.key,
    required this.title,
    required this.onReopen,
    required this.onExpand,
  });

  final String title;
  final VoidCallback onReopen;
  final VoidCallback onExpand;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(ministryAudioPlaybackControllerProvider);
    final ready = _hasTracks(state.phase);
    final progress = state.durationFrames <= 0
        ? 0.0
        : (state.positionFrames / state.durationFrames).clamp(0.0, 1.0);
    return Theme(
      data: _studioTheme(context),
      child: Material(
        key: const ValueKey('rehearsal_mini'),
        color: StudioColors.background,
        elevation: 8,
        borderRadius: BorderRadius.circular(18),
        clipBehavior: Clip.antiAlias,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.all(10),
              child: Row(
                children: [
                  _PlayButton(
                      key: const ValueKey('rehearsal_mini_play'), onReopen: onReopen, size: 44),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          ready
                              ? '${_clock(state.positionFrames, state.sampleRate)} / ${_clock(state.durationFrames, state.sampleRate)}'
                              : title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        Text(
                          ready
                              ? _summary(state)
                              : state.phase == MinistryAudioPlaybackPhase.error
                                  ? 'Falha na reprodução'
                                  : 'Carregando as faixas…',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                              color: StudioColors.textSecondary, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                  TextButton(
                    key: const ValueKey('rehearsal_expand'),
                    onPressed: onExpand,
                    child: const Text('Faixas ↑'),
                  ),
                ],
              ),
            ),
            LinearProgressIndicator(
              value: progress,
              minHeight: 3,
              backgroundColor: StudioColors.rail,
              color: StudioColors.accent,
            ),
          ],
        ),
      ),
    );
  }
}
