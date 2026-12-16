import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/chord_spelling.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_parser.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/controllers/chord_spelling_controller.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_lyric_line.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_spelling_menu.dart';

void main() {
  group('keyPrefersFlats', () {
    test('uses flats in the flat keys and sharps in the others', () {
      for (final key in ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']) {
        expect(keyPrefersFlats(key), isTrue, reason: key);
      }
      for (final key in ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Am', 'Em', 'Bm', 'F#m', 'C#m']) {
        expect(keyPrefersFlats(key), isFalse, reason: key);
      }
    });

    test('follows the transposed key', () {
      expect(keyPrefersFlats('G', 3), isTrue); // Bb
      expect(keyPrefersFlats('Bb', 2), isFalse); // C
      expect(keyPrefersFlats('Am', 3), isTrue); // Cm
      expect(keyPrefersFlats('Am', 2), isFalse); // Bm
    });

    test('an empty or unknown key is spelled with sharps', () {
      expect(keyPrefersFlats(''), isFalse);
      expect(keyPrefersFlats(null), isFalse);
      expect(keyPrefersFlats('texto'), isFalse);
    });

    test('the user can force sharps or flats', () {
      expect(resolvePreferFlats('F', 0, ChordSpelling.sharps), isFalse);
      expect(resolvePreferFlats('G', 0, ChordSpelling.flats), isTrue);
      expect(resolvePreferFlats('F', 0, ChordSpelling.auto), isTrue);
      expect(resolvePreferFlats('G', 0, ChordSpelling.auto), isFalse);
    });
  });

  group('SmartChordParser spelling', () {
    test('keeps sharps by default and writes flats when asked', () {
      expect(SmartChordParser.transposeChord('A', 1), 'A#');
      expect(SmartChordParser.transposeChord('A', 1, preferFlats: true), 'Bb');
      expect(SmartChordParser.transposeChord('F#m7/C#', 3, preferFlats: true), 'Am7/E');
      expect(SmartChordParser.transposeChord('Cm7/G', 1, preferFlats: true), 'Dbm7/Ab');
      expect(SmartChordParser.transposeChord('C7M(#11)', 3, preferFlats: true), 'Eb7M(#11)');
      expect(SmartChordParser.transposeKey('G', 3, preferFlats: true), 'Bb');
      expect(SmartChordParser.transposeKey('G', 3), 'A#');
    });

    test('applies it to whole songs, bar progressions and rendered lines', () {
      expect(SmartChordParser.transposeSmartChord('[A]Luz [D]sobre', 1, preferFlats: true),
          '[Bb]Luz [Eb]sobre');
      expect(SmartChordParser.transposeSmartChord('[A]Luz [D]sobre', 1), '[A#]Luz [D#]sobre');
      final tokens = SmartChordParser.progressionTokens('| A | D |', 1, true)!;
      expect(tokens.where((t) => t.isChord).map((t) => t.text).toList(), ['Bb', 'Eb']);
      final rendered = SmartChordParser.renderLine('[A]Luz', 1, preferFlats: true);
      expect(rendered.chordLine.trim(), 'Bb');
    });

    test('flats in the unicode spelling follow the original glyphs', () {
      expect(SmartChordParser.transposeChord('F♯', 2, preferFlats: true), 'A♭');
      expect(SmartChordParser.transposeChord('F♯', 2), 'G♯');
    });
  });

  group('chord spelling preference', () {
    test('is stored on the device and read back, auto clearing it', () async {
      final storage = InMemoryPreferencesStorage();
      final container = ProviderContainer(
        overrides: [preferencesStorageProvider.overrideWithValue(storage)],
      );
      addTearDown(container.dispose);
      expect(container.read(chordSpellingProvider), ChordSpelling.auto);

      await container.read(chordSpellingProvider.notifier).select(ChordSpelling.flats);
      expect(container.read(chordSpellingProvider), ChordSpelling.flats);
      expect(storage.getChordSpelling(), 'flats');

      final reopened = ProviderContainer(
        overrides: [preferencesStorageProvider.overrideWithValue(storage)],
      );
      addTearDown(reopened.dispose);
      expect(reopened.read(chordSpellingProvider), ChordSpelling.flats);

      await container.read(chordSpellingProvider.notifier).select(ChordSpelling.auto);
      expect(storage.getChordSpelling(), isNull);
    });

    test('ignores an invalid stored value', () {
      expect(ChordSpelling.fromStorage('lixo'), ChordSpelling.auto);
      expect(ChordSpelling.fromStorage(null), ChordSpelling.auto);
    });
  });

  group('spelling in the reader widgets', () {
    Widget host(Widget child) => MaterialApp(home: Scaffold(body: child));

    testWidgets('ChordLyricLine writes flats when told to', (tester) async {
      Widget line(bool preferFlats) => host(ChordLyricLine(
            line: '[A]Luz [D]sobre',
            semitones: 1,
            preferFlats: preferFlats,
            fontSize: 16,
            fontFamily: 'monospace',
            fontFamilyFallback: const [],
            monospace: true,
          ));
      await tester.pumpWidget(line(false));
      expect(find.text('A#'), findsOneWidget);
      expect(find.text('Bb'), findsNothing);
      await tester.pumpWidget(line(true));
      expect(find.text('Bb'), findsOneWidget);
      expect(find.text('Eb'), findsOneWidget);
    });

    testWidgets('the menu offers the three spellings and stores the choice', (tester) async {
      final storage = InMemoryPreferencesStorage();
      await tester.pumpWidget(ProviderScope(
        overrides: [preferencesStorageProvider.overrideWithValue(storage)],
        child: host(const ChordSpellingMenu()),
      ));
      await tester.tap(find.byKey(const ValueKey('smart_chord_spelling_menu')));
      await tester.pumpAndSettle();
      expect(find.text('Pelo tom'), findsOneWidget);
      expect(find.text('Sustenidos (♯)'), findsOneWidget);
      expect(find.text('Bemóis (♭)'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('smart_chord_spelling_flats')));
      await tester.pumpAndSettle();
      expect(storage.getChordSpelling(), 'flats');
    });
  });
}
