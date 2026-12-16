import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/features/repertoire/presentation/views/song_detail_view.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/controllers/smart_chord_editor_mode.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/views/smart_chord_form_screen.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/views/smart_chord_reader_screen.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_lyric_line.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_piano_diagram_sheet.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_sheet_style.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/musical_progression_line.dart';
import 'package:louvaio_mobile/main_preview.dart';

// Offline repositories from the preview entry point: no network, no Firebase.
const _chord = SmartChord(
  id: 'sheet-style-chord',
  userId: 'preview-user-1',
  title: 'Manhã de Graça',
  originalKey: 'G',
  content: '[Verso]\n[G]Manhã de graça [D/F#]sobre nós\n| G | C | D |\ne|--0h2--3--0--|',
  createdAt: '2026-11-09T00:00:00Z',
  updatedAt: '2026-11-09T00:00:00Z',
  songId: 'preview-song-1',
);

Widget _app(String font, {required Widget home, ThemeData? theme, SmartChord chord = _chord}) {
  final auth = PreviewAuthRepository(initialUser: mockUser.copyWith(chordFontFamily: font));
  final user = mockUser.copyWith(chordFontFamily: font);
  final ministry = PreviewMinistryRepository(ministry: mockMinistry);
  final prefs = InMemoryPreferencesStorage();
  return ProviderScope(
    overrides: [
      // The raw-editor test below needs the bracket text field, not the Visual editor.
      smartChordVisualModeProvider.overrideWith((ref) => false),
      preferencesStorageProvider.overrideWithValue(prefs),
      authRepositoryProvider.overrideWithValue(auth),
      authNotifierProvider.overrideWith((ref) => PreviewAuthNotifier(auth, user)),
      ministryRepositoryProvider.overrideWithValue(ministry),
      ministryContextNotifierProvider.overrideWith((ref) => PreviewMinistryContextNotifier(
            repository: ministry,
            preferencesStorage: prefs,
            ministry: mockMinistry,
          )),
      repertoireRepositoryProvider.overrideWithValue(PreviewRepertoireRepository(
        initialSong: buildInitialMockSong(),
        artists: mockArtists,
        classifications: mockClassifications,
      )),
      smartChordRepositoryProvider.overrideWithValue(PreviewSmartChordRepository(initialChord: chord)),
      smartChordRepertoireLinkRepositoryProvider.overrideWithValue(
        PreviewSmartChordLinkRepository(initialLink: mockRepertoireLink, chord: chord),
      ),
    ],
    child: MaterialApp(theme: theme ?? AppTheme.lightTheme, home: home),
  );
}

