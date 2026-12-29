/// Visibility rule of the reader's floating bar (same thresholds as the web
/// `useReaderBar`): scrolling down hides it, scrolling up or tapping the lyric
/// brings it back, it is hidden while the page scrolls by itself, and it is
/// always there near the top, with a screen reader on, or while a panel is open.
class ReaderBarVisibility {
  static const hideAfterDownPx = 12.0;
  static const showAfterUpPx = 6.0;
  static const alwaysShownAbovePx = 60.0;

  bool _hidden = false;
  double _lastOffset = 0;

  bool get hidden => _hidden;

  /// Returns true when [hidden] changed. [delta] is the offset change of the
  /// user's own scrolling; [autoScrolling] ignores it (only an upward move wakes the bar).
  bool onScroll({
    required double offset,
    required bool autoScrolling,
    required bool alwaysVisible,
  }) {
    final delta = offset - _lastOffset;
    _lastOffset = offset;
    final before = _hidden;
    if (alwaysVisible) {
      _hidden = false;
    } else if (autoScrolling) {
      if (delta < -showAfterUpPx) _hidden = false;
    } else if (offset <= alwaysShownAbovePx) {
      _hidden = false;
    } else if (delta > hideAfterDownPx) {
      _hidden = true;
    } else if (delta < -showAfterUpPx) {
      _hidden = false;
    }
    return before != _hidden;
  }

  bool show() {
    final before = _hidden;
    _hidden = false;
    return before;
  }

  bool hide({required bool alwaysVisible}) {
    final before = _hidden;
    _hidden = !alwaysVisible;
    return before != _hidden;
  }
}
