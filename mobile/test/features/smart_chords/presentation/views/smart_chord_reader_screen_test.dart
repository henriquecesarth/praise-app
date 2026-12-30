import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/features/smart_chords/data/smart_chord_repository.dart';
import 'package:louvaio_mobile/features/smart_chords/data/smart_chord_repertoire_link_repository.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_parser.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_import.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_repertoire_link.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/views/smart_chord_reader_screen.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_lyric_line.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_piano_diagram_sheet.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/chord_tap_target.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/musical_progression_line.dart';
import 'package:louvaio_mobile/features/smart_chords/services/reader_wakelock.dart';
import 'package:louvaio_mobile/features/smart_chords/services/smart_chord_pdf_exporter.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:firebase_auth/firebase_auth.dart' hide AuthProvider;
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/ministry_context/data/ministry_repository.dart';

class _FakeSmartChordLinkRepo implements SmartChordRepertoireLinkRepository {
  SmartChordRepertoireLink linkToReturn = const SmartChordRepertoireLink.unlinked();
  int unlinkCallCount = 0;

  @override
  Future<SmartChordRepertoireLink> getRepertoireLink({
    required String ministryId,
    required String chordId,
  }) async {
    return linkToReturn;
  }

  @override
  Future<SmartChordRepertoireLink> setRepertoireLink({
    required String ministryId,
    required String chordId,
    required String songId,
    String? versionId,
  }) async {
    return linkToReturn;
  }

  @override
  Future<SmartChordRepertoireLink> removeRepertoireLink({
    required String ministryId,
    required String chordId,
  }) async {
    unlinkCallCount++;
    return const SmartChordRepertoireLink.unlinked();
  }

  @override
  Future<List<SmartChord>> getMySmartChordsForSong({
    required String ministryId,
    required String songId,
    String? versionId,
    String? linkStatus,
  }) async {
    return [];
  }
}

class _FakeAuthRepo implements AuthRepository {
  @override
  Stream<User?> authStateChanges() => const Stream.empty();
  @override
  User? get currentFirebaseUser => null;
  @override
  Future<String?> getIdToken({bool forceRefresh = false}) async => null;
  @override
  Future<UserCredential> signInWithEmailAndPassword({required String email, required String password}) => throw UnimplementedError();
  @override
  Future<AuthUser> signUp({required String name, required String email, required String password}) => throw UnimplementedError();
  @override
  Future<AuthUser> getMe() => throw UnimplementedError();
  @override
  Future<void> signOut() async {}
}

class _FakeMinistryRepo implements MinistryRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  @override
  Future<List<Ministry>> getMyMinistries() async => [];
}

class _FakePreferencesStorage implements PreferencesStorage {
  @override
  Future<void> clear() async {}
  @override
  String? getSelectedMinistryId() => null;
  @override
  String? getThemeMode() => null;
  @override
  Future<void> setSelectedMinistryId(String? ministryId) async {}
  @override
  Future<void> setThemeMode(String? themeMode) async {}
}

class FakeAuthNotifier extends AuthNotifier {
  int updateFontCallCount = 0;
  int? lastUpdatedSpacing;
  String? lastUpdatedFont;
  Exception? updateFontErrorToThrow;
  Completer<void>? updateFontCompleter;

  FakeAuthNotifier([
    AuthState initialState = const AuthState.authenticated(
      AuthUser(id: 'user-a', email: 'user.a@test.com', name: 'User A'),
    ),
  ]) : super(_FakeAuthRepo()) {
    state = initialState;
  }

  void setUser(AuthUser? user) {
    if (user != null) {
      state = AuthState.authenticated(user);
    } else {
      state = const AuthState.unauthenticated();
    }
  }

  @override
  Future<void> updateChordFontPreference(String fontFamily) async {
    updateFontCallCount++;
    lastUpdatedFont = fontFamily;
    if (updateFontCompleter != null) await updateFontCompleter!.future;
    if (updateFontErrorToThrow != null) throw updateFontErrorToThrow!;
    final currentUser = state.user;
    if (currentUser != null) {
      state = state.copyWith(
        user: currentUser.copyWith(chordFontFamily: fontFamily),
      );
    }
  }

  @override
  Future<void> updateChordLineSpacingPreference(int spacingPx) async {
    lastUpdatedSpacing = spacingPx;
    final user = state.user;
    if (user != null) {
      state = state.copyWith(user: user.copyWith(chordLineSpacingPx: spacingPx));
    }
  }

  @override
  Future<void> logout() async {
    state = const AuthState.unauthenticated();
  }
}

class FakeMinistryContextNotifier extends MinistryContextNotifier {
  FakeMinistryContextNotifier([
    MinistryContextState initialState = const MinistryContextState(
      status: MinistryBootstrapStatus.ready,
      selectedMinistry: Ministry(id: 'min-alpha', name: 'Alpha', role: 'admin'),
    ),
  ]) : super(
          repository: _FakeMinistryRepo(),
          preferencesStorage: _FakePreferencesStorage(),
        ) {
    state = initialState;
  }

  void setMinistry(Ministry? ministry) {
    state = state.copyWith(selectedMinistry: ministry, clearSelectedMinistry: ministry == null);
  }
}

class FakeSmartChordRepo implements SmartChordRepository {
  SmartChord? chord;
  Completer<void>? deleteCompleter;
  Exception? deleteErrorToThrow;
  int deleteCallCount = 0;
  String? lastDeletedId;

  @override
  Future<List<SmartChord>> getSmartChords({String? search, int? page, int? limit}) async => [];

  @override
  Future<List<SmartChord>> getSmartChordsBySong(String songId) async => [];

  @override
  Future<SmartChord> getSmartChordById(String id) async {
    if (chord != null) return chord!;
    throw Exception('Not found');
  }

  @override
  Future<SmartChord> createSmartChord(Map<String, dynamic> payload) async =>
      SmartChord.fromJson(payload);

  @override
  Future<SmartChord> updateSmartChord(String id, Map<String, dynamic> payload) async =>
      SmartChord.fromJson(payload);

  @override
  Future<void> deleteSmartChord(String id) async {
    deleteCallCount++;
    lastDeletedId = id;
    if (deleteCompleter != null) await deleteCompleter!.future;
    if (deleteErrorToThrow != null) throw deleteErrorToThrow!;
  }

  @override
  Future<SmartChordImportDraft> importPdfDraft(List<int> bytes, String filename) async {
    return const SmartChordImportDraft(
      title: 'Draft',
      content: '',
      warnings: [],
      sourceType: 'pdf',
    );
  }

  @override
  Future<SmartChordImportDraft> importTextDraft(String text) async {
    return const SmartChordImportDraft(
      title: 'Draft',
      content: '',
      warnings: [],
      sourceType: 'text',
    );
  }

  @override
  Future<SmartChordImportDraft> importUrlDraft(String url) async {
    return const SmartChordImportDraft(
      title: 'Cifra URL',
      content: '',
      warnings: [],
      sourceType: 'url',
    );
  }

  @override
  Future<SmartChordImportDraft> importCapturedUrlDraft(
    String url,
    String musicalHtml,
  ) async => throw UnimplementedError(
    'Captured URL import is unsupported by this fake.',
  );
  @override
  Future<SmartChordImportDraft> importImageDraft(List<int> bytes, String filename) async {
    return const SmartChordImportDraft(
      title: 'Cifra Imagem',
      content: '',
      warnings: [],
      sourceType: 'image',
    );
  }
}

/// The key shown in the floating bar's key chip.
Finder keyChip(String key) => find.descendant(
    of: find.byKey(const ValueKey('reader-key-chip')), matching: find.text(key));

/// The bar's slide starts on the frame after the change: let it finish.
Future<void> settleBar(WidgetTester tester) async {
  await tester.pump(const Duration(milliseconds: 20));
  await tester.pump(const Duration(milliseconds: 300));
}

Future<void> openAa(WidgetTester tester) async {
  await tester.tap(find.byKey(const ValueKey('reader-aa')));
  await tester.pumpAndSettle();
}

