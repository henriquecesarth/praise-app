import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

/// Keeps the screen on while the cifra scrolls by itself or is in full screen.
/// A failure (no plugin, unsupported platform) never breaks the reader.
abstract class ReaderWakelock {
  Future<void> enable();
  Future<void> disable();
}

class PluginReaderWakelock implements ReaderWakelock {
  const PluginReaderWakelock();

  @override
  Future<void> enable() async {
    try {
      await WakelockPlus.enable();
    } catch (_) {}
  }

  @override
  Future<void> disable() async {
    try {
      await WakelockPlus.disable();
    } catch (_) {}
  }
}

final readerWakelockProvider =
    Provider<ReaderWakelock>((ref) => const PluginReaderWakelock());
