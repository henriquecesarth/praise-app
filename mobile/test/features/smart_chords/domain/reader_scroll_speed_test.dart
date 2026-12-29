import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/reader_bar_visibility.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/reader_scroll_speed.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  group('speed rules (same as web autoScrollSpeed.ts)', () {
    test('clamps to 0,25x..3x in steps of 0,05 and falls back to 1x', () {
      expect(clampReaderSpeed(0), 0.25);
      expect(clampReaderSpeed(9), 3);
      expect(clampReaderSpeed(1.234), 1.25);
      expect(clampReaderSpeed(double.nan), 1);
      expect(clampReaderSpeed(double.infinity), 1);
    });

    test('steps are exact in hundredths', () {
      var value = 0.25;
      for (var i = 0; i < 3; i++) {
        value = stepReaderSpeed(value, 1);
      }
      expect(value, 0.4);
      expect(stepReaderSpeed(3, 1), 3);
      expect(stepReaderSpeed(0.25, -1), 0.25);
    });

    test('formats with a comma and no useless zeros', () {
      expect(formatReaderSpeed(1), '1x');
      expect(formatReaderSpeed(0.75), '0,75x');
      expect(formatReaderSpeed(1.5), '1,5x');
      expect(formatReaderSpeed(0.25), '0,25x');
      expect(formatReaderSpeed(3), '3x');
      expect(formatReaderSpeed(1.05), '1,05x');
    });

    test('1x is 30 px/s on a 17px lyric and scales with the lyric', () {
      expect(readerSpeedToPxPerSec(1, 17), 30);
      expect(readerSpeedToPxPerSec(2, 17), 60);
      expect(readerSpeedToPxPerSec(0.25, 17), 7.5);
      expect(readerSpeedToPxPerSec(1, 34), 60);
    });

    test('distance depends on elapsed time, not on the number of frames', () {
      const second = Duration(seconds: 1);
      final at60 = List.generate(60, (_) => readerScrollDelta(30, second ~/ 60))
          .reduce((a, b) => a + b);
      final at120 = List.generate(120, (_) => readerScrollDelta(30, second ~/ 120))
          .reduce((a, b) => a + b);
      expect(at60, closeTo(30, 0.01));
      expect(at120, closeTo(30, 0.01));
      expect(readerScrollDelta(30, const Duration(milliseconds: 500)), 15);
    });

    test('the presets are the ones of the web control', () {
      expect(readerSpeedPresets, [0.5, 0.75, 1, 1.25, 1.5, 2]);
    });
  });

  group('ReaderSpeedStore', () {
    setUp(() => SharedPreferences.setMockInitialValues({}));

    test('a cifra without its own speed starts at the last one used, then at 1x', () async {
      final store = await ReaderSpeedStore.open(userId: 'u1');
      expect(store.load('a'), 1);
      await store.save('a', 1.5);
      expect(store.load('a'), 1.5);
      expect(store.load('b'), 1.5);
      await store.save('b', 0.75);
      expect(store.load('a'), 1.5);
      expect(store.load('b'), 0.75);
      expect(store.load('c'), 0.75);
    });

    test('is separate per account', () async {
      final one = await ReaderSpeedStore.open(userId: 'u1');
      await one.save('a', 2);
      final two = await ReaderSpeedStore.open(userId: 'u2');
      expect(two.load('a'), 1);
    });

    test('ignores a stored value that is not a number', () async {
      SharedPreferences.setMockInitialValues({
        'louvaio_chord_scroll_speed_chord_a_user_u1': 'abc',
        'louvaio_chord_scroll_speed_last_user_u1': '9',
      });
      final store = await ReaderSpeedStore.open(userId: 'u1');
      expect(store.load('a'), 3);
    });
  });

  group('ReaderBarVisibility', () {
    test('scrolling down hides, scrolling up shows, near the top it stays', () {
      final bar = ReaderBarVisibility();
      bool scroll(double offset, {bool auto = false, bool always = false}) =>
          bar.onScroll(offset: offset, autoScrolling: auto, alwaysVisible: always);
      expect(scroll(50), isFalse);
      expect(bar.hidden, isFalse);
      expect(scroll(200), isTrue);
      expect(bar.hidden, isTrue);
      expect(scroll(204), isFalse);
      expect(bar.hidden, isTrue);
      expect(scroll(190), isTrue);
      expect(bar.hidden, isFalse);
      scroll(400);
      expect(bar.hidden, isTrue);
      scroll(30);
      expect(bar.hidden, isFalse);
    });

    test('a screen reader keeps it, and the own scrolling does not hide it', () {
      final bar = ReaderBarVisibility();
      bar.onScroll(offset: 300, autoScrolling: false, alwaysVisible: true);
      expect(bar.hidden, isFalse);
      expect(bar.hide(alwaysVisible: true), isFalse);
      expect(bar.hide(alwaysVisible: false), isTrue);
      bar.onScroll(offset: 310, autoScrolling: true, alwaysVisible: false);
      expect(bar.hidden, isTrue);
      bar.onScroll(offset: 290, autoScrolling: true, alwaysVisible: false);
      expect(bar.hidden, isFalse);
      bar.hide(alwaysVisible: false);
      expect(bar.show(), isTrue);
      expect(bar.hidden, isFalse);
    });
  });
}
