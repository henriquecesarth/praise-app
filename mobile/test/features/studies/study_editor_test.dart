import 'dart:async';

import 'package:fleather/fleather.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/storage/preferences_storage.dart';
import 'package:louvaio_mobile/features/ministry_context/data/ministry_repository.dart';
import 'package:louvaio_mobile/features/ministry_context/domain/ministry.dart';
import 'package:louvaio_mobile/features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'package:louvaio_mobile/features/studies/data/study_repository.dart';
import 'package:louvaio_mobile/features/studies/domain/simple_markdown.dart';
import 'package:louvaio_mobile/features/studies/domain/study.dart';
import 'package:louvaio_mobile/features/studies/domain/study_markdown.dart';
import 'package:louvaio_mobile/features/studies/presentation/views/studies_screen.dart';
import 'package:louvaio_mobile/features/studies/presentation/views/study_form_screen.dart';
import 'package:mocktail/mocktail.dart';

String _roundTrip(String markdown) =>
    studyMarkdownFromDocument(studyDocumentFromMarkdown(markdown));

/// A document with one plain line per entry, as if typed.
ParchmentDocument _typed(List<String> lines) => ParchmentDocument.fromJson([
      for (final line in lines) ...[
        {'insert': line},
        {'insert': '\n'},
      ],
    ]);

/// The text a reader sees, block by block.
List<String> _visible(String markdown) {
  String join(List<MdSpan> spans) => spans.map((s) => s.text).join();
  return [
    for (final block in parseSimpleMarkdown(markdown))
      ...switch (block) {
        MdHeading(:final spans) => [join(spans)],
        MdParagraph(:final spans) => [join(spans)],
        MdQuote(:final paragraphs) => paragraphs.map(join),
        MdList(:final items) => items.map(join),
      },
  ];
}

class _Repo implements StudyRepository {
  List<Study> items = const [];
  final created = <StudyDraft>[];
  final updated = <({String id, StudyDraft draft})>[];
  final deleted = <String>[];
  AppFailure? writeError;
  Completer<void>? gate;

  @override
  Future<StudyPage> getStudies(String ministryId, {String? cursor}) async =>
      StudyPage(items: items);

  Future<void> _write() async {
    if (gate != null) await gate!.future;
    if (writeError != null) throw writeError!;
  }

  @override
  Future<Study> createStudy(String ministryId, StudyDraft draft) async {
    await _write();
    created.add(draft);
    final study = Study(id: 'new', title: draft.title, body: draft.body!);
    items = [study, ...items];
    return study;
  }

  @override
  Future<Study> updateStudy(
      String ministryId, String id, StudyDraft draft) async {
    await _write();
    updated.add((id: id, draft: draft));
    final old = items.firstWhere((s) => s.id == id);
    final study =
        Study(id: id, title: draft.title, body: draft.body ?? old.body);
    items = [for (final s in items) s.id == id ? study : s];
    return study;
  }

  @override
  Future<void> deleteStudy(String ministryId, String id) async {
    await _write();
    deleted.add(id);
    items = items.where((s) => s.id != id).toList();
  }
}

class _MinistryRepo extends Mock implements MinistryRepository {}

class _Prefs extends Mock implements PreferencesStorage {}

Ministry _ministry(String id, String role) =>
    Ministry(id: id, name: 'Louvor $id', role: role);

MinistryContextState _selected(Ministry ministry) => MinistryContextState(
      status: MinistryBootstrapStatus.ready,
      availableMinistries: [ministry],
      selectedMinistry: ministry,
    );

