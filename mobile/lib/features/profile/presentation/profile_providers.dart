import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/profile_repository.dart';
import '../domain/photo_crop.dart';

final profileRepositoryProvider = Provider<ProfileRepository>(
  (ref) => ProfileRepository(ref.watch(apiClientProvider)),
);

/// The bytes of a picture chosen on the device, or null when the person gave up.
final profilePhotoPickerProvider = Provider<Future<Uint8List?> Function()>(
  (ref) => () async {
    final result = await FilePicker.pickFiles(type: FileType.image);
    if (result.isEmpty) return null;
    final file = result.first;
    const tooLarge = PhotoTooLarge('Escolha uma imagem de até 10 MB.');
    final declared = await file.length();
    if (declared != null && declared > photoMaxInputBytes) throw tooLarge;
    final bytes = await file.readAsBytes();
    if (bytes.length > photoMaxInputBytes) throw tooLarge;
    return bytes;
  },
);

/// A photo to show. Without a [ministryId] it is the signed-in person's own.
typedef AvatarKey = ({String? ministryId, String? memberId, String? version});

/// Bumped to ask again for the photos fetched without a known version.
final avatarProbeEpochProvider = StateProvider<int>((ref) => 0);

/// Photos need the session header, so they are fetched as bytes and kept in
/// memory only. Another account signing in rebuilds every entry.
final avatarBytesProvider = FutureProvider.autoDispose
    .family<Uint8List?, AvatarKey>((ref, key) async {
      ref.watch(authNotifierProvider.select((state) => state.user?.id));
      // A versioned entry changes key with the picture; the others cannot.
      if (key.version == null) ref.watch(avatarProbeEpochProvider);
      final repository = ref.watch(profileRepositoryProvider);
      final link = ref.keepAlive();
      try {
        return key.ministryId == null
            ? await repository.getMyAvatar()
            : await repository.getMemberAvatar(key.ministryId!, key.memberId!);
      } catch (_) {
        // Not remembered: a network failure must not hide the photo for good.
        link.close();
        rethrow;
      }
    });

/// Photo version of every known member (null without a photo), by member id and
/// user id. Another ministry is another provider, so answers never mix.
final memberPhotosProvider = FutureProvider.autoDispose
    .family<Map<String, String?>, String>((ref, ministryId) async {
      ref.watch(authNotifierProvider.select((state) => state.user?.id));
      final members = await ref
          .watch(membersRepositoryProvider)
          .getMembers(ministryId);
      return {
        for (final member in members) ...{
          member.id: member.avatarVersion,
          if (member.userId != null) member.userId!: member.avatarVersion,
        },
      };
    });
