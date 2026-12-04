import 'dart:async';

import 'ministry_audio_playback_controller.dart';

/// Asks the controller for the position while sound is playing. Whoever owns
/// the playback screen owns one: the mixer, or the song screen while rehearsing.
class MinistryAudioPlaybackPoller {
  MinistryAudioPlaybackPoller(this._controller,
      {this.interval = const Duration(milliseconds: 500)});

  final MinistryAudioPlaybackController _controller;
  final Duration interval;
  Timer? _timer;
  bool _inFlight = false;

  void sync(MinistryAudioPlaybackPhase phase) {
    final needed = phase == MinistryAudioPlaybackPhase.playing ||
        phase == MinistryAudioPlaybackPhase.buffering;
    if (needed && _timer == null) {
      _timer = Timer.periodic(interval, (_) async {
        if (_inFlight) return; // never stack snapshots
        _inFlight = true;
        try {
          await _controller.refresh();
        } finally {
          _inFlight = false;
        }
      });
    } else if (!needed) {
      dispose();
    }
  }

  void dispose() {
    _timer?.cancel();
    _timer = null;
  }
}
