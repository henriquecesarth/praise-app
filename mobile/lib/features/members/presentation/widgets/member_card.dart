import 'package:flutter/material.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_member.dart';
import 'package:louvaio_mobile/features/schedules/domain/ministry_role.dart';
import '../../../profile/presentation/person_avatar.dart';
import '../../../schedules/presentation/widgets/sereno_widgets.dart';
import '../../../../app/theme/app_theme.dart';

/// Presentation card for a ministry member item in the directory list.
///
/// TEMPORARY_DATA_MINIMIZATION_POLICY:
/// Ordinary members do not see email, phone, birthDate, or joinedAt.
/// Only authenticated admins of the active matching ministry see authorized email.
class MemberCard extends StatelessWidget {
  final MinistryMember member;
  final Map<String, MinistryRole> rolesById;
  final VoidCallback onTap;
  final bool isViewerAdmin;

  /// Needed to show the member's photo.
  final String? ministryId;

  const MemberCard({
    super.key,
    this.ministryId,
    required this.member,
    required this.rolesById,
    required this.onTap,
    this.isViewerAdmin = false,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    final musicalRoles = member.roleIds
        .map((id) => rolesById[id]?.name)
        .whereType<String>()
        .toList();

    return Card(
      elevation: 0,
      margin: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 4.0),
      color: SerenoTones.of(context).card,
      shape: serenoCardShape,
      child: InkWell(
        borderRadius: BorderRadius.circular(AppShape.list),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16.0, vertical: 12.0),
          child: Row(
            children: [
              PersonAvatar(
                ministryId: ministryId,
                memberId: member.id,
                version: member.avatarVersion,
                radius: 22,
                fallback: SerenoInitials(
                  member.initials,
                  highlighted: member.isAdmin,
                ),
              ),
              const SizedBox(width: 14),

              // Content
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            member.name,
                            style: theme.textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w600,
                              fontSize: 15,
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        const SizedBox(width: 8),
                        SerenoBadge(
                          member.roleLabel.toUpperCase(),
                          highlighted: member.isAdmin,
                        ),
                      ],
                    ),

                    if (isViewerAdmin && member.email.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        member.email,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: theme.colorScheme.onSurface.withValues(alpha: 0.65),
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],

                    if (musicalRoles.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 4,
                        runSpacing: 2,
                        children: musicalRoles.take(3).map((rName) {
                          return Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 1.5,
                            ),
                            decoration: BoxDecoration(
                              color: theme.colorScheme.surfaceContainerHighest
                                  .withValues(alpha: 0.6),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: Text(
                              rName,
                              style: theme.textTheme.bodySmall?.copyWith(
                                fontSize: 10,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          );
                        }).toList()
                          ..addAll(
                            musicalRoles.length > 3
                                ? [
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 5,
                                        vertical: 1.5,
                                      ),
                                      decoration: BoxDecoration(
                                        color: theme.colorScheme.surfaceContainerHighest
                                            .withValues(alpha: 0.6),
                                        borderRadius: BorderRadius.circular(4),
                                      ),
                                      child: Text(
                                        '+${musicalRoles.length - 3}',
                                        style: theme.textTheme.bodySmall?.copyWith(
                                          fontSize: 10,
                                          fontWeight: FontWeight.bold,
                                        ),
                                      ),
                                    ),
                                  ]
                                : [],
                          ),
                      ),
                    ],
                  ],
                ),
              ),

              const SizedBox(width: 8),
              Icon(
                Icons.chevron_right,
                size: 20,
                color: theme.colorScheme.onSurface.withValues(alpha: 0.3),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
