import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Centralized brand color tokens matching LouvAIO official identity.
///
/// Values come from docs/design/direcao-visual.md.
class AppColors {
  static const green = Color(0xFF0F2A1F);
  static const terracotta = Color(0xFFB85A3C);
  static const cream = Color(0xFFF5EFE6);
  static const black = Color(0xFF121212);

  // Sereno — light base (docs/design/direcao-visual.md)
  static const lightBackground = Color(0xFFF5EFE6);
  static const lightCard = Color(0xFFFBF8F3);
  static const lightSurfaceSecondary = Color(0xFFE9E1D4);
  static const lightText = Color(0xFF1C2B24);
  static const lightTextSecondary = Color(0xFF5A675F);
  static const lightBorderStrong = Color(0xFFC9BFAF);
  static const onBrandSecondary = Color(0xFFC9D6CE);
  static const accentOnBrand = Color(0xFFE9A07F);
  static const terracottaPressed = Color(0xFF8E4229);
  /// Accent for small text: [terracotta] stays below 4.5:1 on light surfaces.
  static const terracottaText = Color(0xFF9E4427);
  static const successContainer = Color(0xFFDCE8DF);
  static const onSuccessContainer = Color(0xFF1F5133);
  static const pendingContainer = Color(0xFFF4DDD2);
  static const onPendingContainer = Color(0xFF8E4229);
  static const infoContainer = Color(0xFFE6F0F5);
  static const info = Color(0xFF1C5368);

  // Sereno — dark base, outside the mixer
  static const darkBackground = Color(0xFF121C17);
  static const darkSurface = Color(0xFF1A2620);
  /// Secondary surface: chips, dividers and highlighted blocks.
  static const darkCard = Color(0xFF25332C);
  static const darkBorderStrong = Color(0xFF3A4A41);
  static const darkText = Color(0xFFF0E9DD);
  static const darkTextSecondary = Color(0xFFA9B5AD);
  static const darkBrand = Color(0xFF23463A);
  static const darkAccent = Color(0xFFE9A07F);
  static const darkAccentPressed = Color(0xFFF5C2A8);
  static const darkOnAccent = Color(0xFF121C17);
  static const darkSuccessContainer = Color(0xFF1F3A2B);
  static const darkOnSuccessContainer = Color(0xFFA9D3B8);
  static const darkPendingContainer = Color(0xFF432A20);
  static const darkOnPendingContainer = Color(0xFFF2BDA5);
  static const darkErrorContainer = Color(0xFF432220);
  static const darkError = Color(0xFFF4A9A0);
  static const darkWarningContainer = Color(0xFF3B3018);
  static const darkWarning = Color(0xFFE8C77A);
  static const darkInfoContainer = Color(0xFF1B3040);
  static const darkInfo = Color(0xFF9FC4E8);

  // Status colors
  static const error = Color(0xFFBA1A1A);
  static const success = Color(0xFF2E7D32);
  static const warning = Color(0xFFED6C02);
}

/// Estúdio tokens: the rehearsal mixer is always dark, whatever the app theme.
class StudioColors {
  static const background = Color(0xFF0B1612);
  static const surface = Color(0xFF13211B);
  static const trackRow = Color(0xFF101C17);
  static const control = Color(0xFF1E2C26);
  static const rail = Color(0xFF22322B);
  static const text = Color(0xFFEDE6DA);
  static const textSecondary = Color(0xFF9AA89F);
  static const accent = Color(0xFFE9A07F);

  static const vocals = Color(0xFFE9A07F);
  static const drums = Color(0xFFD9705A);
  /// Drums as text over [control] or [rail].
  static const drumsText = Color(0xFFE07E69);
  static const bass = Color(0xFF7FA7D9);
  static const acousticGuitar = Color(0xFFD8C27A);
  static const electricGuitar = Color(0xFFB795DE);
  static const keys = Color(0xFF6FC2A8);
  static const click = Color(0xFF9AA89F);
  static const guide = Color(0xFFEDE6DA);

