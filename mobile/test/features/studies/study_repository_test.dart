import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/http/api_client.dart';
import 'package:louvaio_mobile/features/studies/data/study_repository.dart';
import 'package:louvaio_mobile/features/studies/domain/study.dart';
import 'package:mocktail/mocktail.dart';

class _Api extends Mock implements ApiClient {}

class _Dio extends Mock implements Dio {}

void main() {
  late _Dio dio;
  late HttpStudyRepository repository;

  Response<T> answer<T>(T? data) => Response<T>(
      requestOptions: RequestOptions(path: '/'), data: data);

  setUp(() {
    final api = _Api();
    dio = _Dio();
    when(() => api.dio).thenReturn(dio);
    repository = HttpStudyRepository(apiClient: api);
  });

  const saved = <String, dynamic>{'id': 's1', 'title': 'T', 'body': 'B'};

  test('creates, updates and deletes on the devotionals routes', () async {
    when(() => dio.post<Map<String, dynamic>>(any(), data: any(named: 'data')))
        .thenAnswer((_) async => answer(saved));
    when(() => dio.put<Map<String, dynamic>>(any(), data: any(named: 'data')))
        .thenAnswer((_) async => answer(saved));
    when(() => dio.delete<void>(any()))
        .thenAnswer((_) async => answer<void>(null));

    const draft = StudyDraft(title: 'T', body: 'B');
    expect((await repository.createStudy('m1', draft)).id, 's1');
    await repository.updateStudy('m1', 's1', const StudyDraft(title: 'T'));
    await repository.deleteStudy('m1', 's1');

    verify(() => dio.post<Map<String, dynamic>>('/ministries/m1/devotionals',
        data: {
          'title': 'T',
          'bible_ref': '',
          'link_url': '',
          'body': 'B'
        })).called(1);
    // An empty reference and link clear them; no body keeps the stored text.
    verify(() => dio.put<Map<String, dynamic>>(
        '/ministries/m1/devotionals/s1',
        data: {'title': 'T', 'bible_ref': '', 'link_url': ''})).called(1);
    verify(() => dio.delete<void>('/ministries/m1/devotionals/s1')).called(1);
  });

  test('an unreadable answer is a failure', () async {
    when(() => dio.post<Map<String, dynamic>>(any(), data: any(named: 'data')))
        .thenAnswer((_) async => answer(<String, dynamic>{}));

    expect(
      repository.createStudy('m1', const StudyDraft(title: 'T', body: 'B')),
      throwsA(isA<AppFailure>()),
    );
  });
}