void main() {
  group('Markdown round trip', () {
    const canonical = [
      '# Título',
      '',
      '## Subtítulo',
      '',
      'Texto com **negrito**, *itálico*, ***ambos*** e '
          '[um link](https://igreja.com/estudo_1).',
      '',
      '- um',
      '- **dois**',
      '',
      '1. primeiro',
      '2. segundo',
      '',
      '> Lâmpada para os meus pés',
      '>',
      '> e luz para o meu caminho',
    ];

    test('every format of the toolbar comes back unchanged', () {
      expect(_roundTrip(canonical.join('\n')), canonical.join('\n'));
    });

    test('typed characters stay text and never become formatting or HTML', () {
      const lines = [
        '2*3*4 e a_b_c [x](https://x.com) ~til~ \\ barra',
        '1. não é lista',
        '2) nem esta',
        '- nem marcador',
        '+ nem mais',
        '# nem título',
        '> nem citação',
        '---',
        'A & B, 1 < 2 > 0, <b>sem tag</b> &amp; literal',
        'termina com #',
      ];
      final markdown = studyMarkdownFromDocument(_typed(lines));

      expect(parseSimpleMarkdown(markdown), everyElement(isA<MdParagraph>()));
      expect(_visible(markdown), lines);
      expect(
          (parseSimpleMarkdown(markdown).first as MdParagraph)
              .spans
              .map((s) => (s.bold, s.italic, s.href)),
          everyElement((false, false, null)));
      expect(_roundTrip(markdown), markdown);
    });

    test('touching and spaced runs keep their formatting', () {
      final document = ParchmentDocument.fromJson([
        {'insert': 'neg ', 'attributes': {'b': true}},
        {'insert': 'dentro', 'attributes': {'b': true, 'i': true}},
        {'insert': 'colado', 'attributes': {'b': true}},
        {'insert': ' it', 'attributes': {'i': true}},
        {'insert': '\n'},
      ]);
      final markdown = studyMarkdownFromDocument(document);
      final spans =
          (parseSimpleMarkdown(markdown).single as MdParagraph).spans;

      expect(spans.map((s) => s.text).join(), 'neg dentrocolado it');
      MdSpan of(String text) => spans.firstWhere((s) => s.text == text);
      expect((of('neg').bold, of('neg').italic), (true, false));
      expect((of('dentro').bold, of('dentro').italic), (true, true));
      expect((of('colado').bold, of('colado').italic), (true, false));
      expect((of('it').bold, of('it').italic), (false, true));
    });

    test('a typed address is not escaped', () {
      const line = 'veja https://youtu.be/a_b~c[1] e www.x.com/d_e, a_b';
      expect(studyMarkdownFromDocument(_typed([line])),
          r'veja https://youtu.be/a_b~c[1] e www.x.com/d_e, a\_b');
    });

    test('punctuation touching a word stays outside the asterisks', () {
      final document = ParchmentDocument.fromJson([
        {'insert': 'Leia'},
        {'insert': '(hoje)', 'attributes': {'b': true}},
        {'insert': 'agora, '},
        {'insert': '(assim)', 'attributes': {'b': true}},
        {'insert': '\n'},
      ]);
      expect(studyMarkdownFromDocument(document),
          'Leia(**hoje**)agora, **(assim)**');
    });

    test('a line starting like a code fence keeps its text on the web', () {
      final markdown = _roundTrip('```\ncódigo\n```');
      expect(markdown, '​``` código ```');
      expect(_roundTrip(markdown), markdown);
    });

    test('a long link label is split but keeps the address', () {
      final text = 'palavra ' * 80;
      final document = ParchmentDocument.fromJson([
        {'insert': text, 'attributes': {'a': 'https://x.com/a'}},
        {'insert': '\n'},
      ]);
      final spans = (parseSimpleMarkdown(studyMarkdownFromDocument(document))
              .single as MdParagraph)
          .spans;
      expect(spans.map((s) => s.text).join().trimRight(), text.trimRight());
      expect(spans.where((s) => s.text.trim().isNotEmpty).map((s) => s.href),
          everyElement('https://x.com/a'));
    });
  });

  group('Old studies', () {
    test('open in the editor without losing text', () {
      const old = '# Tema\r\nUm parágrafo\nem duas linhas, **forte**.\n\n'
          '    recuado\n\n### Aplicação\n- a\n  - b recuado\n'
          '1) um\n`código` e ~~riscado~~ e _sublinhado_\n\n<i>html</i> & fim';
      final markdown = _roundTrip(old);

      // Only indentation goes: four spaces would be a code block on the web.
      expect(_visible(markdown), _visible(old).map((line) => line.trim()));
      expect(_roundTrip(markdown), markdown);
    });

    test('entities and empty paragraphs written by the web editor', () {
      const web = 'A &amp; B &lt;3\n\n&nbsp;\n\n2\\*3 e \\~';
      expect(_visible(web), ['A & B <3', '2*3 e ~']);
      expect(_visible(_roundTrip(web)), ['A & B <3', '2*3 e ~']);
    });

    test('an empty body opens an empty document', () {
      expect(_roundTrip(''), '');
    });
  });

  group('Links', () {
    test('only http and https are accepted', () {
      expect(normalizeStudyLink('igreja.com/estudo'),
          'https://igreja.com/estudo');
      expect(normalizeStudyLink(' http://igreja.com '), 'http://igreja.com');
      expect(normalizeStudyLink('https://x.com/a(b)'),
          'https://x.com/a%28b%29');
      expect(normalizeStudyLink('igreja-são.com'), 'https://igreja-são.com');
      for (final bad in [
        '',
        '   ',
        'javascript:alert(1)',
        'JaVaScRiPt:alert(1)',
        'data:text/html,x',
        'mailto:a@b.com',
        'ftp://x.com',
        'file:///etc',
        'tel:123',
        'https://a b.com',
        'https://',
      ]) {
        expect(normalizeStudyLink(bad), isNull, reason: bad);
      }
    });

    test('an unsafe link in the document is saved as its text only', () {
      final document = ParchmentDocument.fromJson([
        {'insert': 'clique', 'attributes': {'a': 'javascript:alert(1)'}},
        {'insert': '\n'},
      ]);
      expect(studyMarkdownFromDocument(document), 'clique');
      expect(_roundTrip('[clique](mailto:a@b.com)'), 'clique');
    });

    test('the link around the cursor is found as a whole', () {
      final document =
          studyDocumentFromMarkdown('ver [um **link**](https://x.com) já');
      final link = studyLinkAt(document, 6)!;
      expect(document.toPlainText().substring(link.start, link.end), 'um link');
      expect(link.href, 'https://x.com');
      expect(studyLinkAt(document, 1), isNull);
    });
  });

  group('Admin screens', () {
    late MinistryContextNotifier context;
    late _Repo repo;

    const existing = Study(
      id: 's1',
      title: 'Antigo',
      body: 'Linha um\nlinha dois com _sublinhado_',
    );

    Future<void> pump(WidgetTester tester, Widget home,
        {String role = 'admin'}) async {
      tester.view.physicalSize = const Size(800, 1600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      context = MinistryContextNotifier(
          repository: _MinistryRepo(), preferencesStorage: _Prefs());
      // ignore: invalid_use_of_protected_member
      context.state = _selected(_ministry('m1', role));
      await tester.pumpWidget(ProviderScope(
        overrides: [
          studyRepositoryProvider.overrideWithValue(repo),
          ministryContextNotifierProvider.overrideWith((ref) => context),
        ],
        child: MaterialApp(theme: AppTheme.lightTheme, home: home),
      ));
      await tester.pumpAndSettle();
    }

    Finder byKey(String key) => find.byKey(ValueKey(key));

    FleatherController body(WidgetTester tester) => tester
        .widget<FleatherEditor>(byKey('study_form_body'))
        .controller;

    Future<void> type(WidgetTester tester, String text) async {
      body(tester).replaceText(0, 0, text,
          selection: TextSelection.collapsed(offset: text.length));
      await tester.pumpAndSettle();
    }

    Future<void> tap(WidgetTester tester, String key) async {
      await tester.tap(byKey(key));
      await tester.pumpAndSettle();
    }

    /// Opens the form over the list, so that leaving it can be observed.
    Future<void> openNew(WidgetTester tester) async {
      await pump(tester, const StudiesScreen(ministryId: 'm1'));
      await tap(tester, 'studies_publish');
    }

    Future<void> openExisting(WidgetTester tester) async {
      repo.items = [existing];
      await pump(tester, const StudiesScreen(ministryId: 'm1'));
      await tap(tester, 'study_featured_edit');
    }

    setUp(() => repo = _Repo());

    testWidgets('a member sees no publish or edit action', (tester) async {
      repo.items = [existing];
      await pump(tester, const StudiesScreen(ministryId: 'm1'),
          role: 'member');
      expect(find.text('Antigo'), findsOneWidget);
      expect(byKey('studies_publish'), findsNothing);
      expect(byKey('study_featured_edit'), findsNothing);

      await pump(tester,
          const StudyReaderScreen(ministryId: 'm1', study: existing),
          role: 'member');
      expect(byKey('study_reader_edit'), findsNothing);

      await pump(tester, const StudyFormScreen(ministryId: 'm1'),
          role: 'member');
      expect(byKey('study_form_forbidden'), findsOneWidget);
      expect(byKey('study_form_save'), findsNothing);
    });

    testWidgets('admin of another ministry gets nothing here', (tester) async {
      await pump(tester, const StudiesScreen(ministryId: 'm2'));
      expect(byKey('studies_publish'), findsNothing);
    });

    testWidgets('publishes title, reference, link and formatted body',
        (tester) async {
      await openNew(tester);
      await tester.enterText(byKey('study_form_title'), ' Salmo 23 ');
      await tester.enterText(byKey('study_form_bible_ref'), 'Sl 23');
      await tester.enterText(byKey('study_form_link'), 'igreja.com/a');
      await type(tester, 'O Senhor é o meu pastor');
      body(tester).updateSelection(
          const TextSelection(baseOffset: 2, extentOffset: 8));
      await tap(tester, 'study_format_bold');
      await tap(tester, 'study_format_quote');
      await tap(tester, 'study_form_save');

      final draft = repo.created.single;
      expect(draft.title, 'Salmo 23');
      expect(draft.bibleRef, 'Sl 23');
      expect(draft.linkUrl, 'https://igreja.com/a');
      expect(draft.body, '> O **Senhor** é o meu pastor');
      expect(draft.toJson().containsKey('week_start'), isFalse);
      expect(find.byType(StudyFormScreen), findsNothing);
    });

    testWidgets('a line has a single kind: heading replaces list',
        (tester) async {
      await openNew(tester);
      await type(tester, 'ponto');
      await tap(tester, 'study_format_ul');
      expect(studyMarkdownFromDocument(body(tester).document), '- ponto');
      await tap(tester, 'study_format_h2');
      expect(studyMarkdownFromDocument(body(tester).document), '## ponto');
      await tap(tester, 'study_format_h2');
      expect(studyMarkdownFromDocument(body(tester).document), 'ponto');
    });

    testWidgets('every toolbar button is at least 48 dp', (tester) async {
      await openNew(tester);
      for (final id in [
        'bold',
        'italic',
        'h1',
        'h2',
        'ul',
        'ol',
        'quote',
        'link',
      ]) {
        final size = tester.getSize(byKey('study_format_$id'));
        expect(size.width, greaterThanOrEqualTo(48), reason: id);
        expect(size.height, greaterThanOrEqualTo(48), reason: id);
      }
    });

    testWidgets('the link dialog refuses unsafe addresses', (tester) async {
      await openNew(tester);
      await tap(tester, 'study_format_link');
      await tester.enterText(
          byKey('study_link_url_field'), 'javascript:alert(1)');
      await tap(tester, 'study_link_apply');
      expect(find.text('Use um endereço http ou https.'), findsOneWidget);

      await tester.enterText(byKey('study_link_text_field'), 'o site');
      await tester.enterText(byKey('study_link_url_field'), 'igreja.com');
      await tap(tester, 'study_link_apply');
      expect(studyMarkdownFromDocument(body(tester).document),
          '[o site](https://igreja.com)');
    });

    testWidgets('an invalid study link blocks saving', (tester) async {
      await openNew(tester);
      await tester.enterText(byKey('study_form_title'), 'T');
      await tester.enterText(byKey('study_form_link'), 'ftp://x.com');
      await type(tester, 'texto');
      await tap(tester, 'study_form_save');
      expect(find.text('Use um endereço http ou https.'), findsOneWidget);
      expect(repo.created, isEmpty);
    });

    testWidgets('editing only the title keeps the stored body untouched',
        (tester) async {
      await openExisting(tester);
      expect(find.text('${existing.body.length} / $studyBodyMax'),
          findsOneWidget);
      expect(body(tester).document.toPlainText(),
          'Linha um linha dois com _sublinhado_\n');

      await tester.enterText(byKey('study_form_title'), 'Novo título');
      await tap(tester, 'study_form_save');

      final update = repo.updated.single;
      expect(update.id, 's1');
      expect(update.draft.body, isNull);
      expect(update.draft.toJson().containsKey('body'), isFalse);
    });

    testWidgets('over the limit the counter warns and saving is off',
        (tester) async {
      await openNew(tester);
      await type(tester, 'a' * (studyBodyMax + 1));
      expect(find.text('${studyBodyMax + 1} / $studyBodyMax'), findsOneWidget);
      expect(
          tester.widget<FilledButton>(byKey('study_form_save')).onPressed,
          isNull);
    });

    testWidgets('leaving without changes asks nothing', (tester) async {
      await openExisting(tester);
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.byType(StudyFormScreen), findsNothing);
    });

    testWidgets('leaving with unsaved changes warns first', (tester) async {
      await openNew(tester);
      await type(tester, 'rascunho');
      await tester.pageBack();
      await tester.pumpAndSettle();
      expect(find.text('Descartar alterações?'), findsOneWidget);

      await tap(tester, 'study_confirm_cancel');
      expect(find.byType(StudyFormScreen), findsOneWidget);

      await tester.pageBack();
      await tester.pumpAndSettle();
      await tap(tester, 'study_confirm_action');
      expect(find.byType(StudyFormScreen), findsNothing);
      expect(repo.created, isEmpty);
    });

    testWidgets('a failed save keeps the draft and says why', (tester) async {
      repo.writeError = const AppFailure(message: 'Sem rede');
      await openNew(tester);
      await tester.enterText(byKey('study_form_title'), 'T');
      await type(tester, 'texto');
      await tap(tester, 'study_form_save');
      expect(find.text('Sem rede'), findsOneWidget);
      expect(find.byType(StudyFormScreen), findsOneWidget);
    });

    testWidgets('deletes after confirmation', (tester) async {
      await openExisting(tester);
      await tap(tester, 'study_form_delete');
      expect(repo.deleted, isEmpty);
      await tap(tester, 'study_confirm_action');
      expect(repo.deleted, ['s1']);
      expect(find.byType(StudyFormScreen), findsNothing);
      expect(byKey('studies_empty'), findsOneWidget);
    });

    testWidgets('losing the admin role closes the form and its dialog',
        (tester) async {
      await openNew(tester);
      await type(tester, 'rascunho');
      await tap(tester, 'study_format_link');
      // ignore: invalid_use_of_protected_member
      context.state = _selected(_ministry('m2', 'admin'));
      await tester.pumpAndSettle();
      expect(find.byType(StudyFormScreen), findsNothing);
      expect(byKey('study_link_url_field'), findsNothing);
    });

    testWidgets('a late save after a ministry switch is ignored',
        (tester) async {
      repo.gate = Completer<void>();
      await openNew(tester);
      await tester.enterText(byKey('study_form_title'), 'T');
      await type(tester, 'texto');
      await tester.tap(byKey('study_form_save'));
      await tester.pump();
      // ignore: invalid_use_of_protected_member
      context.state = _selected(_ministry('m2', 'admin'));
      await tester.pumpAndSettle();
      repo.gate!.complete();
      await tester.pumpAndSettle();
      expect(find.byType(StudyFormScreen), findsNothing);
      expect(find.text('Estudo publicado.'), findsNothing);
      expect(tester.takeException(), isNull);
    });
  });
}
