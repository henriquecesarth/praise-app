import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/app/environment/app_environment.dart';
import 'package:louvaio_mobile/core/errors/app_failure.dart';
import 'package:louvaio_mobile/core/http/api_client.dart';
import 'package:louvaio_mobile/core/logging/app_logger.dart';
import 'package:louvaio_mobile/features/reports/data/report_repository.dart';

class _Adapter implements HttpClientAdapter {
  RequestOptions? last;
  int status = 200;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    last = options;
    return ResponseBody.fromString(
      jsonEncode(
        status == 200
            ? {'from': '2026-09-15', 'to': '2027-01-13'}
            : {
                'error': {'message': 'Pessoa não encontrada neste ministério.'},
              },
      ),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  late _Adapter adapter;
  late HttpReportRepository repository;

  setUp(() {
    adapter = _Adapter();
    final dio = Dio(BaseOptions(baseUrl: 'https://api.louvaio.com/api/v1'))
      ..httpClientAdapter = adapter;
    repository = HttpReportRepository(
      apiClient: ApiClient(
        environment: const AppEnvironment(
          env: AppEnv.production,
          apiBaseUrl: 'https://api.louvaio.com/api/v1',
        ),
        logger: const AppLogger(isDebug: false),
        customDio: dio,
      ),
    );
  });

  test('asks the web endpoints with the period', () async {
    await repository.getReport('min_1', from: '2026-09-15', to: '2027-01-13');
    expect(adapter.last!.method, 'GET');
    expect(adapter.last!.uri.path, '/api/v1/ministries/min_1/reports');
    expect(adapter.last!.uri.queryParameters, {
      'from': '2026-09-15',
      'to': '2027-01-13',
    });

    await repository.getPersonReport(
      'min_1',
      'guest/1 a',
      from: '2026-09-15',
      to: '2027-01-13',
    );
    expect(
      adapter.last!.uri.toString(),
      contains('/ministries/min_1/reports/people/guest%2F1%20a?'),
    );
  });

  test('a refusal reaches the screen as the server message', () async {
    adapter.status = 404;
    await expectLater(
      repository.getPersonReport(
        'min_1',
        'x',
        from: '2026-09-15',
        to: '2027-01-13',
      ),
      throwsA(
        isA<AppFailure>().having(
          (e) => e.message,
          'message',
          contains('Pessoa não encontrada'),
        ),
      ),
    );
  });
}
