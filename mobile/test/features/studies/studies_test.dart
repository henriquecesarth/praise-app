import 'dart:async';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/features/studies/data/study_repository.dart';
import 'package:louvaio_mobile/features/studies/domain/simple_markdown.dart';
import 'package:louvaio_mobile/features/studies/domain/study.dart';
import 'package:louvaio_mobile/features/studies/presentation/controllers/studies_controller.dart';
import 'package:louvaio_mobile/features/studies/presentation/views/studies_screen.dart';
import 'package:louvaio_mobile/features/studies/presentation/widgets/simple_markdown_view.dart';
import 'package:louvaio_mobile/features/studies/presentation/widgets/study_of_week_card.dart';

Study _study(String id, String week,
        {String title = 'Título', String ref = '', String link = ''}) =>
    Study(
        id: id,
        title: '$title $id',
        body: 'Texto **$id**',
        bibleRef: ref,
        linkUrl: link,
        weekStart: week);

class _Repo implements StudyRepository {
  final Map<String, List<StudyPage>> pagesByMinistry;
  final List<({String ministry, String? cursor})> calls = [];
  Completer<StudyPage>? gate;
  AppFailure? error;

  _Repo(this.pagesByMinistry);

  @override
  Future<StudyPage> getStudies(String ministryId, {String? cursor}) async {
    calls.add((ministry: ministryId, cursor: cursor));
    if (gate != null) return gate!.future;
    if (error != null) throw error!;
    final pages = pagesByMinistry[ministryId] ?? const [StudyPage()];
    return cursor == null ? pages.first : pages[int.parse(cursor)];
  }

  @override
  Future<Study> createStudy(String ministryId, StudyDraft draft) =>
      throw UnimplementedError();

  @override
  Future<Study> updateStudy(String ministryId, String id, StudyDraft draft) =>
      throw UnimplementedError();

  @override
  Future<void> deleteStudy(String ministryId, String id) =>
      throw UnimplementedError();
}

