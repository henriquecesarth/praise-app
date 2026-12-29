import 'package:flutter/material.dart';
import '../../domain/reader_scroll_speed.dart';

/// Auto-scroll speed: value, slider (0,25x to 3x in steps of 0,05), − and +,
/// and presets. Same control as the web reader; used in the Aa sheet and in
/// the bar's speed panel.
class ReaderSpeedControl extends StatelessWidget {
  final double speed;
  final ValueChanged<double> onChanged;
  final String keyPrefix;

  const ReaderSpeedControl({
    super.key,
    required this.speed,
    required this.onChanged,
    this.keyPrefix = 'reader-speed-control',
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final value = clampReaderSpeed(speed);
    final label = formatReaderSpeed(value);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(children: [
          IconButton(
            key: ValueKey('$keyPrefix-minus'),
            tooltip: 'Diminuir velocidade',
            constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
            icon: const Icon(Icons.remove),
            onPressed: value <= readerSpeedMin
                ? null
                : () => onChanged(stepReaderSpeed(value, -1)),
          ),
          Expanded(
            child: Semantics(
              liveRegion: true,
              child: Text(label,
                  key: ValueKey('$keyPrefix-value'),
                  textAlign: TextAlign.center,
                  style: theme.textTheme.titleMedium
                      ?.copyWith(fontWeight: FontWeight.w700)),
            ),
          ),
          IconButton(
            key: ValueKey('$keyPrefix-plus'),
            tooltip: 'Aumentar velocidade',
            constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
            icon: const Icon(Icons.add),
            onPressed: value >= readerSpeedMax
                ? null
                : () => onChanged(stepReaderSpeed(value, 1)),
          ),
        ]),
        Slider(
          key: ValueKey('$keyPrefix-slider'),
          min: readerSpeedMin,
          max: readerSpeedMax,
          divisions: 55,
          value: value,
          label: label,
          semanticFormatterCallback: (v) => 'Velocidade ${formatReaderSpeed(v)}',
          onChanged: (v) => onChanged(clampReaderSpeed(v)),
        ),
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 8,
          runSpacing: 4,
          children: [
            for (final preset in readerSpeedPresets)
              ChoiceChip(
                key: ValueKey('$keyPrefix-preset-$preset'),
                materialTapTargetSize: MaterialTapTargetSize.padded,
                label: Text(formatReaderSpeed(preset)),
                selected: (value - preset).abs() < 0.001,
                onSelected: (_) => onChanged(preset),
              ),
          ],
        ),
      ],
    );
  }
}
