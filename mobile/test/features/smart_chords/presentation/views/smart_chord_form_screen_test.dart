import 'package:louvaio_mobile/features/smart_chords/presentation/widgets/musical_progression_line.dart';
import 'dart:async';
import 'package:firebase_auth/firebase_auth.dart' hide AuthProvider;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/auth/data/auth_repository.dart';
import 'package:louvaio_mobile/features/auth/domain/auth_user.dart';
import 'package:louvaio_mobile/features/auth/presentation/controllers/auth_controller.dart';
import 'package:louvaio_mobile/features/ministry_context/data/ministry_repository.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/features/smart_chords/data/smart_chord_draft_store.dart';
import 'package:louvaio_mobile/features/smart_chords/data/smart_chord_repository.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_import.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/controllers/smart_chord_editor_mode.dart';
import 'package:louvaio_mobile/features/smart_chords/presentation/views/smart_chord_form_screen.dart';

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
  Map<String, dynamic>? lastCreatedPayload;
  Map<String, dynamic>? lastUpdatedPayload;
  Exception? errorToThrow;
  Completer<void>? createCompleter;
  int createCallCount = 0;

  @override
  Future<List<SmartChord>> getSmartChords({String? search, int? page, int? limit}) async => [];

  @override
  Future<List<SmartChord>> getSmartChordsBySong(String songId) async => [];

  @override
  Future<SmartChord> getSmartChordById(String id) async => throw UnimplementedError();

  @override
  Future<SmartChord> createSmartChord(Map<String, dynamic> payload) async {
    createCallCount++;
    if (createCompleter != null) await createCompleter!.future;
    if (errorToThrow != null) throw errorToThrow!;
    lastCreatedPayload = payload;
    return SmartChord(
      id: 'sc-created',
      userId: 'user-a',
      title: payload['title'] as String,
      originalKey: payload['original_key'] as String,
      content: payload['content'] as String,
      songId: payload['song_id'] as String?,
      artistId: payload['artist_id'] as String?,
      createdAt: '',
      updatedAt: '',
    );
  }

  @override
  Future<SmartChord> updateSmartChord(String id, Map<String, dynamic> payload) async {
    if (errorToThrow != null) throw errorToThrow!;
    lastUpdatedPayload = payload;
    return SmartChord(
      id: id,
      userId: 'user-a',
      title: payload['title'] as String,
      originalKey: payload['original_key'] as String,
      content: payload['content'] as String,
      songId: payload['song_id'] as String?,
      artistId: payload['artist_id'] as String?,
      sourceUrl: payload['source_url'] as String?,
      displayedKey: payload['displayed_key'] as String?,
      capo: payload['capo'] as int?,
      createdAt: '',
      updatedAt: '',
    );
  }

  @override
  Future<void> deleteSmartChord(String id) async {}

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
    lastImportedText = text;
    return SmartChordImportDraft(
      title: 'Draft',
      content: importContent,
      warnings: const [],
      sourceType: 'text',
    );
  }

  String importContent = '';
  String? lastImportedText;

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
  ) async => throw UnimplementedError('Captured URL import is unsupported by this fake.');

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

