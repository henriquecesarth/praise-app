import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../app/providers.dart';
import '../../../core/http/api_client.dart';

/// Which kinds of notice reach the device. The owner is the signed-in user.
class NotificationPreferencesRepository {
  static const _path = '/auth/notifications/preferences';

  final ApiClient _apiClient;

  NotificationPreferencesRepository(this._apiClient);

  Future<Map<String, bool>> load() async {
    final response = await _apiClient.dio.get<Map<String, dynamic>>(_path);
    return _parse(response.data);
  }

  Future<Map<String, bool>> set(String category, bool enabled) async {
    final response = await _apiClient.dio
        .put<Map<String, dynamic>>(_path, data: {category: enabled});
    return _parse(response.data);
  }

  static Map<String, bool> _parse(Map<String, dynamic>? data) => {
        for (final entry in (data ?? const <String, dynamic>{}).entries)
          if (entry.value is bool) entry.key: entry.value as bool,
      };
}

final notificationPreferencesRepositoryProvider =
    Provider<NotificationPreferencesRepository>(
  (ref) => NotificationPreferencesRepository(ref.watch(apiClientProvider)),
);
