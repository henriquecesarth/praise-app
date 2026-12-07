import 'package:flutter/material.dart';

import '../../../../app/theme/app_theme.dart';
import '../../domain/schedule_presence.dart';

/// Colors of the Sereno base that Material's scheme does not name.
class SerenoTones {
  final Color card;
  final Color surface2;
  final Color brand;
  final Color accent;
  final Color accentText;
  final Color onAccent;
  final Color muted;
  final Color successContainer;
  final Color onSuccessContainer;
  final Color pendingContainer;
  final Color onPendingContainer;

  const SerenoTones._({
    required this.card,
    required this.surface2,
    required this.brand,
    required this.accent,
    required this.accentText,
    required this.onAccent,
    required this.muted,
    required this.successContainer,
    required this.onSuccessContainer,
    required this.pendingContainer,
    required this.onPendingContainer,
  });

  static const light = SerenoTones._(
    card: AppColors.lightCard,
    surface2: AppColors.lightSurfaceSecondary,
    brand: AppColors.green,
    accent: AppColors.terracotta,
    accentText: AppColors.terracottaText,
    onAccent: Colors.white,
    muted: AppColors.lightTextSecondary,
    successContainer: AppColors.successContainer,
    onSuccessContainer: AppColors.onSuccessContainer,
    pendingContainer: AppColors.pendingContainer,
    onPendingContainer: AppColors.onPendingContainer,
  );

  static const dark = SerenoTones._(
    card: AppColors.darkSurface,
    surface2: AppColors.darkCard,
    brand: AppColors.darkBrand,
    accent: AppColors.darkAccent,
    accentText: AppColors.darkAccent,
    onAccent: AppColors.darkOnAccent,
    muted: AppColors.darkTextSecondary,
    successContainer: AppColors.darkSuccessContainer,
    onSuccessContainer: AppColors.darkOnSuccessContainer,
    pendingContainer: AppColors.darkPendingContainer,
    onPendingContainer: AppColors.darkOnPendingContainer,
  );

  static SerenoTones of(BuildContext context) =>
      Theme.of(context).brightness == Brightness.dark ? dark : light;
}

/// Uppercase small label above titles and inside cards.
class SerenoLabel extends StatelessWidget {
  final String text;
  final Color? color;

  const SerenoLabel(this.text, {super.key, this.color});

  @override
  Widget build(BuildContext context) {
    return Text(
      text.toUpperCase(),
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
      style: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.9,
        color: color ?? SerenoTones.of(context).muted,
      ),
    );
  }
}

/// Serif section title with an optional action on the right.
class SerenoSectionTitle extends StatelessWidget {
  final String title;
  final Widget? trailing;

  const SerenoSectionTitle(this.title, {super.key, this.trailing});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: Semantics(
            header: true,
            child: Text(
              title,
              style: const TextStyle(
                fontFamily: AppFonts.display,
                fontWeight: FontWeight.w600,
                fontSize: 19,
              ),
            ),
          ),
        ),
        if (trailing != null) trailing!,
      ],
    );
  }
}

/// Rounded surface holding a list of rows separated by hairlines.
class SerenoList extends StatelessWidget {
  final List<Widget> children;

  const SerenoList({super.key, required this.children});

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    return Material(
      color: tones.card,
      borderRadius: BorderRadius.circular(AppShape.list),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) Divider(height: 1, thickness: 1, color: tones.surface2),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// Numbered song row: title, artist, optional multitrack tag and key chip.
class SerenoSongRow extends StatelessWidget {
  final int number;
  final String title;
  final String? artist;
  final String? songKey;
  final bool hasMultitrack;
  final VoidCallback? onTap;