Future<void> _openSong(WidgetTester tester, String font,
    {ThemeData? theme, SmartChord chord = _chord}) async {
  tester.view.physicalSize = const Size(390, 1400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(_app(font,
      theme: theme,
      chord: chord,
      home: const SongDetailView(ministryId: 'preview-ministry-1', songId: 'preview-song-1')));
  await tester.pumpAndSettle();
}

void main() {
  group('ChordSheetFontResolver', () {
    test('uses JetBrains Mono only for the default preference', () {
      for (final stored in [null, 'monospace', 'Papyrus']) {
        final config = ChordSheetFontResolver.resolve(stored);
        expect(config.fontFamily, AppFonts.mono);
        expect(config.isMonospace, isTrue);
        expect(ChordSheetFontResolver.monospaceFamily(stored), AppFonts.mono);
      }
    });

    test('keeps every other option, and the reader resolver unchanged', () {
      for (final stored in ChordFontFamilyResolver.supportedFonts.where((f) => f != 'monospace')) {
        final sheet = ChordSheetFontResolver.resolve(stored);
        final reader = ChordFontFamilyResolver.resolve(stored);
        expect(sheet.fontFamily, reader.fontFamily);
        expect(sheet.fallback, reader.fallback);
        expect(sheet.isMonospace, reader.isMonospace);
        expect(ChordSheetFontResolver.monospaceFamily(stored), 'monospace');
      }
      expect(ChordFontFamilyResolver.resolve('monospace').fontFamily, 'monospace');
    });
  });

  test('section names are recognised only when they take the whole line', () {
    expect(chordSheetSectionName('[Verso]'), 'Verso');
    expect(chordSheetSectionName(' [Refrão 2] '), 'Refrão 2');
    for (final line in ['[G]', '[G]Graça', '[Verso] [G]', '[Solo de guitarra]', '| G | D |']) {
      expect(chordSheetSectionName(line), isNull, reason: line);
    }
  });

  testWidgets('default preference draws the song sheet in JetBrains Mono and stays stored as monospace', (tester) async {
    await _openSong(tester, 'monospace');
    for (final line in tester.widgetList<ChordLyricLine>(find.byType(ChordLyricLine))) {
      expect(line.fontFamily, AppFonts.mono);
      expect(line.monospaceFamily, AppFonts.mono);
    }
    final bars = tester.widget<MusicalProgressionLine>(find.byType(MusicalProgressionLine));
    expect(bars.monospaceFamily, AppFonts.mono);
    expect(tester.widget<Text>(find.text('G').first).style?.fontFamily, AppFonts.mono);
    final context = tester.element(find.byType(SongDetailView));
    expect(ProviderScope.containerOf(context).read(authNotifierProvider).chordFontFamily, 'monospace');
  });

  testWidgets('a chosen font is kept on the song sheet', (tester) async {
    await _openSong(tester, 'Arial');
    for (final line in tester.widgetList<ChordLyricLine>(find.byType(ChordLyricLine))) {
      expect(line.fontFamily, 'Arial');
      expect(line.monospaceFamily, 'monospace');
    }
    expect(tester.widget<Text>(find.text('G').first).style?.fontFamily, isNot(AppFonts.mono));
  });

  testWidgets('header, section label and chord color follow the Sereno direction', (tester) async {
    for (final (theme, accent) in [
      (AppTheme.lightTheme, AppColors.terracottaText),
      (AppTheme.darkTheme, AppColors.darkAccent),
    ]) {
      await _openSong(tester, 'monospace', theme: theme);
      expect(find.text('Tom: G'), findsOneWidget);
      expect(find.text('110 BPM'), findsOneWidget);
      expect(find.text('04:30'), findsOneWidget);
      expect(tester.widget<Text>(find.text('Grande é o Senhor').first).style?.fontFamily, AppFonts.display);
      expect(find.byType(ChordSheetSectionLabel), findsOneWidget);
      expect(find.text('VERSO'), findsOneWidget);
      expect(find.text('[Verso]'), findsNothing);
      expect(tester.widget<Text>(find.text('G').first).style?.color, accent);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('header half-step buttons transpose and reset', (tester) async {
    await _openSong(tester, 'monospace');
    await tester.tap(find.byTooltip('Meio tom acima'));
    await tester.pumpAndSettle();
    expect(find.text('Tom: Ab'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('song_detail_transpose_reset_button')));
    await tester.pumpAndSettle();
    expect(find.text('Tom: G'), findsOneWidget);
  });

  testWidgets('with a chart in another key, the header names the chart key', (tester) async {
    await _openSong(tester, 'monospace', chord: _chord.copyWith(originalKey: 'A'));
    expect(find.text('Tom: A'), findsOneWidget);
    await tester.tap(find.byTooltip('Meio tom acima'));
    await tester.pumpAndSettle();
    expect(find.text('Tom: Bb'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('song_detail_transpose_reset_button')));
    await tester.pumpAndSettle();
    expect(find.text('Tom: A'), findsOneWidget);
  });

  testWidgets('the chord panel keeps Material text sizes on its own color scheme', (tester) async {
    await tester.pumpWidget(MaterialApp(
      theme: AppTheme.lightTheme,
      home: const Scaffold(body: ChordPianoDiagramSheet(chordSymbol: 'F')),
    ));
    final title = tester.widget<Text>(find.text('F').first).style!;
    expect(title.fontFamily, AppFonts.display);
    expect(title.fontSize, 28);
    expect(tester.widget<Text>(find.text('Notas do Acorde')).style!.fontSize, 14);
  });

  testWidgets('the raw chord editor stays in the system monospace whatever the preference', (tester) async {
    await tester.pumpWidget(_app('Arial', home: const SmartChordFormScreen(initialChord: _chord)));
    await tester.pumpAndSettle();
    final raw = tester
        .widgetList<EditableText>(find.byType(EditableText))
        .where((field) => field.controller.text.contains('[Verso]'));
    expect(raw, hasLength(1));
    expect(raw.single.style.fontFamily, 'monospace');
  });
}