  /// Cycle for tracks with other names.
  static const instrumentCycle = [
    vocals, drums, bass, acousticGuitar, electricGuitar, keys, click, guide,
  ];
}

/// Darker instrument colors for light screens (import). Graphic use, not text.
class LightInstrumentColors {
  static const vocals = Color(0xFFC9764F);
  static const drums = Color(0xFFB5523E);
  static const bass = Color(0xFF4D79AD);
  static const acousticGuitar = Color(0xFFA88A2E);
  static const electricGuitar = Color(0xFF8A62B8);
  static const keys = Color(0xFF3E9479);
  static const click = Color(0xFF7A857E);
  static const guide = Color(0xFF5A675F);
}

/// Font families bundled in pubspec.yaml.
class AppFonts {
  static const display = 'Fraunces';
  static const body = 'Inter';
  static const mono = 'JetBrains Mono';
}

/// Shape and spacing tokens (4 px base).
class AppShape {
  static const control = 14.0;
  static const list = 20.0;
  static const card = 24.0;
  static const sheet = 28.0;
  static const minTouchTarget = 44.0;
  static const primaryButtonHeight = 52.0;
  static const mobileGutter = 24.0;
}

/// Material 3 Themes for LouvAIO.
class AppTheme {
  /// Dark system bars: navigation bar painted with the dark surface so no
  /// light strip appears under the app or modal sheets.
  static const SystemUiOverlayStyle darkSystemOverlayStyle = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
    systemNavigationBarColor: AppColors.darkSurface,
    systemNavigationBarDividerColor: AppColors.darkSurface,
    systemNavigationBarIconBrightness: Brightness.light,
    systemNavigationBarContrastEnforced: false,
  );

  /// Default light bars, for screens without a colored app bar: dark icons and
  /// a system navigation bar in the page color.
  static const SystemUiOverlayStyle lightSystemOverlayStyle = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.dark,
    statusBarBrightness: Brightness.light,
    systemNavigationBarColor: AppColors.lightBackground,
    systemNavigationBarDividerColor: AppColors.lightBackground,
    systemNavigationBarIconBrightness: Brightness.dark,
    systemNavigationBarContrastEnforced: false,
  );

  /// Light theme under the green app bar: only the status icons change.
  static const SystemUiOverlayStyle lightAppBarOverlayStyle = SystemUiOverlayStyle(
    statusBarColor: Colors.transparent,
    statusBarIconBrightness: Brightness.light,
    statusBarBrightness: Brightness.dark,
    systemNavigationBarColor: AppColors.lightBackground,
    systemNavigationBarDividerColor: AppColors.lightBackground,
    systemNavigationBarIconBrightness: Brightness.dark,
    systemNavigationBarContrastEnforced: false,
  );

  /// Bars for the current theme. [aboveNavigation] paints the system bar like
  /// the app's bottom navigation, which sits right above it.
  static SystemUiOverlayStyle systemOverlayFor(
    Brightness brightness, {
    bool aboveNavigation = false,
  }) {
    if (brightness == Brightness.dark) return darkSystemOverlayStyle;
    return aboveNavigation
        ? lightSystemOverlayStyle.copyWith(
            systemNavigationBarColor: AppColors.lightCard,
            systemNavigationBarDividerColor: AppColors.lightCard,
          )
        : lightSystemOverlayStyle;
  }

  static NavigationBarThemeData _navigationBar({
    required Color background,
    required Color accent,
    required Color selected,
    required Color unselected,
  }) {
    Color colorOf(Set<WidgetState> states) =>
        states.contains(WidgetState.selected) ? selected : unselected;
    return NavigationBarThemeData(
      height: 72,
      backgroundColor: background,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      indicatorColor: accent,
      indicatorShape: const _TopBarIndicator(),
      iconTheme: WidgetStateProperty.resolveWith(
        (states) => IconThemeData(size: 22, color: colorOf(states)),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (states) => TextStyle(
          fontFamily: AppFonts.body,
          fontSize: 11,
          fontWeight: states.contains(WidgetState.selected)
              ? FontWeight.w600
              : FontWeight.w500,
          color: colorOf(states),
        ),
      ),
    );
  }

  static NavigationRailThemeData _navigationRail({
    required Color background,
    required Color indicator,
    required Color unselected,
    required Color text,
  }) {
    return NavigationRailThemeData(
      backgroundColor: background,
      indicatorColor: indicator,
      selectedIconTheme: const IconThemeData(color: AppColors.cream),
      unselectedIconTheme: IconThemeData(color: unselected),
      selectedLabelTextStyle: TextStyle(
        fontFamily: AppFonts.body,
        fontSize: 12,
        fontWeight: FontWeight.w600,
        color: text,
      ),
      unselectedLabelTextStyle: TextStyle(
        fontFamily: AppFonts.body,
        fontSize: 12,
        color: unselected,
      ),
    );
  }

  /// Only families and weights: sizes stay at the Material 3 defaults.
  static const _serifTitle = TextStyle(
    fontFamily: AppFonts.display,
    fontWeight: FontWeight.w400,
  );
  static const _serifSection = TextStyle(
    fontFamily: AppFonts.display,
    fontWeight: FontWeight.w600,
  );
  static const textTheme = TextTheme(
    displayLarge: _serifTitle,
    displayMedium: _serifTitle,
    displaySmall: _serifTitle,
    headlineLarge: _serifTitle,
    headlineMedium: _serifTitle,
    headlineSmall: _serifTitle,
    titleLarge: _serifSection,
  );

  static ThemeData get lightTheme {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: AppColors.green,
      brightness: Brightness.light,
      primary: AppColors.green,
      onPrimary: AppColors.cream,
      // Without these Material derives mint greens from the seed.
      primaryContainer: AppColors.pendingContainer,
      onPrimaryContainer: AppColors.green,
      tertiary: AppColors.info,
      onTertiary: Colors.white,
      tertiaryContainer: AppColors.infoContainer,
      onTertiaryContainer: AppColors.info,
      // Used for accent text and icons, so it takes the 4.5:1 terracotta.
      secondary: AppColors.terracottaText,
      onSecondary: Colors.white,
      surface: AppColors.lightBackground,
      onSurface: AppColors.lightText,
      onSurfaceVariant: AppColors.lightTextSecondary,
      surfaceContainerLowest: AppColors.lightCard,
      surfaceContainerLow: AppColors.lightCard,
      surfaceContainer: AppColors.lightCard,
      surfaceContainerHigh: AppColors.lightSurfaceSecondary,
      surfaceContainerHighest: AppColors.lightSurfaceSecondary,
      secondaryContainer: AppColors.lightSurfaceSecondary,
      onSecondaryContainer: AppColors.lightText,
      outlineVariant: AppColors.lightSurfaceSecondary,
      error: AppColors.error,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      fontFamily: AppFonts.body,
      textTheme: textTheme,
      scaffoldBackgroundColor: AppColors.lightBackground,
      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.green,
        foregroundColor: AppColors.cream,
        elevation: 0,
        centerTitle: false,
        systemOverlayStyle: lightAppBarOverlayStyle,
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        surfaceTintColor: Colors.transparent,
      ),
      navigationBarTheme: _navigationBar(
        background: AppColors.lightCard,
        accent: AppColors.terracotta,
        selected: AppColors.lightText,
        unselected: AppColors.lightTextSecondary,
      ),
      navigationRailTheme: _navigationRail(
        background: AppColors.lightCard,
        indicator: AppColors.green,
        unselected: AppColors.lightTextSecondary,
        text: AppColors.lightText,
      ),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(
        backgroundColor: AppColors.terracotta,
        foregroundColor: Colors.white,
      ),
      cardTheme: CardThemeData(
        color: AppColors.lightCard,
        elevation: 1,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.green,
          foregroundColor: AppColors.cream,
          minimumSize: const Size.fromHeight(48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
      ),
    );
  }

  static ThemeData get darkTheme {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: AppColors.green,
      brightness: Brightness.dark,
      primary: AppColors.darkAccent,
      onPrimary: AppColors.darkOnAccent,
      primaryContainer: AppColors.darkBrand,
      onPrimaryContainer: AppColors.cream,
      secondary: AppColors.darkAccent,
      onSecondary: AppColors.darkOnAccent,
      secondaryContainer: AppColors.darkCard,
      onSecondaryContainer: AppColors.darkText,
      tertiary: AppColors.darkInfo,
      onTertiary: AppColors.darkOnAccent,
      tertiaryContainer: AppColors.darkInfoContainer,
      onTertiaryContainer: AppColors.darkInfo,
      surface: AppColors.darkSurface,
      onSurface: AppColors.darkText,
      onSurfaceVariant: AppColors.darkTextSecondary,
      surfaceContainerLowest: AppColors.darkBackground,
      surfaceContainerLow: AppColors.darkSurface,
      surfaceContainer: AppColors.darkSurface,
      surfaceContainerHigh: AppColors.darkCard,
      surfaceContainerHighest: AppColors.darkCard,
      outlineVariant: AppColors.darkBorderStrong,
      error: AppColors.darkError,
      onError: AppColors.darkOnAccent,
      errorContainer: AppColors.darkErrorContainer,
      onErrorContainer: AppColors.darkError,
    );

    return ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      fontFamily: AppFonts.body,
      textTheme: textTheme,
      scaffoldBackgroundColor: AppColors.darkBackground,
      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.darkSurface,
        foregroundColor: AppColors.darkText,
        elevation: 0,
        centerTitle: false,
        systemOverlayStyle: darkSystemOverlayStyle,
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: AppColors.darkSurface,
        modalBackgroundColor: AppColors.darkSurface,
        surfaceTintColor: Colors.transparent,
      ),
      navigationBarTheme: _navigationBar(
        background: AppColors.darkSurface,
        accent: AppColors.darkAccent,
        selected: AppColors.darkText,
        unselected: AppColors.darkTextSecondary,
      ),
      navigationRailTheme: _navigationRail(
        background: AppColors.darkSurface,
        indicator: AppColors.darkBrand,
        unselected: AppColors.darkTextSecondary,
        text: AppColors.darkText,
      ),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(
        backgroundColor: AppColors.darkAccent,
        foregroundColor: AppColors.darkOnAccent,
      ),
      cardTheme: CardThemeData(
        color: AppColors.darkSurface,
        elevation: 1,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: AppColors.darkAccent,
          foregroundColor: AppColors.darkOnAccent,
          minimumSize: const Size.fromHeight(48),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
          ),
        ),
      ),
    );
  }
}

/// Short terracotta bar above the selected icon, in place of Material's pill.
class _TopBarIndicator extends ShapeBorder {
  const _TopBarIndicator();

  @override
  EdgeInsetsGeometry get dimensions => EdgeInsets.zero;

  @override
  Path getOuterPath(Rect rect, {TextDirection? textDirection}) {
    final bar = Rect.fromCenter(
      center: Offset(rect.center.dx, rect.top - 4),
      width: 22,
      height: 3,
    );
    return Path()
      ..addRRect(RRect.fromRectAndRadius(bar, const Radius.circular(3)));
  }

  @override
  Path getInnerPath(Rect rect, {TextDirection? textDirection}) =>
      getOuterPath(rect, textDirection: textDirection);

  @override
  void paint(Canvas canvas, Rect rect, {TextDirection? textDirection}) {}

  @override
  ShapeBorder scale(double t) => this;
}