Future<void> openMoreMenu(WidgetTester tester) async {
  await tester.tap(find.byKey(const ValueKey('reader-more-menu')));
  await tester.pumpAndSettle();
}

Future<void> tapPdfPreview(WidgetTester tester) async {
  await openMoreMenu(tester);
  await tester.tap(find.byKey(const ValueKey('smart_chord_pdf_preview_button')));
}


class _FakeWakelock implements ReaderWakelock {
  final List<String> calls = [];
  bool get on => calls.isNotEmpty && calls.last == 'enable';
  @override
  Future<void> enable() async => calls.add('enable');
  @override
  Future<void> disable() async => calls.add('disable');
}

void main() {
  late _FakeWakelock wakelock;
  late FakeSmartChordRepo repo;
  late _FakeSmartChordLinkRepo linkRepo;
  late FakeAuthNotifier authNotifier;
  late FakeMinistryContextNotifier ministryNotifier;

  const sampleChord = SmartChord(
    id: 'sc-1',
    userId: 'user-a',
    title: 'Oceanos',
    originalKey: 'C',
    content: '[C]Tu és [G]Deus',
    artistName: 'Hillsong',
    createdAt: '',
    updatedAt: '',
  );

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    wakelock = _FakeWakelock();
    repo = FakeSmartChordRepo();
    linkRepo = _FakeSmartChordLinkRepo();
    repo.chord = sampleChord;
    authNotifier = FakeAuthNotifier();
    ministryNotifier = FakeMinistryContextNotifier();
  });

  Widget buildApp({
    Key? scopeKey,
    required String chordId,
    SmartChord? initialChord,
    String? chordFontOverride,
    double textScale = 1,
    SmartChordPdfExporter? pdfExporterOverride,
    FakeAuthNotifier? authOverride,
    FakeMinistryContextNotifier? ministryOverride,
  }) {
    return ProviderScope(
      key: scopeKey,
      overrides: [
        readerWakelockProvider.overrideWithValue(wakelock),
        smartChordRepositoryProvider.overrideWithValue(repo),
        smartChordRepertoireLinkRepositoryProvider.overrideWithValue(linkRepo),
        authNotifierProvider.overrideWith((ref) => authOverride ?? authNotifier),
        ministryContextNotifierProvider
            .overrideWith((ref) => ministryOverride ?? ministryNotifier),
        if (chordFontOverride != null)
          chordFontPreferenceProvider.overrideWithValue(chordFontOverride),
        if (pdfExporterOverride != null)
          smartChordPdfExporterProvider.overrideWithValue(pdfExporterOverride),
      ],
      child: MaterialApp(
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)), child: child!),
        home: Scaffold(
          body: Builder(
            builder: (ctx) => ElevatedButton(
              onPressed: () {
                Navigator.of(ctx).push(
                  MaterialPageRoute(
                    builder: (_) => SmartChordReaderScreen(
                      chordId: chordId,
                      initialChord: initialChord,
                    ),
                  ),
                );
              },
              child: const Text('Abrir Reader'),
            ),
          ),
        ),
      ),
    );
  }

  testWidgets('reader exposes bounded persistent line spacing settings', (tester) async {
    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();
    await openAa(tester);
    await tester.tap(find.byKey(const ValueKey('reader-line-spacing')));
    await tester.pumpAndSettle();
    expect(find.text('Espaçamento entre linhas: 0px'), findsOneWidget);
    final slider = tester.widget<Slider>(find.byType(Slider).last);
    expect(slider.min, 0);
    expect(slider.max, 24);
    expect(slider.divisions, 12);
    await tester.tap(find.byTooltip('Aumentar espaçamento'));
    await tester.pumpAndSettle();
    expect(find.text('Espaçamento entre linhas: 2px'), findsOneWidget);
    expect(authNotifier.lastUpdatedSpacing, 2);
    await tester.tap(find.widgetWithText(TextButton, 'Padrão'));
    await tester.pumpAndSettle();
    expect(authNotifier.lastUpdatedSpacing, 0);
  });

  testWidgets('displays chord, renders lyrics and responds to transposition steppers', (tester) async {
    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    expect(find.text('Oceanos'), findsOneWidget);
    expect(find.text('Hillsong'), findsOneWidget);
    expect(keyChip('C'), findsOneWidget);

    // Tap +1 semitone
    await tester.tap(find.byTooltip('Meio tom acima (+1)'));
    await tester.pumpAndSettle();

    // C +1 lands on Db, a flat key, so the key and the chords are spelled with flats.
    expect(keyChip('Db'), findsOneWidget);

    // The key chip opens the key panel, which resets to the original key.
    await tester.tap(find.byKey(const ValueKey('reader-key-chip')));
    await tester.pumpAndSettle();
    expect(find.textContaining('+1'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('reader-key-reset')));
    await tester.pumpAndSettle();

    expect(keyChip('C'), findsOneWidget);
  });

  testWidgets('R2-2 & R2-10: closes immediately when authenticated user logs out or switches', (tester) async {
    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    expect(find.text('Oceanos'), findsOneWidget);

    // User A logs out
    authNotifier.logout();
    await tester.pumpAndSettle();

    // Reader route must be dismissed
    expect(find.text('Oceanos'), findsNothing);
    expect(find.text('Abrir Reader'), findsOneWidget);
  });

  testWidgets('R2-4: preserves reader open when active ministry changes', (tester) async {
    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    expect(find.text('Oceanos'), findsOneWidget);

    // Active ministry changes from Alpha to Beta
    ministryNotifier.setMinistry(
      const Ministry(id: 'min-beta', name: 'Beta', role: 'admin'),
    );
    await tester.pumpAndSettle();

    // Global personal reader MUST remain open
    expect(find.text('Oceanos'), findsOneWidget);
  });

  testWidgets('R2-7: successful delete displays confirmation dialog, calls delete, shows success snackbar and pops', (tester) async {
    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    expect(find.text('Oceanos'), findsOneWidget);

    // Delete is in the "⋯" menu
    await openMoreMenu(tester);
    await tester.tap(find.byKey(const ValueKey('reader-delete')));
    await tester.pumpAndSettle();

    // Confirm dialog is shown
    expect(find.text('Excluir Cifra'), findsOneWidget);
    expect(find.text('Deseja realmente excluir a cifra "Oceanos"? Esta ação não pode ser desfeita.'), findsOneWidget);

    // Tap Excluir button in dialog
    await tester.tap(find.widgetWithText(FilledButton, 'Excluir'));
    await tester.pumpAndSettle();

    expect(repo.deleteCallCount, 1);
    expect(repo.lastDeletedId, 'sc-1');
    expect(find.text('Cifra excluída com sucesso.'), findsOneWidget);
    expect(find.text('Oceanos'), findsNothing);
    expect(find.text('Abrir Reader'), findsOneWidget);
  });

  testWidgets('R2-7: failure delete displays error snackbar and does not pop', (tester) async {
    repo.deleteErrorToThrow = const AppFailure(message: 'Erro no servidor.', statusCode: 500);

    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    await openMoreMenu(tester);
    await tester.tap(find.byKey(const ValueKey('reader-delete')));
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, 'Excluir'));
    await tester.pumpAndSettle();

    expect(repo.deleteCallCount, 1);
    expect(find.text('Erro no servidor.'), findsOneWidget);
    // Screen remains open
    expect(find.text('Oceanos'), findsOneWidget);
  });

  testWidgets('R2-7: stale delete completing after logout produces no snackbar and no User-B pop', (tester) async {
    repo.deleteCompleter = Completer<void>();

    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    // User A triggers delete
    await openMoreMenu(tester);
    await tester.tap(find.byKey(const ValueKey('reader-delete')));
    await tester.pumpAndSettle();

    await tester.tap(find.widgetWithText(FilledButton, 'Excluir'));
    await tester.pump(); // Start delete, pending in Completer

    expect(repo.deleteCallCount, 1);

    // User A logs out while delete is in flight
    authNotifier.logout();
    await tester.pumpAndSettle();

    // Reader has been dismissed by session listener
    expect(find.text('Oceanos'), findsNothing);

    // Now async delete completes late
    repo.deleteCompleter!.complete();
    await tester.pumpAndSettle();

    // Assert NO success snackbar and NO error snackbar leaked to the screen
    expect(find.text('Cifra excluída com sucesso.'), findsNothing);
    expect(find.text('Erro ao excluir cifra.'), findsNothing);
    expect(find.text('Abrir Reader'), findsOneWidget);
  });

  testWidgets('displays active ministry link banner when chord is linked to song', (tester) async {
    linkRepo.linkToReturn = const SmartChordRepertoireLink(
      link: SmartChordSongLink(
        id: 'u-1_sc-1_min-alpha',
        smartChordId: 'sc-1',
        ministryId: 'min-alpha',
        songId: 'song-oceanos',
        userId: 'u-1',
      ),
      song: SmartChordSongSummary(
        id: 'song-oceanos',
        title: 'Oceanos - Ao Vivo',
        artistName: 'Hillsong United',
      ),
    );

    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    expect(find.text('Vinculada: Oceanos - Ao Vivo'), findsOneWidget);
    expect(find.text('Hillsong United'), findsOneWidget);
  });

  testWidgets('displays unlinked banner with Vincular button when not linked', (tester) async {
    linkRepo.linkToReturn = const SmartChordRepertoireLink.unlinked();

    await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    expect(find.text('Não vinculada ao repertório ativo'), findsOneWidget);
    expect(find.text('Vincular'), findsOneWidget);
  });

  group('ChordFontFamilyResolver', () {
    test('resolves canonical fonts with appropriate platform fallbacks', () {
      final monospace = ChordFontFamilyResolver.resolve('monospace');
      expect(monospace.fontFamily, 'monospace');
      expect(monospace.fallback, isEmpty);
      expect(monospace.isMonospace, isTrue);

      final courier = ChordFontFamilyResolver.resolve('Courier New');
      expect(courier.fontFamily, 'Courier New');
      expect(courier.fallback, ['monospace']);
      expect(courier.isMonospace, isTrue);

      final georgia = ChordFontFamilyResolver.resolve('Georgia');
      expect(georgia.fontFamily, 'Georgia');
      expect(georgia.fallback, ['serif']);
      expect(georgia.isMonospace, isFalse);

      final times = ChordFontFamilyResolver.resolve('Times New Roman');
      expect(times.fontFamily, 'Times New Roman');
      expect(times.fallback, ['serif']);
      expect(times.isMonospace, isFalse);

      final arial = ChordFontFamilyResolver.resolve('Arial');
      expect(arial.fontFamily, 'Arial');
      expect(arial.fallback, ['sans-serif']);
      expect(arial.isMonospace, isFalse);

      final verdana = ChordFontFamilyResolver.resolve('Verdana');
      expect(verdana.fontFamily, 'Verdana');
      expect(verdana.fallback, ['sans-serif']);
      expect(verdana.isMonospace, isFalse);
    });

    test('falls back safely to monospace for null or unknown fonts', () {
      final nullFont = ChordFontFamilyResolver.resolve(null);
      expect(nullFont.fontFamily, 'monospace');
      expect(nullFont.isMonospace, isTrue);

      final unknown = ChordFontFamilyResolver.resolve('Papyrus');
      expect(unknown.fontFamily, 'monospace');
      expect(unknown.isMonospace, isTrue);
    });
  });

  group('SmartChordReaderScreen font preferences & rendering', () {
    testWidgets('renders monospace by default with selectable non-wrapping text', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(find.byType(SelectionArea), findsWidgets);
      final texts = tester.widgetList<Text>(find.byType(Text))
        .where((text) => text.style?.fontFamily == 'monospace');
      expect(texts, isNotEmpty);
      expect(texts.every((text) => text.softWrap == false), isTrue);
    });

    testWidgets('renders proportional font (Georgia) with anchored Column segments and serif fallback', (tester) async {
      await tester.pumpWidget(buildApp(
        chordId: 'sc-1',
        initialChord: sampleChord,
        chordFontOverride: 'Georgia',
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      // Proportional mode renders with Wrap containing anchored Columns
      expect(find.byType(Wrap), findsWidgets);

      // Verify Georgia font and serif fallback on rendered text
      final textWidgets = tester.widgetList<Text>(find.byType(Text));
      final chordTexts = textWidgets.where((t) => t.style?.fontFamily == 'Georgia').toList();
      expect(chordTexts, isNotEmpty);
      expect(chordTexts.first.style?.fontFamilyFallback, ['serif']);

      // Chords C and G are rendered
      expect(find.text('C'), findsWidgets);
      expect(find.text('G'), findsWidgets);
      expect(find.text('Tu '), findsOneWidget);
      expect(find.text('és '), findsOneWidget);
      expect(find.text('Deus'), findsOneWidget);
    });

    testWidgets('transposition works accurately with proportional font', (tester) async {
      await tester.pumpWidget(buildApp(
        chordId: 'sc-1',
        initialChord: sampleChord,
        chordFontOverride: 'Georgia',
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(find.text('C'), findsWidgets);
      expect(find.text('G'), findsWidgets);

      // Transpose +2 semitones: C -> D, G -> A
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();

      expect(keyChip('D'), findsOneWidget);
      expect(find.text('D'), findsWidgets);
      expect(find.text('A'), findsWidgets);
      expect(find.text('Tu '), findsOneWidget);
      expect(find.text('és '), findsOneWidget);
      expect(find.text('Deus'), findsOneWidget);
    });

    testWidgets('font size stepper scales proportional font text widgets', (tester) async {
      await tester.pumpWidget(buildApp(
        chordId: 'sc-1',
        initialChord: sampleChord,
        chordFontOverride: 'Arial',
      ));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      // Find initial font size
      final initialTexts = tester.widgetList<Text>(find.byType(Text)).where((t) => t.style?.fontFamily == 'Arial');
      final initialSize = initialTexts.first.style?.fontSize;
      expect(initialSize, 15.0);

      // Tap increase font size button in the Aa sheet
      await openAa(tester);
      await tester.tap(find.byTooltip('Aumentar fonte'));
      await tester.pumpAndSettle();

      final increasedTexts = tester.widgetList<Text>(find.byType(Text)).where((t) => t.style?.fontFamily == 'Arial');
      expect(increasedTexts.first.style?.fontSize, 16.0);
    });

    testWidgets('reactively switches rendering from monospace to proportional on preference change', (tester) async {
      // Start with user having monospace preference
      authNotifier.setUser(const AuthUser(
        id: 'user-a',
        email: 'user.a@test.com',
        name: 'User A',
        chordFontFamily: 'monospace',
      ));

      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      // Initially monospace: selectable words wrap only at group boundaries.
      expect(find.byType(SelectionArea), findsWidgets);
      expect(tester.widgetList<Text>(find.byType(Text))
        .where((text) => text.style?.fontFamily == 'monospace'), isNotEmpty);

      // Update user preference reactively to Georgia
      authNotifier.setUser(const AuthUser(
        id: 'user-a',
        email: 'user.a@test.com',
        name: 'User A',
        chordFontFamily: 'Georgia',
      ));
      await tester.pumpAndSettle();

      // Rebuilt reactively into proportional Wrap
      expect(find.byType(Wrap), findsWidgets);
      final georgiaTexts = tester.widgetList<Text>(find.byType(Text)).where((t) => t.style?.fontFamily == 'Georgia');
      expect(georgiaTexts, isNotEmpty);
    });
  });

  group('SmartChordReaderScreen font selector', () {
    Finder fontChip(String font) => find.byKey(ValueKey('reader-font-$font'));

    testWidgets('Aa shows the 6 canonical fonts and marks the current one', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
      await openAa(tester);

      const fonts = ['monospace', 'Arial', 'Times New Roman', 'Georgia', 'Verdana', 'Courier New'];
      for (final font in fonts) {
        expect(fontChip(font), findsOneWidget, reason: font);
      }
      expect(tester.widget<ChoiceChip>(fontChip('monospace')).selected, isTrue);
      expect(tester.widget<ChoiceChip>(fontChip('Arial')).selected, isFalse);
    });

    testWidgets('selecting a new font calls updateChordFontPreference and updates reader appearance', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
      await openAa(tester);

      await tester.tap(fontChip('Georgia'));
      await tester.pumpAndSettle();

      expect(authNotifier.updateFontCallCount, 1);
      expect(authNotifier.lastUpdatedFont, 'Georgia');

      // Reader now renders in Georgia proportional mode
      expect(find.byType(Wrap), findsWidgets);
      final georgiaTexts = tester.widgetList<Text>(find.byType(Text)).where((t) => t.style?.fontFamily == 'Georgia');
      expect(georgiaTexts, isNotEmpty);

      // The open sheet now marks Georgia
      expect(tester.widget<ChoiceChip>(fontChip('Georgia')).selected, isTrue);
      expect(tester.widget<ChoiceChip>(fontChip('monospace')).selected, isFalse);
    });

    testWidgets('selecting the current active font is a no-op and does not call update', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
      await openAa(tester);

      await tester.tap(fontChip('monospace'));
      await tester.pumpAndSettle();

      expect(authNotifier.updateFontCallCount, 0);
      expect(authNotifier.lastUpdatedFont, isNull);
    });

    testWidgets('displays error snackbar and retains font when update fails', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      authNotifier.updateFontErrorToThrow = Exception('Network error');
      await openAa(tester);

      await tester.tap(fontChip('Arial'));
      await tester.pumpAndSettle();

      expect(authNotifier.updateFontCallCount, 1);
      expect(find.text('Erro ao salvar preferência de fonte.'), findsOneWidget);

      // Reader remains in monospace mode and does not switch to Arial
      final arialTexts = tester.widgetList<Text>(find.byType(Text)).where((t) => t.style?.fontFamily == 'Arial');
      expect(arialTexts, isEmpty);
      final selectables = tester.widgetList<Text>(find.byType(Text))
        .where((text) => text.style?.fontFamily == 'monospace');
      expect(selectables, isNotEmpty);
      expect(authNotifier.state.chordFontFamily, 'monospace');
    });

    testWidgets('shows loading indicator while saving and disables the chips', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      authNotifier.updateFontCompleter = Completer<void>();
      await openAa(tester);

      await tester.tap(fontChip('Verdana'));
      await tester.pump(); // Start save async, before completion
      await tester.pump();

      expect(find.byType(CircularProgressIndicator), findsOneWidget);
      expect(tester.widget<ChoiceChip>(fontChip('Arial')).onSelected, isNull);

      // Complete async save
      authNotifier.updateFontCompleter!.complete();
      await tester.pumpAndSettle();

      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(tester.widget<ChoiceChip>(fontChip('Arial')).onSelected, isNotNull);
      expect(authNotifier.lastUpdatedFont, 'Verdana');
    });

    testWidgets('fences stale save completion after user logs out or switches', (tester) async {
      await tester.pumpWidget(buildApp(chordId: 'sc-1', initialChord: sampleChord));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      authNotifier.updateFontCompleter = Completer<void>();
      await openAa(tester);

      await tester.tap(fontChip('Courier New'));
      await tester.pump();
      await tester.pump();

      // Screen is saving
      expect(find.byType(CircularProgressIndicator), findsOneWidget);

      // User logs out while save is in flight
      await authNotifier.logout();
      await tester.pumpAndSettle();

      // The reader closed even with the Aa sheet open above it
      expect(find.text('Abrir Reader'), findsOneWidget);
      expect(find.byKey(const ValueKey('reader-aa-panel')), findsNothing);

      // Now complete the stale save
      authNotifier.updateFontCompleter!.complete();
      await tester.pumpAndSettle();

      // No uncaught errors or snackbars
      expect(find.byType(SnackBar), findsNothing);
    });
  });
  for (final font in ['monospace', 'Courier New']) {
    for (final width in [320.0, 360.0, 393.0]) {
      for (final scale in [1.0, 1.3]) {
        testWidgets('$font reader geometry and controls at $width / $scale', (tester) async {
          tester.view.devicePixelRatio = 1;
          tester.view.physicalSize = Size(width, 1000);
          addTearDown(tester.view.resetDevicePixelRatio);
          addTearDown(tester.view.resetPhysicalSize);
          const content = '[C]Es[Am]pírito, [F]enche a minha [G]vida.\n'
            'Intro: [ C | G ]\nInterlúdio: [ ||: C | F | % :|| ]';
          final chord = sampleChord.copyWith(content: content, originalKey: 'C');
          repo.chord = chord;
          await tester.pumpWidget(buildApp(chordId: chord.id, initialChord: chord,
            chordFontOverride: font, textScale: scale));
          await tester.tap(find.text('Abrir Reader'));
          await tester.pumpAndSettle();
          final line = find.byType(ChordLyricLine);
          expect(line, findsOneWidget);
          expect(tester.widget<ChordLyricLine>(line).fontFamily, font);
          for (final offset in [-1, 2]) {
            final control = offset == -1 ? 'Meio tom abaixo (-1)' : 'Meio tom acima (+1)';
            for (var step = 0; step < (offset == -1 ? 1 : 3); step++) {
              await tester.tap(find.byTooltip(control));
              await tester.pumpAndSettle();
            }
            final first = find.descendant(of: line,
              matching: find.byKey(const ValueKey('reader-fragment-0')));
            final second = find.descendant(of: line,
              matching: find.byKey(const ValueKey('reader-fragment-1')));
            expect(tester.getTopLeft(first).dy, tester.getTopLeft(second).dy);
            final tiers = find.descendant(of: first, matching: find.byType(Text));
            expect(tester.widget<Text>(tiers.first).data, offset == -1 ? 'B' : 'D');
            expect(tester.widget<Text>(tiers.last).data, 'Es');
            for (final rich in find.descendant(of: line, matching: find.byType(RichText)).evaluate()) {
              final paragraph = rich.renderObject! as RenderParagraph;
              final text = paragraph.text.toPlainText();
              final boxes = paragraph.getBoxesForSelection(TextSelection(baseOffset: 0, extentOffset: text.length));
              expect(boxes.map((box) => box.top).toSet(), hasLength(1), reason: text);
              expect(paragraph.size.height, lessThan(15 * scale * 1.6));
              final bounds = tester.getRect(find.byWidget(rich.widget));
              expect(bounds.left, greaterThanOrEqualTo(16));
              expect(bounds.right, lessThanOrEqualTo(width - 16));
              expect(bounds.bottom, lessThan(1000));
            }
            expect(find.descendant(of: line, matching: find.byType(SelectionArea)), findsOneWidget);
            for (final progression in find.byType(MusicalProgressionLine).evaluate()) {
              // A bar row is cut only before a `|`; every piece stays on one line at the cifra's size.
              final pieces = find.descendant(of: find.byWidget(progression.widget),
                matching: find.byWidgetPredicate((w) => w is Text && w.textSpan != null));
              expect(pieces, findsWidgets);
              for (final piece in pieces.evaluate()) {
                expect(tester.getSize(find.byWidget(piece.widget)).height, lessThan(15 * scale * 1.6));
              }
              expect(find.descendant(of: find.byWidget(progression.widget),
                matching: find.byType(ChordTapTarget)), findsWidgets);
              expect(find.descendant(of: find.byWidget(progression.widget),
                matching: find.textContaining(offset == -1 ? 'B' : 'D')), findsWidgets);
            }
            expect(find.byType(MusicalProgressionLine), findsNWidgets(2));
            expect(tester.takeException(), isNull);
          }
          await openAa(tester);
          await tester.tap(find.byTooltip('Aumentar fonte'));
          await tester.pumpAndSettle();
          expect(tester.widget<ChordLyricLine>(line).fontSize, 16);
          expect(tester.takeException(), isNull);
          expect(repo.chord!.content, content);
        });
      }
    }
  }

  testWidgets(
    'OCR own-line chords retain columns above monospace lyrics in Arial mode',
    (tester) async {
      final chord = sampleChord.copyWith(
        content:
            '[Bb]       [Eb]      [F]\nA luz me guia pelo caminho\ne|--1---[5]--|',
      );
      repo.chord = chord;
      await tester.pumpWidget(
        buildApp(
          chordId: chord.id,
          initialChord: chord,
          chordFontOverride: 'Arial',
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
      expect(find.byType(MusicalProgressionLine), findsOneWidget);
      final row = tester.widget<Text>(
        find.descendant(
          of: find.byType(MusicalProgressionLine),
          matching: find.byWidgetPredicate(
            (w) => w is Text && w.textSpan != null,
          ),
        ),
      );
      // Chords are widget placeholders; the spacing between them is unchanged.
      expect(row.textSpan!.toPlainText(), '￼       ￼      ￼');
      for (final chordName in ['Bb', 'Eb', 'F']) {
        expect(find.text(chordName), findsOneWidget);
      }
      final lyrics = tester.widget<SelectableText>(
        find.byWidgetPredicate(
          (w) => w is SelectableText && w.data == 'A luz me guia pelo caminho',
        ),
      );
      expect(lyrics.style!.fontFamily, 'monospace');
      expect(
        find.byWidgetPredicate(
          (w) => w is SelectableText && w.data == 'e|--1---[5]--|',
        ),
        findsOneWidget,
      );
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();
      expect(
        find.byWidgetPredicate(
          (w) => w is SelectableText && w.data == 'e|--1---[5]--|',
        ),
        findsOneWidget,
      );
      expect(repo.chord!.content, chord.content);
      expect(tester.takeException(), isNull);
    },
  );
  for (final font in ['monospace', 'Arial']) {
    testWidgets('saved canonical progression uses inline renderer in $font mode', (tester) async {
      final chord = sampleChord.copyWith(content: 'Intro: (riff viol) [ ||: A | D | % :|| ]');
      repo.chord = chord;
      await tester.pumpWidget(buildApp(chordId: chord.id, initialChord: chord, chordFontOverride: font));
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
      expect(find.byType(MusicalProgressionLine), findsOneWidget);
      final line = tester.widget<MusicalProgressionLine>(find.byType(MusicalProgressionLine));
      expect(line.fontFamily, font);
      final pieces = tester.widgetList<Text>(find.descendant(of: find.byType(MusicalProgressionLine),
        matching: find.byWidgetPredicate((w) => w is Text && w.textSpan != null)));
      expect(pieces.map((t) => t.textSpan!.toPlainText()).join(), 'Intro: (riff viol)  ||: ￼ | ￼ | % :|| ');
      expect(find.text('A'), findsOneWidget);
      expect(find.text('D'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('annotations show in the accent color and can be hidden and shown again', (tester) async {
    final chord = sampleChord.copyWith(content: '[Refrão]\n{{2x}}\n{{Só voz}}[C]Santo [G]Senhor');
    repo.chord = chord;
    await tester.pumpWidget(buildApp(chordId: chord.id, initialChord: chord));
    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();
    expect(find.text('(2x)'), findsOneWidget);
    expect(find.textContaining('Só voz'), findsOneWidget);

    await openAa(tester);
    await tester.tap(find.byKey(const ValueKey('reader-annotations-toggle')));
    await tester.pumpAndSettle();
    expect(find.text('(2x)'), findsNothing);
    expect(find.textContaining('Só voz'), findsNothing);
    // The sheet itself stays: header, chords and lyric.
    expect(find.text('C'), findsWidgets);
    expect(find.text('G'), findsWidgets);
    expect(repo.chord!.content, chord.content);

    await tester.tap(find.byKey(const ValueKey('reader-annotations-toggle')));
    await tester.pumpAndSettle();
    expect(find.text('(2x)'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  for (final width in [320.0, 360.0, 393.0]) {
    for (final textScale in [1.0, 1.3]) {
      testWidgets('reader floating bar fits $width at ${textScale}x with every action', (tester) async {
        tester.view.devicePixelRatio = 1;
        tester.view.physicalSize = Size(width, 1000);
        tester.view.padding = const FakeViewPadding(left: 8, right: 8, bottom: 24);
        tester.view.viewPadding = const FakeViewPadding(left: 8, right: 8, bottom: 24);
        addTearDown(tester.view.resetViewPadding);
        addTearDown(tester.view.resetDevicePixelRatio);
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetPadding);
        final chord = sampleChord.copyWith(originalKey: 'F#m', content: List.filled(40, '[G#m7]a[C#m7]mor [A7M/9]e [F#/A#]fé').join('\n'));
        repo.chord = chord;
        await tester.pumpWidget(buildApp(chordId: chord.id, initialChord: chord,
          chordFontOverride: 'Georgia', textScale: textScale));
        await tester.tap(find.text('Abrir Reader'));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Meio tom acima (+1)'));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Meio tom acima (+1)'));
        await tester.pumpAndSettle();
        expect(keyChip('G#m'), findsOneWidget);
        // Start the scrolling so the speed button is on the bar too; a tap on the lyric brings the bar back.
        await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
        await settleBar(tester);
        // The title is plain text: a tap there is a tap on the lyric area, away from every chord.
        await tester.tapAt(Offset(width / 2, 28));
        await settleBar(tester);
        final controls = [
          find.byTooltip('Meio tom abaixo (-1)'), find.byTooltip('Meio tom acima (+1)'),
          find.byKey(const ValueKey('reader-key-chip')), find.byKey(const ValueKey('reader-speed')),
          find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')),
          find.byKey(const ValueKey('reader-aa')), find.byKey(const ValueKey('smart_chord_fullscreen_button')),
        ];
        for (final control in controls) {
          final bounds = tester.getRect(control);
          expect(bounds.left, greaterThanOrEqualTo(8));
          expect(bounds.right, lessThanOrEqualTo(width - 8));
          expect(bounds.top, greaterThanOrEqualTo(0));
          expect(bounds.bottom, lessThan(1000 - 24));
          // 44 px; only the 320 px screens scale the bar down (to ~75%) so that every action stays on it.
          expect(bounds.width, greaterThanOrEqualTo(32));
          expect(bounds.height, greaterThanOrEqualTo(32));
          expect(control.hitTestable(), findsOneWidget);
        }
        await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
        await settleBar(tester);
        await openAa(tester);
        await tester.tap(find.byKey(const ValueKey('reader-font-Georgia')));
        await tester.pumpAndSettle();
        await tester.tapAt(const Offset(2, 2));
        await tester.pumpAndSettle();
        await tester.tap(find.byTooltip('Meio tom abaixo (-1)'));
        await settleBar(tester);
        expect(keyChip('Gm'), findsOneWidget);
        expect(tester.takeException(), isNull);
        expect(repo.chord!.content, chord.content);
      });
    }
  }

  testWidgets('the PDF preview shows the pages of the real PDF drawn by the platform, with its page count', (tester) async {
    const testChannel = MethodChannel('com.louvaio.mobile/pdf_export_preview_test');
    final renderCalls = <MethodCall>[];
    final png = base64Decode(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(testChannel, (call) async {
      if (call.method != 'renderPdfPages') return null;
      renderCalls.add(call);
      return <Uint8List>[png, png, png];
    });
    addTearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(testChannel, null);
    });
    final chord = sampleChord.copyWith(content: '[G]Linha um', capo: 2);
    repo.chord = chord;

    await tester.pumpWidget(buildApp(
      chordId: chord.id,
      initialChord: chord,
      pdfExporterOverride: const SmartChordPdfExporter(channel: testChannel),
    ));
    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('reader_capo')), findsOneWidget);
    expect(find.text('Capo: 2ª casa'), findsOneWidget);

    await tapPdfPreview(tester);
    await tester.pumpAndSettle();

    expect(renderCalls, isNotEmpty);
    final sent = renderCalls.first.arguments['bytes'] as Uint8List;
    expect(latin1.decode(sent.sublist(0, 5)), '%PDF-');
    expect(find.text('Página 1 de 3'), findsOneWidget);
    expect(find.byKey(const ValueKey('pdf_rendered_page_1')), findsOneWidget);
    expect(find.byKey(const ValueKey('pdf_sheet_page_1')), findsNothing);

    final before = renderCalls.length;
    await tester.enterText(find.byKey(const ValueKey('pdf_marker_input')), 'Culto');
    await tester.pumpAndSettle();
    expect(renderCalls.length, greaterThan(before), reason: 'the marker is part of the PDF, so it is drawn again');

    await tester.tap(find.byKey(const ValueKey('pdf_next_page_button')));
    await tester.pumpAndSettle();
    expect(find.text('Página 2 de 3'), findsOneWidget);
    expect(find.byKey(const ValueKey('pdf_rendered_page_2')), findsOneWidget);
  });

  testWidgets('PDF sheet preview paginates long chords and renders custom top marker on page 1 only', (tester) async {
    final longLines = List.generate(25, (i) => '[G]Linha ${i + 1} [D]com acordes').join('\n');
    final chord = sampleChord.copyWith(content: longLines, capo: 2);
    repo.chord = chord;

    await tester.pumpWidget(buildApp(chordId: chord.id, initialChord: chord));
    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    await tapPdfPreview(tester);
    await tester.pumpAndSettle();

    expect(find.text('Visualização de Folha / PDF'), findsOneWidget);
    expect(find.byKey(const ValueKey('pdf_page_indicator')), findsOneWidget);
    expect(find.text('Página 1 de 2'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('pdf_marker_input')), 'Culto de Domingo');
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('pdf_top_marker_badge')), findsOneWidget);
    expect(find.text('Culto de Domingo'), findsWidgets);

    await tester.tap(find.byKey(const ValueKey('pdf_next_page_button')));
    await tester.pumpAndSettle();

    expect(find.text('Página 2 de 2'), findsOneWidget);
    expect(find.byKey(const ValueKey('pdf_top_marker_badge')), findsNothing);
  });

  testWidgets(
    'PDF share and print buttons export real PDF bytes, handle failures, and dispose marker controller safely',
    (tester) async {
      const testChannel = MethodChannel('com.louvaio.mobile/pdf_export_widget_test');
      final recordedCalls = <MethodCall>[];
      var shouldFail = false;

      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(testChannel, (call) async {
        if (call.method == 'renderPdfPages') return null; // the preview falls back to the widget sheet
        recordedCalls.add(call);
        if (shouldFail) {
          throw PlatformException(code: 'PDF_ERROR', message: 'Falha simulada');
        }
        return {'status': 'ok'};
      });
      addTearDown(() {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
            .setMockMethodCallHandler(testChannel, null);
      });

      final chord = sampleChord.copyWith(
        originalKey: 'G',
        content: '[G]Tu és [D/F#]Deus',
      );
      repo.chord = chord;

      await tester.pumpWidget(
        buildApp(
          chordId: chord.id,
          initialChord: chord,
          pdfExporterOverride: const SmartChordPdfExporter(channel: testChannel),
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      // Transpose +2 semitones (G -> A) before opening PDF preview
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();

      await tapPdfPreview(tester);
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const ValueKey('pdf_marker_input')), 'Vigilia');
      await tester.pumpAndSettle();

      // Share real PDF
      await tester.tap(find.byKey(const ValueKey('pdf_share_button')));
      await tester.pumpAndSettle();

      expect(recordedCalls, hasLength(1));
      expect(recordedCalls[0].method, 'sharePdf');
      expect(recordedCalls[0].arguments['fileName'], 'Oceanos.pdf');
      final sharedBytes = recordedCalls[0].arguments['bytes'] as Uint8List;
      final sharedPdfText = latin1.decode(sharedBytes);
      expect(sharedPdfText, startsWith('%PDF-1.4'));
      expect(sharedPdfText, contains('%%EOF'));
      expect(sharedPdfText, contains('(Vigilia) Tj'));
      expect(sharedPdfText, contains('(Tom:) Tj'));
      expect(sharedPdfText, contains('(A) Tj'));

      // Print real PDF
      await tester.tap(find.byKey(const ValueKey('pdf_print_button')));
      await tester.pumpAndSettle();

      expect(recordedCalls, hasLength(2));
      expect(recordedCalls[1].method, 'printPdf');
      expect(recordedCalls[1].arguments['jobName'], 'Oceanos (A)');

      // Error handling displays SnackBar cleanly without crashing
      shouldFail = true;
      await tester.tap(find.byKey(const ValueKey('pdf_share_button')));
      await tester.pumpAndSettle();
      expect(
        find.text('Não foi possível exportar/compartilhar o arquivo PDF.'),
        findsOneWidget,
      );

      // Close sheet and reopen to verify markerController.dispose() does not leak or crash
      await tester.tap(find.byTooltip('Fechar visualização'));
      await tester.pumpAndSettle();
      await tapPdfPreview(tester);
      await tester.pumpAndSettle();
      expect(find.text('Visualização de Folha / PDF'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  group('auto-scroll, speed and fullscreen', () {
    final longChord = sampleChord.copyWith(
      content: List.generate(
        60,
        (i) => '[G]Linha numero ${i + 1} de louvor e adoração contínua',
      ).join('\n'),
    );

    Future<void> openLong(WidgetTester tester) async {
      repo.chord = longChord;
      await tester.pumpWidget(buildApp(chordId: longChord.id, initialChord: longChord));
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
    }

    ScrollController sheetController(WidgetTester tester) =>
        tester.widget<SingleChildScrollView>(find.byKey(const ValueKey('reader-scroll'))).controller!;

    Future<void> run(WidgetTester tester, int frames, {int ms = 16}) async {
      for (var i = 0; i < frames; i++) {
        await tester.pump(Duration(milliseconds: ms));
      }
    }

    testWidgets('speed control is the same in Aa and in the bar panel, with commas and bounds', (tester) async {
      await openLong(tester);
      await openAa(tester);
      expect(find.byKey(const ValueKey('auto-scroll-speed-value')), findsOneWidget);
      expect(tester.widget<Text>(find.byKey(const ValueKey('auto-scroll-speed-value'))).data, '1x');
      await tester.tap(find.byKey(const ValueKey('auto-scroll-speed-plus')));
      await tester.pump();
      expect(tester.widget<Text>(find.byKey(const ValueKey('auto-scroll-speed-value'))).data, '1,05x');
      await tester.tap(find.byKey(const ValueKey('auto-scroll-speed-preset-0.75')));
      await tester.pump();
      expect(tester.widget<Text>(find.byKey(const ValueKey('auto-scroll-speed-value'))).data, '0,75x');
      final slider = tester.widget<Slider>(find.byKey(const ValueKey('auto-scroll-speed-slider')));
      expect(slider.min, 0.25);
      expect(slider.max, 3);
      expect(slider.divisions, 55);
      expect(slider.semanticFormatterCallback!(1.25), 'Velocidade 1,25x');
      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();

      // Without scrolling there is no speed button on the bar.
      expect(find.byKey(const ValueKey('reader-speed')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      expect(find.byKey(const ValueKey('reader-speed')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('reader-speed')), matching: find.text('0,75x')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('reader-speed')));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('reader-speed-control-preset-2.0')));
      await tester.pump();
      expect(tester.widget<Text>(find.byKey(const ValueKey('reader-speed-control-value'))).data, '2x');
      await tester.tapAt(const Offset(2, 2));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('1x moves 30 px/s scaled by the lyric size, by elapsed time', (tester) async {
      await openLong(tester);
      final controller = sheetController(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      final start = controller.offset;
      // 1 second at 60 Hz.
      await run(tester, 63);
      final moved60 = controller.offset - start;
      // 15px lyric: 30 * 15 / 17 = 26.5 px/s.
      expect(moved60, closeTo(26.5, 2.5));
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      controller.jumpTo(0);
      await tester.pump();
      // The same second at 120 Hz travels the same distance.
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await run(tester, 125, ms: 8);
      expect(controller.offset, closeTo(moved60, 2.5));
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('the screen stays on while scrolling and in fullscreen, and is released on pause, exit and minimize', (tester) async {
      await openLong(tester);
      expect(wakelock.on, isFalse);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await tester.pump();
      expect(wakelock.on, isTrue);
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      expect(wakelock.on, isFalse);

      // Fullscreen keeps it on even without scrolling.
      await tester.tap(find.byKey(const ValueKey('smart_chord_fullscreen_button')));
      await settleBar(tester);
      expect(find.byKey(const ValueKey('reader-title')), findsNothing);
      expect(wakelock.on, isTrue);

      // Minimized: released; back in front: on again (still fullscreen).
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      expect(wakelock.on, isFalse);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      expect(wakelock.on, isTrue);

      await tester.tap(find.byKey(const ValueKey('smart_chord_fullscreen_button')));
      await settleBar(tester);
      expect(find.byKey(const ValueKey('reader-title')), findsOneWidget);
      expect(wakelock.on, isFalse);

      // Leaving the reader while scrolling releases it too.
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await tester.pump();
      expect(wakelock.on, isTrue);
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('reader-back')));
      await tester.pumpAndSettle();
      expect(wakelock.on, isFalse);
      expect(tester.takeException(), isNull);
    });

    testWidgets('minimizing pauses the scrolling', (tester) async {
      await openLong(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await run(tester, 5);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      final paused = sheetController(tester).offset;
      await run(tester, 10);
      expect(sheetController(tester).offset, paused);
      expect(wakelock.on, isFalse);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await settleBar(tester);
      expect(find.byTooltip('Retomar rolagem'), findsOneWidget);
    });

    testWidgets('the bar steps aside when scrolling down and while scrolling by itself, and returns on a tap or scrolling up', (tester) async {
      await openLong(tester);
      bool hidden() => tester.widget<AnimatedOpacity>(find.ancestor(
          of: find.byKey(const ValueKey('reader-floating-bar')),
          matching: find.byType(AnimatedOpacity))).opacity == 0;
      expect(hidden(), isFalse);

      await tester.drag(find.byKey(const ValueKey('reader-scroll')), const Offset(0, -400));
      await settleBar(tester);
      expect(hidden(), isTrue);

      await tester.drag(find.byKey(const ValueKey('reader-scroll')), const Offset(0, 120));
      await settleBar(tester);
      expect(hidden(), isFalse);

      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      expect(hidden(), isTrue);
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      expect(hidden(), isFalse);
      await tester.pump(const Duration(milliseconds: 2600));
      expect(hidden(), isTrue);
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('the bar stays when a screen reader is on', (tester) async {
      repo.chord = longChord;
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(accessibleNavigation: true);
      addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
      await tester.pumpWidget(buildApp(chordId: longChord.id, initialChord: longChord));
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();
      await tester.drag(find.byKey(const ValueKey('reader-scroll')), const Offset(0, -400));
      await settleBar(tester);
      final fade = tester.widget<AnimatedOpacity>(find.ancestor(
          of: find.byKey(const ValueKey('reader-floating-bar')),
          matching: find.byType(AnimatedOpacity)));
      expect(fade.opacity, 1);
    });

    testWidgets('the key and speed chips can be activated by a screen reader', (tester) async {
      final handle = tester.ensureSemantics();
      await openLong(tester);
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      await tester.tapAt(const Offset(796, 300));
      await settleBar(tester);
      for (final key in ['reader-key-chip', 'reader-speed']) {
        final node = tester.getSemantics(find.byKey(ValueKey(key)));
        expect(node.getSemanticsData().hasAction(SemanticsAction.tap), isTrue, reason: key);
      }
      await tester.tap(find.byKey(const ValueKey('smart_chord_autoscroll_toggle_button')));
      await settleBar(tester);
      handle.dispose();
    });

    testWidgets('the last line stays clear of the bar', (tester) async {
      await openLong(tester);
      final controller = sheetController(tester);
      controller.jumpTo(controller.position.maxScrollExtent);
      await settleBar(tester);
      final last = tester.getRect(find.text('contínua').last);
      final bar = tester.getRect(find.byKey(const ValueKey('reader-floating-bar')));
      expect(last.bottom, lessThanOrEqualTo(bar.top));
    });

    testWidgets('the speed is remembered per cifra and the last one is the default', (tester) async {
      await openLong(tester);
      await openAa(tester);
      await tester.tap(find.byKey(const ValueKey('auto-scroll-speed-preset-1.5')));
      await tester.pump();
      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getString('louvaio_chord_scroll_speed_chord_sc-1_user_user-a'), '1.5');
      expect(prefs.getString('louvaio_chord_scroll_speed_last_user_user-a'), '1.5');
    });

    testWidgets('fullscreen hides the header and the exit is on the bar', (tester) async {
      await openLong(tester);
      expect(find.byKey(const ValueKey('reader-title')), findsOneWidget);
      expect(find.byKey(const ValueKey('reader-back')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('smart_chord_fullscreen_button')));
      await settleBar(tester);
      expect(find.byKey(const ValueKey('reader-title')), findsNothing);
      expect(find.byTooltip('Sair da tela cheia'), findsOneWidget);
      await tester.tap(find.byTooltip('Sair da tela cheia'));
      await settleBar(tester);
      expect(find.byKey(const ValueKey('reader-title')), findsOneWidget);
      expect(find.byType(AppBar), findsNothing);
    });
  });

  testWidgets(
    'SmartChordReaderScreen displays pending version classification banner and active linked version name',
    (tester) async {
      repo.chord = sampleChord;
      linkRepo.linkToReturn = const SmartChordRepertoireLink(
        link: null,
        pendingLink: SmartChordSongLink(
          id: 'u_sc_min',
          userId: 'user-1',
          smartChordId: 'sc-1',
          ministryId: 'min-alpha',
          songId: 'song-1',
          versionId: null,
          linkStatus: 'pending_classification',
          pendingReason: 'legacy_ambiguous',
        ),
        song: SmartChordSongSummary(
          id: 'song-1',
          ministryId: 'min-alpha',
          title: 'Oceanos',
          versions: [
            SmartChordSongVersionSummary(id: 'v1', name: 'Original'),
            SmartChordSongVersionSummary(id: 'v2', name: 'Ao Vivo'),
          ],
        ),
        requiresVersionSelection: true,
      );

      await tester.pumpWidget(
        buildApp(chordId: sampleChord.id, initialChord: sampleChord),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('smart_chord_pending_classification_banner')),
        findsOneWidget,
      );
      expect(
        find.byKey(const ValueKey('smart_chord_classify_version_button')),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'SmartChordReaderScreen displays linked version name when version link is active',
    (tester) async {
      repo.chord = sampleChord;
      linkRepo.linkToReturn = const SmartChordRepertoireLink(
        link: SmartChordSongLink(
          id: 'u_sc_min',
          userId: 'user-1',
          smartChordId: 'sc-1',
          ministryId: 'min-alpha',
          songId: 'song-1',
          versionId: 'v2',
          linkStatus: 'active',
        ),
        song: SmartChordSongSummary(
          id: 'song-1',
          ministryId: 'min-alpha',
          title: 'Oceanos',
          versions: [
            SmartChordSongVersionSummary(id: 'v1', name: 'Original'),
            SmartChordSongVersionSummary(id: 'v2', name: 'Ao Vivo'),
          ],
        ),
      );

      await tester.pumpWidget(
        buildApp(chordId: sampleChord.id, initialChord: sampleChord),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(find.text('Vinculada: Oceanos'), findsOneWidget);
      expect(find.text('Versão: Ao Vivo'), findsOneWidget);
    },
  );

  testWidgets(
    'member RBAC hides Vincular, Classificar versão and Desvincular options while keeping personal reading/editing',
    (tester) async {
      repo.chord = sampleChord;

      FakeMinistryContextNotifier memberMinistryNotifier() =>
          FakeMinistryContextNotifier(
            const MinistryContextState(
              status: MinistryBootstrapStatus.ready,
              selectedMinistry:
                  Ministry(id: 'min-alpha', name: 'Alpha', role: 'member'),
            ),
          );

      // 1. Unlinked personal chord for member -> hides Vincular banner, keeps Edit/Delete for owner
      linkRepo.linkToReturn = const SmartChordRepertoireLink(link: null);

      await tester.pumpWidget(
        buildApp(
          scopeKey: const ValueKey('member_rbac_step_1'),
          chordId: sampleChord.id,
          initialChord: sampleChord,
          authOverride: FakeAuthNotifier(),
          ministryOverride: memberMinistryNotifier(),
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(find.text('Vincular'), findsNothing);
      expect(find.text('Não vinculada ao repertório ativo'), findsNothing);
      expect(find.byTooltip('Editar Cifra'), findsOneWidget);
      await openMoreMenu(tester);
      expect(find.byKey(const ValueKey('reader-delete')), findsOneWidget);
      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();

      // 2. Linked chord opened with member role -> shows read-only link info without Opções de vínculo menu
      linkRepo.linkToReturn = const SmartChordRepertoireLink(
        link: SmartChordSongLink(
          id: 'u_sc_min',
          userId: 'user-a',
          smartChordId: 'sc-1',
          ministryId: 'min-alpha',
          songId: 'song-1',
          versionId: 'v2',
          linkStatus: 'active',
        ),
        song: SmartChordSongSummary(
          id: 'song-1',
          ministryId: 'min-alpha',
          title: 'Oceanos',
          versions: [
            SmartChordSongVersionSummary(id: 'v2', name: 'Ao Vivo'),
          ],
        ),
      );
      await tester.pumpWidget(
        buildApp(
          scopeKey: const ValueKey('member_rbac_step_2'),
          chordId: sampleChord.id,
          initialChord: sampleChord,
          authOverride: FakeAuthNotifier(),
          ministryOverride: memberMinistryNotifier(),
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(find.text('Vinculada: Oceanos'), findsOneWidget);
      expect(find.byTooltip('Opções de vínculo'), findsNothing);
      expect(find.text('Desvincular'), findsNothing);

      // 3. Pending classification for member -> hides banner and Classificar versão button
      linkRepo.linkToReturn = const SmartChordRepertoireLink(
        link: null,
        pendingLink: SmartChordSongLink(
          id: 'u_sc_min',
          userId: 'user-a',
          smartChordId: 'sc-1',
          ministryId: 'min-alpha',
          songId: 'song-1',
          versionId: null,
          linkStatus: 'pending_classification',
          pendingReason: 'legacy_ambiguous',
        ),
        song: SmartChordSongSummary(
          id: 'song-1',
          ministryId: 'min-alpha',
          title: 'Oceanos',
          versions: [
            SmartChordSongVersionSummary(id: 'v1', name: 'Original'),
            SmartChordSongVersionSummary(id: 'v2', name: 'Ao Vivo'),
          ],
        ),
        requiresVersionSelection: true,
      );
      await tester.pumpWidget(
        buildApp(
          scopeKey: const ValueKey('member_rbac_step_3'),
          chordId: sampleChord.id,
          initialChord: sampleChord,
          authOverride: FakeAuthNotifier(),
          ministryOverride: memberMinistryNotifier(),
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('smart_chord_pending_classification_banner')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('smart_chord_classify_version_button')),
        findsNothing,
      );

      // 4. Fail-closed when owner userId on chord is missing/blank even for admin
      final missingOwnerChord = sampleChord.copyWith(userId: '');
      repo.chord = missingOwnerChord;
      linkRepo.linkToReturn = const SmartChordRepertoireLink(link: null);
      await tester.pumpWidget(
        buildApp(
          scopeKey: const ValueKey('member_rbac_step_4'),
          chordId: missingOwnerChord.id,
          initialChord: missingOwnerChord,
          authOverride: FakeAuthNotifier(),
          ministryOverride: FakeMinistryContextNotifier(),
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      expect(find.byTooltip('Editar Cifra'), findsNothing);
      await openMoreMenu(tester);
      expect(find.byKey(const ValueKey('reader-delete')), findsNothing);
      expect(find.byKey(const ValueKey('smart_chord_pdf_preview_button')), findsOneWidget);
      await tester.tapAt(const Offset(2, 2));
      await tester.pumpAndSettle();
      expect(find.text('Vincular'), findsNothing);
    },
  );

  testWidgets(
    'tapping chord in SmartChordReaderScreen opens ChordPianoDiagramSheet for transposed chord, dismisses cleanly, and preserves scroll position without mutating chord content',
    (tester) async {
      repo.chord = sampleChord; // '[C]Tu és [G]Deus'
      await tester.pumpWidget(
        buildApp(
          chordId: sampleChord.id,
          initialChord: sampleChord,
        ),
      );
      await tester.tap(find.text('Abrir Reader'));
      await tester.pumpAndSettle();

      // Transpose +2: C -> D, G -> A
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Meio tom acima (+1)'));
      await tester.pumpAndSettle();

      expect(find.descendant(of: find.byType(ChordLyricLine), matching: find.text('D')), findsOneWidget);
      expect(find.text('A'), findsOneWidget);

      // Near miss, 18 dp above transposed chord D: the screen's 44 dp area
      await tester.tapAt(tester.getCenter(find.descendant(of: find.byType(ChordLyricLine), matching: find.text('D'))) - const Offset(0, 18));
      await tester.pumpAndSettle();

      // Verify ChordPianoDiagramSheet opens
      expect(find.byType(ChordPianoDiagramSheet), findsOneWidget);
      expect(find.text('Maior'), findsOneWidget);
      expect(find.text('D — Fundamental (1ª)'), findsOneWidget);
      // The analysis key is the key on screen, with no selection needed.
      expect(
        find.text(
          'Tom de análise: ${SmartChordParser.transposeKey(sampleChord.originalKey, 2)}',
        ),
        findsOneWidget,
      );

      // Dismiss modal
      final closeBtn = find.byTooltip('Fechar diagrama');
      expect(closeBtn, findsOneWidget);
      await tester.tap(closeBtn);
      await tester.pumpAndSettle();

      // Modal is gone, reader is intact with transposed chord and preserved content
      expect(find.byType(ChordPianoDiagramSheet), findsNothing);
      expect(find.descendant(of: find.byType(ChordLyricLine), matching: find.text('D')), findsOneWidget);
      expect(find.text('A'), findsOneWidget);
      expect(repo.chord!.content, '[C]Tu és [G]Deus'); // unmutated!
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('tapping a chord pauses auto-scroll before opening the diagram',
      (tester) async {
    final longChord = SmartChord(
      id: sampleChord.id,
      userId: sampleChord.userId,
      title: sampleChord.title,
      originalKey: sampleChord.originalKey,
      content: List.filled(60, '[C]Tu és [G]Deus').join('\n'),
      createdAt: sampleChord.createdAt,
      updatedAt: sampleChord.updatedAt,
    );
    repo.chord = longChord;
    await tester.pumpWidget(
      buildApp(chordId: longChord.id, initialChord: longChord),
    );
    await tester.tap(find.text('Abrir Reader'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Rolagem automática'));
    for (var i = 0; i < 32; i++) {
      await tester.pump(const Duration(milliseconds: 16));
    }
    expect(find.byTooltip('Pausar rolagem'), findsOneWidget);
    // The sheet scroll view (lines may have their own horizontal scrollers).
    final sheet = tester
        .widget<SingleChildScrollView>(find.byWidgetPredicate((w) =>
            w is SingleChildScrollView &&
            w.physics is AlwaysScrollableScrollPhysics))
        .controller!;
    expect(sheet.offset, greaterThan(0));

    await tester.tap(find.text('C').at(5));
    await tester.pumpAndSettle();
    expect(find.byType(ChordPianoDiagramSheet), findsOneWidget);
    final paused = sheet.offset;
    await tester.pump(const Duration(milliseconds: 500));
    expect(sheet.offset, paused);

    await tester.tap(find.byTooltip('Fechar diagrama'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Pausar rolagem'), findsNothing);
    expect(tester.takeException(), isNull);
  });
}
