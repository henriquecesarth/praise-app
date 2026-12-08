import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/providers.dart';
import 'package:louvaio_mobile/app/theme/app_theme.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/features/ministry_audio/data/ministry_audio_repository.dart';
import 'package:louvaio_mobile/features/ministry_audio/domain/ministry_audio_models.dart';
import 'package:louvaio_mobile/features/ministry_audio/presentation/views/rehearsal_hub_screen.dart';

class _Songs implements MultitrackSongsSource {
  _Songs(this.answers);

  /// One per call: a list to return or a failure to throw.
  final List<Object> answers;
  final asked = <String>[];

  @override
  Future<MultitrackSongList> listMultitrackSongs({
    required String ministryId,
    CancelToken? cancelToken,
  }) async {
    asked.add(ministryId);
    final answer = answers.removeAt(0);
    if (answer is MultitrackSongList) return answer;
    throw answer;
  }
}

Future<void> _openList(WidgetTester tester, _Songs source) async {
  await tester.pumpWidget(
    ProviderScope(
      overrides: [multitrackSongsSourceProvider.overrideWithValue(source)],
      child: MaterialApp(
        theme: AppTheme.lightTheme,
        home: const RehearsalHubScreen(ministryId: 'm1'),
      ),
    ),
  );
  expect(find.text('Exercícios vocais'), findsOneWidget);
  expect(source.asked, isEmpty, reason: 'the choice itself asks nothing');
  await tester.tap(find.byKey(const ValueKey('rehearsal_hub_multitracks')));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('lists the songs of the ministry that have a multitrack',
      (tester) async {
    final source = _Songs([
      const MultitrackSongList(items: [
        (
          songId: 's1',
          versionId: null,
          title: 'Canção',
          artist: 'Coral',
          count: 2,
        ),
      ]),
    ]);
    await _openList(tester, source);
    expect(find.text('Canção'), findsOneWidget);
    expect(find.text('Coral · 2 multitracks'), findsOneWidget);
    expect(source.asked, ['m1']);
  });

  testWidgets('a failed request can be repeated, and none is said so',
      (tester) async {
    final source = _Songs([
      const AppFailure(message: 'Sem conexão.'),
      const MultitrackSongList(items: []),
    ]);
    await _openList(tester, source);
    expect(find.text('Sem conexão.'), findsOneWidget);
    await tester.tap(find.text('Tentar novamente'));
    await tester.pumpAndSettle();
    expect(find.text('Nenhuma música com multitrack ainda.'), findsOneWidget);
  });

  test('rejects a malformed answer', () {
    expect(
      () => MultitrackSongList.fromJson({
        'truncated': false,
        'items': [
          {'songId': '', 'title': 'x', 'artist': '', 'count': 1},
        ],
      }),
      throwsA(isA<AppFailure>()),
    );
  });
}