  const SerenoSongRow({
    super.key,
    required this.number,
    required this.title,
    this.artist,
    this.songKey,
    this.hasMultitrack = false,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 60),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: Row(
            children: [
              SizedBox(
                width: 28,
                child: Text(
                  '$number',
                  style: TextStyle(
                    fontFamily: AppFonts.display,
                    fontSize: 18,
                    color: tones.accentText,
                  ),
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    if (artist != null && artist!.trim().isNotEmpty)
                      Text(
                        artist!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, color: tones.muted),
                      ),
                    if (hasMultitrack)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: SerenoLabel(
                          'Multitrack',
                          color: tones.accentText,
                        ),
                      ),
                  ],
                ),
              ),
              if (songKey != null && songKey!.trim().isNotEmpty) ...[
                const SizedBox(width: 8),
                SerenoKeyChip(songKey!.trim()),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class SerenoKeyChip extends StatelessWidget {
  final String songKey;

  const SerenoKeyChip(this.songKey, {super.key});

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: 'Tom $songKey',
      excludeSemantics: true,
      child: Container(
        constraints: const BoxConstraints(minWidth: 36),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
        decoration: BoxDecoration(
          color: SerenoTones.of(context).surface2,
          borderRadius: BorderRadius.circular(10),
        ),
        child: Text(
          songKey,
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}

/// "Confirmado" / "Pendente" / "Recusado".
class SerenoStatusPill extends StatelessWidget {
  final PresenceStatus status;

  const SerenoStatusPill(this.status, {super.key});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    final (background, foreground) = switch (status) {
      PresenceStatus.confirmed => (
          tones.successContainer,
          tones.onSuccessContainer
        ),
      PresenceStatus.pending => (
          tones.pendingContainer,
          tones.onPendingContainer
        ),
      PresenceStatus.declined => (tones.surface2, theme.colorScheme.error),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        status.label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: foreground,
        ),
      ),
    );
  }
}

/// Initial inside a small circle; muted when the person has not confirmed.
class SerenoAvatar extends StatelessWidget {
  final String name;
  final bool highlighted;

  const SerenoAvatar({super.key, required this.name, this.highlighted = true});

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    final trimmed = name.trim();
    return CircleAvatar(
      radius: 14,
      backgroundColor: highlighted ? tones.brand : tones.surface2,
      child: Text(
        trimmed.isEmpty ? '?' : trimmed.characters.first.toUpperCase(),
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: highlighted ? AppColors.cream : tones.muted,
        ),
      ),
    );
  }
}

/// Team member chip: avatar, name and the answer when it is not a yes.
class SerenoMemberChip extends StatelessWidget {
  final String name;
  final bool? confirmed;

  const SerenoMemberChip({super.key, required this.name, this.confirmed});

  @override
  Widget build(BuildContext context) {
    final suffix = switch (confirmed) {
      true => '',
      false => ' (não vai)',
      null => ' (pendente)',
    };
    return Container(
      padding: const EdgeInsets.fromLTRB(5, 5, 12, 5),
      decoration: BoxDecoration(
        color: SerenoTones.of(context).card,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          SerenoAvatar(name: name, highlighted: confirmed == true),
          const SizedBox(width: 8),
          Flexible(
            child: Text(
              '$name$suffix',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 13),
            ),
          ),
        ],
      ),
    );
  }
}

/// Eyebrow with the ministry name, serif title and actions on the right.
/// Screens without an app bar use it as their header.
class SerenoScreenHeader extends StatelessWidget {
  final String? eyebrow;
  final VoidCallback? onEyebrowTap;
  final String title;
  final double titleSize;
  final List<Widget> actions;

  const SerenoScreenHeader({
    super.key,
    this.eyebrow,
    this.onEyebrowTap,
    required this.title,
    this.titleSize = 32,
    this.actions = const [],
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (eyebrow != null)
                InkWell(
                  onTap: onEyebrowTap,
                  borderRadius: BorderRadius.circular(8),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight: onEyebrowTap == null
                          ? 0
                          : AppShape.minTouchTarget,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Flexible(child: SerenoLabel(eyebrow!)),
                        if (onEyebrowTap != null)
                          Icon(
                            Icons.expand_more,
                            size: 16,
                            color: SerenoTones.of(context).muted,
                          ),
                      ],
                    ),
                  ),
                ),
              Semantics(
                header: true,
                child: Text(
                  title,
                  style: TextStyle(
                    fontFamily: AppFonts.display,
                    fontWeight: FontWeight.w400,
                    fontSize: titleSize,
                    height: 1.15,
                  ),
                ),
              ),
            ],
          ),
        ),
        ...actions,
      ],
    );
  }
}