void main() {
  late FakeSmartChordRepo repo;
  late FakeAuthNotifier authNotifier;
  late FakeMinistryContextNotifier ministryNotifier;
  late InMemorySmartChordDraftStore draftStore;

  setUp(() {
    draftStore = InMemorySmartChordDraftStore();
    repo = FakeSmartChordRepo();
    authNotifier = FakeAuthNotifier();
    ministryNotifier = FakeMinistryContextNotifier();
  });

  Widget buildApp({
    SmartChord? initialChord,
    String? prefillSongId,
    String? prefillSongTitle,
    String? prefillArtistId,
    String? prefillArtistName,
    String? prefillKey,
    // Most tests drive the bracket text field, so Text mode is pinned unless asked otherwise.
    bool visualMode = false,
  }) {
    return ProviderScope(
      overrides: [
        smartChordVisualModeProvider.overrideWith((ref) => visualMode),
        smartChordRepositoryProvider.overrideWithValue(repo),
        smartChordDraftStoreProvider.overrideWithValue(draftStore),
        authNotifierProvider.overrideWith((ref) => authNotifier),
        ministryContextNotifierProvider.overrideWith((ref) => ministryNotifier),
      ],
      child: MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (ctx) => ElevatedButton(
              onPressed: () {
                Navigator.of(ctx).push(
                  MaterialPageRoute(
                    builder: (_) => SmartChordFormScreen(
                      initialChord: initialChord,
                      prefillSongId: prefillSongId,
                      prefillSongTitle: prefillSongTitle,
                      prefillArtistId: prefillArtistId,
                      prefillArtistName: prefillArtistName,
                      prefillKey: prefillKey,
                    ),
                  ),
                );
              },
              child: const Text('Abrir Form'),
            ),
          ),
        ),
      ),
    );
  }

  // The ⋯ menu of the bar: mode, paste and preview.
  Future<void> chooseFromMenu(WidgetTester tester, String label) async {
    await tester.tap(find.byKey(const ValueKey('smart_chord_more_menu')));
    await tester.pumpAndSettle();
    await tester.tap(find.text(label));
    await tester.pumpAndSettle();
  }

  testWidgets('validates required fields on submission', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    // Tap save without filling fields
    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();

    expect(find.text('Título é obrigatório.'), findsOneWidget);
    expect(find.text('Conteúdo da cifra é obrigatório.'), findsOneWidget);
    expect(repo.lastCreatedPayload, isNull);
  });

  testWidgets('fills form and creates smart chord successfully', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Grande é o Senhor');
    await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), '[A]Grande é o [D]Senhor');
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();

    expect(repo.lastCreatedPayload, isNotNull);
    expect(repo.lastCreatedPayload!['title'], 'Grande é o Senhor');
    expect(repo.lastCreatedPayload!['content'], '[A]Grande é o [D]Senhor');
  });

  testWidgets('Visual mode: opens by default, requires content, places a chord and saves the bracket text', (tester) async {
    tester.view.physicalSize = const Size(1200, 2000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(buildApp(visualMode: true));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_visual_editor')), findsOneWidget);
    expect(find.byKey(const ValueKey('smart_chord_content_field')), findsNothing);

    // No content yet: the save is refused with the same message as in Text mode.
    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Santo');
    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();
    expect(find.text('Conteúdo da cifra é obrigatório.'), findsOneWidget);
    expect(repo.lastCreatedPayload, isNull);

    // Write the lyric in Text mode, come back to Visual and place a chord.
    await chooseFromMenu(tester, 'Editar como texto');
    await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), 'Santo Senhor');
    await chooseFromMenu(tester, 'Editar visualmente');
    await tester.tap(find.text('Se'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_G')));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();
    expect(repo.lastCreatedPayload!['content'], 'Santo [G]Senhor');
  });

  testWidgets('Paste: converts through the API, previews, and applies only on confirmation', (tester) async {
    tester.view.physicalSize = const Size(1000, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    repo.importContent = '[G]Santo Se[D]nhor';
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await chooseFromMenu(tester, 'Colar cifra');
    expect(find.byKey(const ValueKey('paste_input')), findsOneWidget);
    final convert = find.byKey(const ValueKey('paste_convert'));
    expect(tester.widget<FilledButton>(convert).onPressed, isNull);

    await tester.enterText(find.byKey(const ValueKey('paste_input')), 'G       D\nSanto Senhor');
    await tester.pump();
    await tester.tap(convert);
    await tester.pumpAndSettle();
    expect(repo.lastImportedText, 'G       D\nSanto Senhor');
    expect(find.byKey(const ValueKey('paste_preview')), findsOneWidget);
    expect(find.textContaining('G       D'), findsOneWidget);
    // Nothing reached the form yet.
    expect(tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field'))).controller!.text, isEmpty);

    await tester.tap(find.byKey(const ValueKey('paste_apply')));
    await tester.pumpAndSettle();
    expect(tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field'))).controller!.text, '[G]Santo Se[D]nhor');
  });

  for (final scale in [1.3, 2.0]) {
    testWidgets('The bar (status, undo/redo, Concluir and the menu) fits a 360 dp phone at ${scale}x text without overflow', (tester) async {
      tester.view.physicalSize = const Size(360, 1800);
      tester.view.devicePixelRatio = 1;
      tester.platformDispatcher.textScaleFactorTestValue = scale;
      addTearDown(tester.view.reset);
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await tester.pumpWidget(buildApp(visualMode: true));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('visual_undo')), findsOneWidget);
      expect(find.byKey(const ValueKey('smart_chord_save_button')), findsOneWidget);
      expect(find.byKey(const ValueKey('smart_chord_more_menu')), findsOneWidget);
      expect(find.byKey(const ValueKey('smart_chord_status')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('Concluir in the preview goes back to the form and validates it', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();
    await chooseFromMenu(tester, 'Visualizar prévia');
    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();
    expect(find.text('Título é obrigatório.'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a new cifra of one song never receives the draft of a new cifra of another', (tester) async {
    await draftStore.save('user-a', 'new:song-x:', const SmartChordDraft(
      title: 'Da música X', artist: '', key: 'C', content: 'X',
    ));
    await tester.pumpWidget(buildApp(prefillSongId: 'song-y', prefillSongTitle: 'Música Y'));
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();
    expect(find.text('Recuperamos o que você não tinha salvo.'), findsNothing);
  });

  testWidgets('Paste: cancel leaves the content alone and an empty conversion shows a message', (tester) async {
    tester.view.physicalSize = const Size(1000, 1800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    repo.importContent = '';
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await chooseFromMenu(tester, 'Colar cifra');
    await tester.enterText(find.byKey(const ValueKey('paste_input')), 'texto sem cifra');
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('paste_convert')));
    await tester.pumpAndSettle();
    expect(find.text('Não encontrei uma cifra nesse texto.'), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('paste_cancel')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('paste_input')), findsNothing);
    expect(tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field'))).controller!.text, isEmpty);
  });

  testWidgets('quick harmonic field chip inserts chord brackets', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    // Default key is C, so [C], [Dm], etc. are visible in quick chips
    await tester.tap(find.widgetWithText(ActionChip, 'Dm'));
    await tester.pumpAndSettle();

    final contentField = tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field')));
    expect(contentField.controller!.text, contains('[Dm]'));
  });

  // R2-10: Widget privacy test
  testWidgets('User A enters private draft -> auth logout occurs -> route closes immediately and draft is destroyed', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Segredo de Louvor User A');
    await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), '[D]Letra Confidencial de User A');
    await tester.pumpAndSettle();

    expect(find.text('Segredo de Louvor User A'), findsWidgets);

    // Logout occurs / session changes
    authNotifier.logout();
    await tester.pumpAndSettle();

    // Form route is closed and draft is not displayed
    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsNothing);
    expect(find.text('Segredo de Louvor User A'), findsNothing);
    expect(find.text('Abrir Form'), findsOneWidget);
  });

  testWidgets('User A enters private draft -> active user changes to User B -> route closes immediately', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Draft Pessoal');
    await tester.pumpAndSettle();

    // User switches to User B
    authNotifier.setUser(const AuthUser(id: 'user-b', email: 'user.b@test.com', name: 'User B'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsNothing);
    expect(find.text('Draft Pessoal'), findsNothing);
  });

  // R2-11: Tenant-linked form widget test
  testWidgets('Ministry Alpha active with linked song_id -> switch to Beta -> form auto-dismisses', (tester) async {
    await tester.pumpWidget(buildApp(prefillSongId: 'song-alpha-1'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsOneWidget);

    // Switch active ministry to Beta
    ministryNotifier.setMinistry(
      const Ministry(id: 'min-beta', name: 'Beta', role: 'admin'),
    );
    await tester.pumpAndSettle();

    // Ministry-linked form must not silently survive in Beta: it must close
    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsNothing);
    expect(find.text('Abrir Form'), findsOneWidget);
  });

  testWidgets('Unlinked personal Smart Chord form does NOT dismiss on ministry switch', (tester) async {
    await tester.pumpWidget(buildApp(prefillSongId: null, prefillArtistId: null));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsOneWidget);

    // Switch active ministry from Alpha to Beta
    ministryNotifier.setMinistry(
      const Ministry(id: 'min-beta', name: 'Beta', role: 'admin'),
    );
    await tester.pumpAndSettle();

    // Global personal chord without ministry repertoire link stays open
    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsOneWidget);
  });

  // R2-6: Real failure produces error snackbar
  testWidgets('real failure on submission produces user-safe error snackbar', (tester) async {
    repo.errorToThrow = const AppFailure(message: 'Erro no servidor.', statusCode: 500);

    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Música Teste');
    await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), '[C]Letra');
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();

    expect(find.text('Erro no servidor.'), findsOneWidget);
  });

  // R2-6: Discarded mutation produces NO snackbar
  testWidgets('stale mutation discarded after logout produces NO snackbar and navigates nothing', (tester) async {
    repo.createCompleter = Completer<void>();

    await tester.pumpWidget(buildApp());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Cifra Em Voo');
    await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), '[G]Letra');
    await tester.pumpAndSettle();

    // Tap save -> request is in flight
    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pump();

    // Logout occurs while request is in flight
    authNotifier.logout();
    await tester.pumpAndSettle();

    // Complete the in-flight request
    repo.createCompleter!.complete();
    await tester.pumpAndSettle();

    // Assert: no snackbar was shown
    expect(find.byType(SnackBar), findsNothing);
  });
  testWidgets('editor preview retains inline section and progression in one widget', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), 'Solo: [ Am | D ]');
    await chooseFromMenu(tester, 'Visualizar prévia');
    expect(find.byType(MusicalProgressionLine), findsOneWidget);
    final plain = tester.widgetList<Text>(find.descendant(of: find.byType(MusicalProgressionLine), matching: find.byType(Text)))
        .map((t) => t.textSpan!.toPlainText()).join();
    expect(plain, 'Solo:  Am | D ');
    expect(tester.takeException(), isNull);
  });

  testWidgets('editing imported Smart Chord displays metadata banner and preserves sourceUrl, displayedKey, and capo on save', (tester) async {
    const importedChord = SmartChord(
      id: 'sc-imported-1',
      userId: 'user-a',
      title: 'Bondade de Deus',
      originalKey: 'G',
      content: '[G]Te amo Deus',
      sourceUrl: 'https://www.cifraclub.com.br/isaias-saad/bondade-de-deus/',
      displayedKey: 'A',
      capo: 2,
      createdAt: '',
      updatedAt: '',
    );

    await tester.pumpWidget(buildApp(initialChord: importedChord));
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_metadata_banner')), findsOneWidget);
    expect(find.text('Capo: 2ª casa'), findsOneWidget);
    expect(find.text('Tom exibido: A'), findsOneWidget);

    // A sheet that already exists opens with the details folded: one line "Artista · Tom".
    expect(find.byKey(const ValueKey('smart_chord_title_field')), findsNothing);
    expect(find.textContaining('Sem artista · Tom'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('smart_chord_details_summary')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Bondade de Deus (Ao Vivo)');
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
    await tester.pumpAndSettle();

    expect(repo.lastUpdatedPayload, isNotNull);
    expect(repo.lastUpdatedPayload!['title'], equals('Bondade de Deus (Ao Vivo)'));
    expect(
      repo.lastUpdatedPayload!['source_url'],
      equals('https://www.cifraclub.com.br/isaias-saad/bondade-de-deus/'),
    );
    expect(repo.lastUpdatedPayload!['displayed_key'], equals('A'));
    expect(repo.lastUpdatedPayload!['capo'], equals(2));
  });

  testWidgets('dirty form intercepts back navigation with discard confirmation dialog', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Rascunho Não Salvo');
    await tester.pumpAndSettle();

    await tester.pageBack();
    await tester.pumpAndSettle();

    expect(find.text('Descartar alterações?'), findsOneWidget);
    await tester.tap(find.text('Continuar editando'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsOneWidget);

    await tester.pageBack();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Descartar'));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('smart_chord_save_button')), findsNothing);
  });

  testWidgets('the bar says "Editando" and then what is pending; Concluir saves and leaves', (tester) async {
    await tester.pumpWidget(buildApp());
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();
    expect(find.text('Editando'), findsOneWidget);
    expect(find.text('Concluir'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Santo');
    await tester.pumpAndSettle();
    expect(find.text('Alterações não salvas'), findsOneWidget);
    expect(find.text('Editando'), findsNothing);
  });

  testWidgets('undo and redo sit in the bar and follow the visual editor', (tester) async {
    tester.view.physicalSize = const Size(1200, 2000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    const chord = SmartChord(
      id: 'sc-1', userId: 'user-a', title: 'Santo', originalKey: 'C',
      content: 'Santo Senhor', createdAt: '', updatedAt: '',
    );
    await tester.pumpWidget(buildApp(initialChord: chord, visualMode: true));
    await tester.tap(find.text('Abrir Form'));
    await tester.pumpAndSettle();
    IconButton undo() => tester.widget<IconButton>(find.byKey(const ValueKey('visual_undo')));
    expect(undo().onPressed, isNull);
    await tester.tap(find.text('Se'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('field_G')));
    await tester.pumpAndSettle();
    expect(undo().onPressed, isNotNull);
    await tester.tap(find.byKey(const ValueKey('visual_undo')));
    await tester.pumpAndSettle();
    expect(undo().onPressed, isNull);
    expect(find.text('Editando'), findsOneWidget, reason: 'back to what was loaded');
  });

  group('unsaved changes are never lost', () {
    const saved = SmartChord(
      id: 'sc-9', userId: 'user-a', title: 'Santo', originalKey: 'C',
      content: 'Santo Senhor', createdAt: '', updatedAt: '',
    );

    testWidgets('every change is kept as a draft on the device, per account', (tester) async {
      await tester.pumpWidget(buildApp(initialChord: saved));
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), 'Santo [C]Senhor');
      await tester.pumpAndSettle();
      final draft = await draftStore.load('user-a', 'sc-9');
      expect(draft?.content, 'Santo [C]Senhor');
      expect(await draftStore.load('user-b', 'sc-9'), isNull);
    });

    testWidgets('the app going to the background writes the draft right away', (tester) async {
      await tester.pumpWidget(buildApp());
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Nova do culto');
      await draftStore.clear('user-a', 'new::');
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
      await tester.pump();
      expect((await draftStore.load('user-a', 'new::'))?.title, 'Nova do culto');
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    });

    testWidgets('after the system ended the app, reopening brings the draft back and offers to discard it', (tester) async {
      await draftStore.save('user-a', 'sc-9', const SmartChordDraft(
        title: 'Santo (novo título)', artist: 'Coral', key: 'D', content: 'Santo [D]Senhor',
      ));
      await tester.pumpWidget(buildApp(initialChord: saved));
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      expect(find.text('Recuperamos o que você não tinha salvo.'), findsOneWidget);
      expect(find.text('Alterações não salvas'), findsOneWidget);
      expect(tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field'))).controller!.text, 'Santo [D]Senhor');

      await tester.tap(find.text('Descartar'));
      await tester.pumpAndSettle();
      expect(tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field'))).controller!.text, 'Santo Senhor');
      expect(await draftStore.load('user-a', 'sc-9'), isNull);
    });

    testWidgets('a draft equal to what was saved is dropped without a notice', (tester) async {
      await draftStore.save('user-a', 'sc-9', const SmartChordDraft(
        title: 'Santo', artist: '', key: 'C', content: 'Santo Senhor',
      ));
      await tester.pumpWidget(buildApp(initialChord: saved));
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      expect(find.text('Recuperamos o que você não tinha salvo.'), findsNothing);
      expect(await draftStore.load('user-a', 'sc-9'), isNull);
    });

    testWidgets('saving and discarding through the dialog both forget the draft', (tester) async {
      await tester.pumpWidget(buildApp());
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Santo');
      await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), '[C]Santo');
      await tester.pumpAndSettle();
      expect(await draftStore.load('user-a', 'new::'), isNotNull);
      await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
      await tester.pumpAndSettle();
      expect(await draftStore.load('user-a', 'new::'), isNull);

      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), 'Outra');
      await tester.pumpAndSettle();
      expect(await draftStore.load('user-a', 'new::'), isNotNull);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Descartar'));
      await tester.pumpAndSettle();
      expect(await draftStore.load('user-a', 'new::'), isNull);
    });

    testWidgets('rotating the screen keeps the typed text and the history', (tester) async {
      tester.view.physicalSize = const Size(800, 1280);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(buildApp(initialChord: saved));
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('smart_chord_content_field')), 'Santo [C]Senhor');
      await tester.pumpAndSettle();
      tester.view.physicalSize = const Size(1280, 800);
      await tester.pumpAndSettle();
      expect(tester.widget<TextFormField>(find.byKey(const ValueKey('smart_chord_content_field'))).controller!.text, 'Santo [C]Senhor');
      expect(find.text('Alterações não salvas'), findsOneWidget);
    });

    testWidgets('a folded title still blocks the save and unfolds to show the error', (tester) async {
      await tester.pumpWidget(buildApp(initialChord: const SmartChord(
        id: 'sc-8', userId: 'user-a', title: 'Santo', originalKey: 'C',
        content: 'Santo', createdAt: '', updatedAt: '',
      )));
      await tester.tap(find.text('Abrir Form'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('smart_chord_details_summary')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('smart_chord_title_field')), '');
      await tester.tap(find.byKey(const ValueKey('smart_chord_details_summary')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('smart_chord_title_field')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('smart_chord_save_button')));
      await tester.pumpAndSettle();
      expect(find.text('Título é obrigatório.'), findsOneWidget);
      expect(repo.lastUpdatedPayload, isNull);
    });
  });
}
