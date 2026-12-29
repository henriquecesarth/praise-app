import 'package:flutter/material.dart';

/// State of the automatic scrolling as the bar shows it.
enum ReaderScrollState { stopped, playing, paused }

/// Floating reading bar: key, play, speed (only while playing or paused), "Aa"
/// and full screen. It steps aside while the cifra scrolls (see
/// `ReaderBarVisibility`) but is never removed from the screen reader.
class ReaderFloatingBar extends StatelessWidget {
  final bool hidden;
  final String keyLabel;
  final ReaderScrollState scrollState;
  final String speedLabel;
  final bool fullscreen;
  final VoidCallback onTransposeDown;
  final VoidCallback onTransposeUp;
  final VoidCallback onKeyTap;
  final VoidCallback onTogglePlay;
  final VoidCallback onSpeedTap;
  final VoidCallback onAa;
  final VoidCallback onFullscreen;

  const ReaderFloatingBar({
    super.key,
    required this.hidden,
    required this.keyLabel,
    required this.scrollState,
    required this.speedLabel,
    required this.fullscreen,
    required this.onTransposeDown,
    required this.onTransposeUp,
    required this.onKeyTap,
    required this.onTogglePlay,
    required this.onSpeedTap,
    required this.onAa,
    required this.onFullscreen,
  });

  /// Height the lyric keeps free at its end so the bar never covers the last line.
  static const double clearance = 96;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    const target = BoxConstraints(minWidth: 44, minHeight: 44);
    final playing = scrollState == ReaderScrollState.playing;
    final bar = Material(
      key: const ValueKey('reader-floating-bar'),
      elevation: 6,
      color: scheme.surfaceContainerHigh,
      borderRadius: BorderRadius.circular(32),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 6),
        // Narrow screens (or a large system font) scale the bar down instead of overflowing.
        child: FittedBox(fit: BoxFit.scaleDown, child: Row(mainAxisSize: MainAxisSize.min, children: [
          IconButton(
            key: const ValueKey('reader-transpose-down'),
            tooltip: 'Meio tom abaixo (-1)',
            constraints: target,
            padding: EdgeInsets.zero,
            icon: const Icon(Icons.remove),
            onPressed: onTransposeDown,
          ),
          Semantics(
            button: true,
            label: '$keyLabel, tom atual',
            onTap: onKeyTap,
            excludeSemantics: true,
            child: InkWell(
              key: const ValueKey('reader-key-chip'),
              borderRadius: BorderRadius.circular(20),
              onTap: onKeyTap,
              child: ConstrainedBox(
                constraints: const BoxConstraints(minWidth: 44, minHeight: 44),
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6),
                    child: Text(keyLabel,
                        style: theme.textTheme.titleSmall?.copyWith(
                            fontWeight: FontWeight.w800,
                            color: scheme.primary)),
                  ),
                ),
              ),
            ),
          ),
          IconButton(
            key: const ValueKey('reader-transpose-up'),
            tooltip: 'Meio tom acima (+1)',
            constraints: target,
            padding: EdgeInsets.zero,
            icon: const Icon(Icons.add),
            onPressed: onTransposeUp,
          ),
          IconButton.filled(
            key: const ValueKey('smart_chord_autoscroll_toggle_button'),
            tooltip: playing
                ? 'Pausar rolagem'
                : scrollState == ReaderScrollState.paused
                    ? 'Retomar rolagem'
                    : 'Rolagem automática',
            constraints: target,
            icon: Icon(playing ? Icons.pause_rounded : Icons.play_arrow_rounded),
            onPressed: onTogglePlay,
          ),
          if (scrollState != ReaderScrollState.stopped)
            Semantics(
              button: true,
              label: 'Velocidade $speedLabel',
              onTap: onSpeedTap,
              excludeSemantics: true,
              child: InkWell(
                key: const ValueKey('reader-speed'),
                borderRadius: BorderRadius.circular(20),
                onTap: onSpeedTap,
                child: ConstrainedBox(
                  constraints:
                      const BoxConstraints(minWidth: 48, minHeight: 44),
                  child: Center(
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      child: Text(speedLabel,
                          style: theme.textTheme.labelLarge
                              ?.copyWith(fontWeight: FontWeight.w700)),
                    ),
                  ),
                ),
              ),
            ),
          IconButton(
            key: const ValueKey('reader-aa'),
            tooltip: 'Aa: aparência e leitura',
            constraints: target,
            padding: EdgeInsets.zero,
            icon: const Icon(Icons.text_fields_rounded),
            onPressed: onAa,
          ),
          IconButton(
            key: const ValueKey('smart_chord_fullscreen_button'),
            tooltip: fullscreen ? 'Sair da tela cheia' : 'Tela cheia',
            constraints: target,
            padding: EdgeInsets.zero,
            icon: Icon(fullscreen
                ? Icons.fullscreen_exit_rounded
                : Icons.fullscreen_rounded),
            onPressed: onFullscreen,
          ),
        ])),
      ),
    );
    return AnimatedSlide(
      duration: const Duration(milliseconds: 200),
      curve: Curves.easeOut,
      offset: hidden ? const Offset(0, 1.6) : Offset.zero,
      child: AnimatedOpacity(
        duration: const Duration(milliseconds: 200),
        opacity: hidden ? 0 : 1,
        child: IgnorePointer(
          ignoring: hidden,
          child: ExcludeSemantics(
            excluding: hidden,
            child: Semantics(
              container: true,
              explicitChildNodes: true,
              label: 'Ferramentas de leitura',
              child: bar,
            ),
          ),
        ),
      ),
    );
  }
}
