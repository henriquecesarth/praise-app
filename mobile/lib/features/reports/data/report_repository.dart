import 'package:dio/dio.dart';

import '../../../core/errors/app_failure.dart';
import '../../../core/http/api_client.dart';
import '../domain/report_models.dart';

abstract class ReportRepository {
  Future<LeaderReport> getReport(
    String ministryId, {
    required String from,
    required String to,
  });

  Future<PersonReport> getPersonReport(
    String ministryId,
    String personId, {
    required String from,
    required String to,
  });
}

class HttpReportRepository implements ReportRepository {
  final ApiClient _apiClient;

  HttpReportRepository({required ApiClient apiClient}) : _apiClient = apiClient;

  @override
  Future<LeaderReport> getReport(
    String ministryId, {
    required String from,
    required String to,
  }) =>
      _get('/ministries/$ministryId/reports', from, to, LeaderReport.fromJson);

  @override
  Future<PersonReport> getPersonReport(
    String ministryId,
    String personId, {
    required String from,
    required String to,
  }) => _get(
    '/ministries/$ministryId/reports/people/${Uri.encodeComponent(personId)}',
    from,
    to,
    PersonReport.fromJson,
  );

  Future<T> _get<T>(
    String path,
    String from,
    String to,
    T Function(Map<String, dynamic>) parse,
  ) async {
    const unreadable = AppFailure(
      message: 'Não foi possível interpretar o relatório recebido.',
    );
    try {
      final response = await _apiClient.dio.get<Map<String, dynamic>>(
        path,
        queryParameters: {'from': from, 'to': to},
      );
      final data = response.data;
      if (data == null) throw unreadable;
      return parse(data);
    } on DioException catch (e) {
      throw _apiClient.mapDioException(e);
    } catch (e) {
      if (e is AppFailure) rethrow;
      throw unreadable;
    }
  }
}
