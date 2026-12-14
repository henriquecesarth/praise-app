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

/// App bar of a pushed screen: page colour, serif title and, optionally, a
/// line below it with the ministry name. With [shrinkTitle] off, a title that
/// does not fit is cut instead, for bars crowded with actions.
AppBar serenoAppBar(
  BuildContext context, {
  required String title,
  String? subtitle,
  List<Widget>? actions,
  PreferredSizeWidget? bottom,
  bool shrinkTitle = true,
}) {
  final theme = Theme.of(context);
  return AppBar(
    backgroundColor: theme.scaffoldBackgroundColor,
    foregroundColor: theme.colorScheme.onSurface,
    surfaceTintColor: Colors.transparent,
    scrolledUnderElevation: 0,
    systemOverlayStyle: AppTheme.systemOverlayFor(theme.brightness),
    toolbarHeight: subtitle == null ? null : 64,
    // Long titles shrink to fit instead of being cut, and large system fonts
    // stop growing before the two lines overflow the bar.
    title: MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.2,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          if (shrinkTitle)
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerLeft,
              child: Text(
                title,
                style:
                    const TextStyle(fontFamily: AppFonts.display, fontSize: 22),
              ),
            )
          else
            Text(
              title,
              maxLines: subtitle == null ? 2 : 1,
              overflow: TextOverflow.ellipsis,
              style:
                  const TextStyle(fontFamily: AppFonts.display, fontSize: 18),
            ),
          if (subtitle != null)
            Text(
              subtitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: theme.textTheme.bodySmall
                  ?.copyWith(color: SerenoTones.of(context).muted),
            ),
        ],
      ),
    ),
    actions: actions,
    bottom: bottom,
  );
}

/// Card without a border, told apart by its surface colour.
const serenoCardShape = RoundedRectangleBorder(
  borderRadius: BorderRadius.all(Radius.circular(AppShape.list)),
);

/// Border of a form field, with the control radius.
const serenoFieldBorder = OutlineInputBorder(
  borderRadius: BorderRadius.all(Radius.circular(AppShape.control)),
);

/// Search field on the card surface.
InputDecoration serenoSearchDecoration(
  BuildContext context, {
  required String hintText,
  Widget? suffixIcon,
}) {
  final border = OutlineInputBorder(
    borderRadius: BorderRadius.circular(AppShape.control),
    borderSide: BorderSide.none,
  );
  return InputDecoration(
    hintText: hintText,
    prefixIcon: const Icon(Icons.search, size: 20),
    suffixIcon: suffixIcon,
    isDense: true,
    filled: true,
    fillColor: SerenoTones.of(context).card,
    border: border,
    enabledBorder: border,
    focusedBorder: border.copyWith(
      borderSide: BorderSide(color: SerenoTones.of(context).accent, width: 2),
    ),
  );
}

/// Pill filter chips: secondary surface, brand colour when selected.
class SerenoChipTheme extends StatelessWidget {
  final Widget child;

  const SerenoChipTheme({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tones = SerenoTones.of(context);
    return Theme(
      data: theme.copyWith(
        chipTheme: theme.chipTheme.copyWith(
          color: WidgetStateProperty.resolveWith(
            (states) => states.contains(WidgetState.selected)
                ? tones.brand
                : tones.surface2,
          ),
          labelStyle: TextStyle(
            fontFamily: AppFonts.body,
            fontSize: 13,
            fontWeight: FontWeight.w500,
            color: WidgetStateColor.resolveWith(
              (states) => states.contains(WidgetState.selected)
                  ? AppColors.cream
                  : theme.colorScheme.onSurface,
            ),
          ),
          checkmarkColor: AppColors.cream,
          side: BorderSide.none,
          shape: const StadiumBorder(),
        ),
      ),
      child: child,
    );
  }
}

/// Initials of a person in a list or sheet; [highlighted] marks an admin.
class SerenoInitials extends StatelessWidget {
  final String initials;
  final bool highlighted;
  final double radius;

  const SerenoInitials(
    this.initials, {
    super.key,
    this.highlighted = false,
    this.radius = 22,
  });

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    return CircleAvatar(
      radius: radius,
      backgroundColor: highlighted ? tones.brand : tones.surface2,
      child: Text(
        initials,
        style: TextStyle(
          fontSize: radius * 0.65,
          fontWeight: FontWeight.w600,
          color: highlighted
              ? AppColors.cream
              : Theme.of(context).colorScheme.onSurface,
        ),
      ),
    );
  }
}

/// Small pill with a role or a state; [highlighted] uses the brand colour.
class SerenoBadge extends StatelessWidget {
  final String label;
  final bool highlighted;

  const SerenoBadge(this.label, {super.key, this.highlighted = false});

  @override
  Widget build(BuildContext context) {
    final tones = SerenoTones.of(context);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: highlighted ? tones.brand : tones.surface2,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: highlighted
              ? AppColors.cream
              : Theme.of(context).colorScheme.onSurface,
        ),
      ),
    );
  }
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

  /// Wraps the default avatar with the person's photo.
  final Widget Function(Widget initials)? avatar;

  const SerenoMemberChip({
    super.key,
    required this.name,
    this.confirmed,
    this.avatar,
  });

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
          () {
            final initials =
                SerenoAvatar(name: name, highlighted: confirmed == true);
            return avatar?.call(initials) ?? initials;
          }(),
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
