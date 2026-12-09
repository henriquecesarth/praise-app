import 'package:dio/dio.dart';
import '../../../core/errors/app_failure.dart';
import '../../../core/http/api_client.dart';
import '../domain/study.dart';

abstract class StudyRepository {
  /// GET /ministries/:ministryId/devotionals[?cursor=], newest first.
  Future<StudyPage> getStudies(String ministryId, {String? cursor});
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
}
