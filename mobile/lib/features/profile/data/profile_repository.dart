import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../core/http/api_client.dart';

/// The signed-in account's own name and photo, and members' photos. The target of
/// every write is the session account.
class ProfileRepository {
  final ApiClient _api;

  const ProfileRepository(this._api);

  Future<String> updateName(String name) async {
    final data = await _send(
      () => _api.dio.patch<Map<String, dynamic>>(
        '/auth/me',
        data: {'name': name.trim()},
      ),
    );
    return data?['name'] as String? ?? name.trim();
  }

  /// Returns the version of the stored picture.
  Future<String> uploadAvatar(Uint8List jpeg) async {
    final data = await _send(
      () => _api.dio.put<Map<String, dynamic>>(
        '/auth/me/avatar',
        data: jpeg,
        options: Options(contentType: 'image/jpeg'),
      ),
    );
    return data?['avatar_version'] as String? ?? '';
  }

  Future<void> removeAvatar() async {
    await _send(() => _api.dio.delete<Map<String, dynamic>>('/auth/me/avatar'));
  }

  Future<Uint8List?> getMyAvatar() => _photo('/auth/me/avatar');

  Future<Uint8List?> getMemberAvatar(String ministryId, String memberId) =>
      _photo(
        '/ministries/${Uri.encodeComponent(ministryId)}'
        '/members/${Uri.encodeComponent(memberId)}/avatar',
      );

  Future<T?> _send<T>(Future<Response<T>> Function() request) async {
    try {
      return (await request()).data;
    } on DioException catch (e) {
      throw _api.mapDioException(e);
    }
  }

  /// Null when the person has no photo the caller may see.
  Future<Uint8List?> _photo(String path) async {
    try {
      final response = await _api.dio.get<List<int>>(
        path,
        options: Options(responseType: ResponseType.bytes),
      );
      final data = response.data;
      return data == null || data.isEmpty ? null : Uint8List.fromList(data);
    } on DioException catch (e) {
      if (e.response?.statusCode == 404) return null;
      throw _api.mapDioException(e);
    }
  }
}