void main() {
  group('Markdown parser', () {
    test('bold, italic, bold+italic and escapes', () {
      final blocks = parseSimpleMarkdown(r'Um **forte**, *leve*, ***ambos*** e \*literal\*');
      final spans = (blocks.single as MdParagraph).spans;
      expect(spans.firstWhere((s) => s.text == 'forte').bold, isTrue);
      expect(spans.firstWhere((s) => s.text == 'leve').italic, isTrue);
      final both = spans.firstWhere((s) => s.text == 'ambos');
      expect(both.bold && both.italic, isTrue);
      expect(spans.map((s) => s.text).join(), 'Um forte, leve, ambos e *literal*');
    });

    test('headings, lists, quote and paragraph joining', () {
      final blocks = parseSimpleMarkdown(
          '# Título\n## Sub\n- a\n- b\n1. um\n2) dois\n> citação\n>\n> outra\nlinha\ncontinua');
      expect(blocks[0], isA<MdHeading>().having((b) => b.primary, 'primary', true));
      expect(blocks[1], isA<MdHeading>().having((b) => b.primary, 'primary', false));
      expect(blocks[2], isA<MdList>().having((b) => b.ordered, 'ordered', false)
          .having((b) => b.items.length, 'items', 2));
      expect(blocks[3], isA<MdList>().having((b) => b.ordered, 'ordered', true));
      final quote = blocks[4] as MdQuote;
      expect(quote.paragraphs, hasLength(2));
      expect((blocks[5] as MdParagraph).spans.single.text, 'linha continua');
    });

    test('only http and https links keep an address', () {
      List<MdSpan> spans(String md) =>
          (parseSimpleMarkdown(md).single as MdParagraph).spans;

      expect(spans('[site](https://exemplo.com/a?b=1)').single,
          const MdSpan('site', href: 'https://exemplo.com/a?b=1'));
      expect(spans('[site](http://exemplo.com)').single.href, isNotNull);
      for (final bad in [
        'javascript:alert(1)',
        'data:text/html,x',
        'mailto:a@b.com',
        'ftp://x.com/a',
        '/relativo',
      ]) {
        final out = spans('[clique]($bad)');
        expect(out.single.text, 'clique', reason: bad);
        expect(out.single.href, isNull, reason: bad);
      }
    });

    test('HTML is kept as literal text, never interpreted', () {
      final blocks = parseSimpleMarkdown('<script>alert(1)</script> <b>x</b>');
      expect((blocks.single as MdParagraph).spans.map((s) => s.text).join(),
          '<script>alert(1)</script> <b>x</b>');
    });
  });

  group('Markdown view', () {
    testWidgets('renders and opens a safe link externally; unsafe is inert',
        (tester) async {
      final opened = <Uri>[];
      await tester.pumpWidget(MaterialApp(
        theme: AppTheme.lightTheme,
        home: Scaffold(
          body: SimpleMarkdownView(
            text: '# Oi\nVeja [aqui](https://exemplo.com) e [nao](javascript:alert(1))',
            onOpenLink: (uri) async => opened.add(uri),
          ),
        ),
      ));

      final rich = tester.widgetList<RichText>(find.byType(RichText)).toList();
      final recognizers = <TapGestureRecognizer>[];
      void walk(InlineSpan span) {
        if (span is TextSpan) {
          if (span.recognizer is TapGestureRecognizer) {
            recognizers.add(span.recognizer! as TapGestureRecognizer);
          }
          span.children?.forEach(walk);
        }
      }

      for (final r in rich) {
        walk(r.text);
      }
      expect(recognizers, hasLength(1));
      recognizers.single.onTap!();
      expect(opened.single.toString(), 'https://exemplo.com');
    });
  });

  group('Study model', () {
    test('the study of the week skips ones scheduled ahead', () {
      final items = [
        _study('a', '2099-01-05'),
        _study('b', '2026-12-07'),
        _study('c', '2026-11-30'),
      ];
      expect(studyOfTheWeek(items, DateTime(2026, 12, 9))!.id, 'b');
      expect(studyOfTheWeek([_study('a', '2099-01-05')], DateTime(2026, 12, 9))!.id, 'a');
      expect(studyOfTheWeek(const []), isNull);
    });

    test('weekLabel and page parsing', () {
      expect(_study('a', '2026-12-07').weekLabel, 'Semana de 7 de dezembro');
      final json = <String, dynamic>{
        'items': [
          {'id': 'x', 'title': 'T', 'body': 'B', 'bible_ref': ' Sl 23 ', 'link_url': '', 'week_start': '2026-12-07'},
          {'title': 'sem id'},
        ],
        'nextCursor': 'abc',
      };
      final empty = <String, dynamic>{'items': []};
      final page = StudyPage.fromJson(json);
      expect(page.items.single.bibleRef, 'Sl 23');
      expect(page.nextCursor, 'abc');
      expect(StudyPage.fromJson(empty).nextCursor, isNull);
    });
  });

  group('StudiesNotifier', () {
    test('paginates without duplicating and stops at the last page', () async {
      final repo = _Repo({
        'm1': [
          StudyPage(items: [_study('a', '2026-12-07')], nextCursor: '1'),
          StudyPage(items: [_study('a', '2026-12-07'), _study('b', '2026-11-30')]),
        ],
      });
      final notifier = StudiesNotifier(repository: repo);
      await notifier.load('m1');
      expect(notifier.state.hasMore, isTrue);
      await notifier.loadMore();
      expect(notifier.state.items.map((s) => s.id), ['a', 'b']);
      expect(notifier.state.hasMore, isFalse);
      await notifier.loadMore();
      expect(repo.calls, hasLength(2));
    });

    test('discards a late answer after the ministry changed', () async {
      final repo = _Repo({
        'm2': [StudyPage(items: [_study('z', '2026-12-07')])],
      });
      final late = Completer<StudyPage>();
      repo.gate = late;
      final notifier = StudiesNotifier(repository: repo);
      final first = notifier.load('m1');
      repo.gate = null;
      await notifier.load('m2');
      expect(notifier.state.items.single.id, 'z');
      // m1's late page arrives now and must be ignored.
      late.complete(StudyPage(items: [_study('old', '2026-01-05')]));
      await first;
      expect(notifier.state.ministryId, 'm2');
      expect(notifier.state.items.single.id, 'z');
    });

    test('a failed load keeps the message and can retry', () async {
      final repo = _Repo({
        'm1': [StudyPage(items: [_study('a', '2026-12-07')])],
      })..error = const AppFailure(message: 'Falhou');
      final notifier = StudiesNotifier(repository: repo);
      await notifier.load('m1');
      expect(notifier.state.error, 'Falhou');
      repo.error = null;
      await notifier.load('m1');
      expect(notifier.state.error, isNull);
      expect(notifier.state.items, hasLength(1));
    });
  });

  group('Screens', () {
    // A fresh scope (and state) for every pumpWidget in a test.
    Widget host(_Repo repo, Widget child) => ProviderScope(
          key: UniqueKey(),
          overrides: [
            studyRepositoryProvider.overrideWithValue(repo),
            // Reading as a member; the admin screens are in study_editor_test.
            canManageStudiesProvider.overrideWith((ref, ministryId) => false),
          ],
          child: MaterialApp(theme: AppTheme.lightTheme, home: child),
        );

    testWidgets('home card shows only when there is a study, and opens it',
        (tester) async {
      final repo = _Repo({
        'm1': [StudyPage(items: [_study('a', '2026-12-07', ref: 'Sl 23')])],
      });
      await tester.pumpWidget(host(
          repo,
          const Scaffold(body: StudyOfWeekCard(ministryId: 'm1'))));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('study_of_week_card')), findsOneWidget);
      expect(find.text('ESTUDO DA SEMANA'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('study_of_week_card')));
      await tester.pumpAndSettle();
      expect(find.byType(StudyReaderScreen), findsOneWidget);
      expect(find.byKey(const ValueKey('study_bible_ref')), findsOneWidget);
    });

    testWidgets('home card is absent without studies or on error',
        (tester) async {
      await tester.pumpWidget(host(
          _Repo({}), const Scaffold(body: StudyOfWeekCard(ministryId: 'm1'))));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('study_of_week_card')), findsNothing);

      final failing = _Repo({})..error = const AppFailure(message: 'x');
      await tester.pumpWidget(host(
          failing, const Scaffold(body: StudyOfWeekCard(ministryId: 'm2'))));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('study_of_week_card')), findsNothing);
    });

    testWidgets('screen features the study, lists history and loads more',
        (tester) async {
      final repo = _Repo({
        'm1': [
          StudyPage(items: [
            _study('a', '2026-12-07', link: 'https://exemplo.com'),
            _study('b', '2026-11-30'),
          ], nextCursor: '1'),
          StudyPage(items: [_study('c', '2026-11-23')]),
        ],
      });
      final opened = <Uri>[];
      tester.view.physicalSize = const Size(800, 2000);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      await tester.pumpWidget(host(
          repo,
          StudiesScreen(
              ministryId: 'm1', onOpenLink: (u) async => opened.add(u))));
      await tester.pumpAndSettle();

      expect(find.text('Título a'), findsOneWidget);
      expect(find.byKey(const ValueKey('study_tile_b')), findsOneWidget);
      expect(find.byKey(const ValueKey('study_tile_a')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('study_link_button')));
      expect(opened.single.toString(), 'https://exemplo.com');

      await tester.ensureVisible(find.byKey(const ValueKey('studies_load_more')));
      await tester.tap(find.byKey(const ValueKey('studies_load_more')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('study_tile_c')), findsOneWidget);
      expect(find.byKey(const ValueKey('studies_load_more')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('study_tile_c')));
      await tester.pumpAndSettle();
      expect(find.byType(StudyReaderScreen), findsOneWidget);
    });

    testWidgets('empty and error states', (tester) async {
      await tester.pumpWidget(
          host(_Repo({}), const StudiesScreen(ministryId: 'm1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('studies_empty')), findsOneWidget);

      final failing = _Repo({})..error = const AppFailure(message: 'Sem rede');
      await tester.pumpWidget(
          host(failing, const StudiesScreen(ministryId: 'm9')));
      await tester.pumpAndSettle();
      expect(find.text('Sem rede'), findsOneWidget);
      failing.error = null;
      await tester.tap(find.byKey(const ValueKey('studies_retry')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('studies_empty')), findsOneWidget);
    });
  });
}
