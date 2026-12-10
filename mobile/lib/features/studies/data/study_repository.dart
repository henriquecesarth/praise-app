import 'package:dio/dio.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/http/api_client.dart';
import '../domain/study.dart';

abstract class StudyRepository {
  /// GET /ministries/:ministryId/devotionals[?cursor=], newest first.
  Future<StudyPage> getStudies(String ministryId, {String? cursor});

  /// POST /ministries/:ministryId/devotionals (admin).
  Future<Study> createStudy(String ministryId, StudyDraft draft);

  /// PUT /ministries/:ministryId/devotionals/:id (admin).
  Future<Study> updateStudy(String ministryId, String id, StudyDraft draft);

  /// DELETE /ministries/:ministryId/devotionals/:id (admin).
  Future<void> deleteStudy(String ministryId, String id);
}

class HttpStudyRepository implements StudyRepository {
  final ApiClient _apiClient;

  HttpStudyRepository({required ApiClient apiClient}) : _apiClient = apiClient;

  @override
  Future<StudyPage> getStudies(String ministryId, {String? cursor}) async {
    try {
      final response = await _apiClient.dio.get<Map<String, dynamic>>(
        '/ministries/$ministryId/devotionals',
        queryParameters: cursor == null ? null : {'cursor': cursor},
      );
      final data = response.data;
      if (data == null) return const StudyPage();
      return StudyPage.fromJson(data);
    } on DioException catch (e) {
      throw _apiClient.mapDioException(e);
    } catch (e) {
      if (e is AppFailure) rethrow;
      throw AppFailure(message: 'Erro ao carregar os estudos: $e');
    }
  }

  @override
  Future<Study> createStudy(String ministryId, StudyDraft draft) => _write(
        () => _apiClient.dio.post<Map<String, dynamic>>(
          '/ministries/$ministryId/devotionals',
          data: draft.toJson(),
        ),
      );

  @override
  Future<Study> updateStudy(String ministryId, String id, StudyDraft draft) =>
      _write(
        () => _apiClient.dio.put<Map<String, dynamic>>(
          '/ministries/$ministryId/devotionals/$id',
          data: draft.toJson(),
        ),
      );

  @override
  Future<void> deleteStudy(String ministryId, String id) async {
    try {
      await _apiClient.dio
          .delete<void>('/ministries/$ministryId/devotionals/$id');
    } on DioException catch (e) {
      throw _apiClient.mapDioException(e);
    }
  }

  Future<Study> _write(
      Future<Response<Map<String, dynamic>>> Function() request) async {
    try {
      final study = Study.tryParse((await request()).data);
      if (study == null) {
        throw const AppFailure(message: 'Resposta inesperada do servidor.');
      }
      return study;
    } on DioException catch (e) {
      throw _apiClient.mapDioException(e);
    }
  }
}
