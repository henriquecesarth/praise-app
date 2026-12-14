import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'profile_providers.dart';

/// A person's photo, or [fallback] (their initials). Decorative: the name is
/// always written next to it.
class PersonAvatar extends StatelessWidget {
  final Widget fallback;
  final double radius;
  final String? ministryId;
  final String? memberId;

  /// Changes with the picture; null when the person has no photo.
  final String? version;

  /// Ask the server even without a known version.
  final bool probe;

  /// The signed-in person's own photo, which needs no ministry.
  final bool own;

  const PersonAvatar({
    super.key,
    required this.fallback,
    required this.radius,
    this.ministryId,
    this.memberId,
    this.version,
    this.probe = false,
    this.own = false,
  });

  @override
  Widget build(BuildContext context) {
    final wanted = own
        ? version != null
        : (version != null || probe) &&
              (ministryId?.isNotEmpty ?? false) &&
              (memberId?.isNotEmpty ?? false);
    if (!wanted) return ExcludeSemantics(child: fallback);

    final AvatarKey key = (
      ministryId: own ? null : ministryId,
      memberId: own ? null : memberId,
      version: version,
    );
    return ExcludeSemantics(
      child: Consumer(
        builder: (context, ref, _) {
          final bytes = ref.watch(avatarBytesProvider(key)).valueOrNull;
          if (bytes == null) return fallback;
          final size = radius * 2;
          return ClipOval(
            child: Image.memory(
              bytes,
              width: size,
              height: size,
              fit: BoxFit.cover,
              gaplessPlayback: true,
              cacheWidth: (size * MediaQuery.devicePixelRatioOf(context))
                  .round(),
              errorBuilder: (_, __, ___) => fallback,
            ),
          );
        },
      ),
    );
  }
}

/// The photo of a schedule participant, whose record carries only ids.
class ParticipantAvatar extends ConsumerWidget {
  final String ministryId;

  /// The member id when the record has it, else the participant id.
  final String memberId;
  final double radius;
  final Widget fallback;

  const ParticipantAvatar({
    super.key,
    required this.ministryId,
    required this.memberId,
    required this.radius,
    required this.fallback,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final photos = ref.watch(memberPhotosProvider(ministryId)).valueOrNull;
    return PersonAvatar(
      fallback: fallback,
      radius: radius,
      ministryId: ministryId,
      memberId: memberId,
      version: photos?[memberId],
      // Older records may hold a user id that the peer member list does not have.
      probe: photos != null && !photos.containsKey(memberId),
    );
  }
}
