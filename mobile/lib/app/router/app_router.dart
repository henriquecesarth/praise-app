import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../features/auth/presentation/controllers/auth_controller.dart';
import '../../features/auth/presentation/login_screen.dart';
import '../../features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import '../../features/ministry_context/presentation/ministry_empty_screen.dart';
import '../../features/ministry_context/presentation/ministry_selector_screen.dart';
import '../../features/profile/presentation/foreground_refresh.dart';
import '../providers.dart';
import '../shell/app_shell.dart';
import '../../features/ministry_audio/domain/ministry_audio_models.dart';
import '../../features/ministry_audio/presentation/views/ministry_audio_library_screen.dart';
import '../../features/ministry_audio/presentation/views/ministry_audio_mixer_screen.dart';
import '../../features/vocal/presentation/vocal_player_screen.dart';
import '../../features/rehearsal_packages/presentation/views/rehearsal_packages_screen.dart';

bool shouldPreservePendingShareOnAuthentication(
  AuthState? previous, {
  required bool hasAuthenticatedSession,
}) => !hasAuthenticatedSession && previous?.user == null;

GoRouter createRouter(Ref ref) {
  final rootNavKey = ref.watch(rootNavigatorKeyProvider);
  final refreshNotifier = _RouterRefreshNotifier(ref, rootNavKey);

  return GoRouter(
    navigatorKey: rootNavKey,
    initialLocation: '/',
    refreshListenable: refreshNotifier,
    redirect: (BuildContext context, GoRouterState state) {
      final auth = ref.read(authNotifierProvider);
      final ministry = ref.read(ministryContextNotifierProvider);
      final loc = state.matchedLocation;
      final isLoggingIn = loc == '/login';
      final isNoMinistry = loc == '/no-ministry';
      final isSelectMinistry = loc == '/select-ministry';

      if (auth.isInitializing) {
        return loc == '/' ? null : '/';
      }

      if (auth.hasBootstrapError) {
        return loc == '/' ? null : '/';
      }

      if (!auth.isAuthenticated) {
        return isLoggingIn ? null : '/login';
      }

      // Ministry audio library: dev/staging opt-in only (never production),
      // signed in AND with a ready ministry; direct navigation included.
      if (loc.startsWith(MinistryAudioLibraryScreen.routePath)) {
        final allowed = ref.read(ministryAudioLibraryEnabledProvider) &&
            !ref.read(appEnvironmentProvider).isProduction &&
            ministry.isReady;
        if (!allowed) return '/';
        if (loc.contains('/mixer/') &&
            !MinistryAudioContract.recordingIdPattern
                .hasMatch(state.pathParameters['recordingId'] ?? '')) {
          return MinistryAudioLibraryScreen.routePath;
        }
        return null;
      }

      if (loc == '/rehearsal-packages' &&
          !ref.read(localRehearsalPackagesEnabledProvider)) {
        return '/';
      }

      // Authenticated users can access the vocal and offline rehearsal modules offline or online.
      if (loc == '/vocal' || loc == '/rehearsal-packages') return null;

      // Authenticated users should not be on /login
      if (isLoggingIn) {
        if (ministry.isEmpty) return '/no-ministry';
        if (ministry.needsSelection) return '/select-ministry';
        return '/';
      }

      // During active loading or error, remain on current screen
      if (ministry.isInitializing || ministry.isLoading || ministry.hasError) {
        return null;
      }

      if (ministry.isEmpty) {
        return isNoMinistry ? null : '/no-ministry';
      }

      if (ministry.needsSelection) {
        return isSelectMinistry ? null : '/select-ministry';
      }

      if (ministry.isReady) {
        if (isNoMinistry || isSelectMinistry) {
          return '/';
        }
        return null;
      }

      return null;
    },
    routes: [
      GoRoute(
        path: MinistryAudioLibraryScreen.routePath,
        name: 'ministry-audio-library',
        builder: (_, __) => const MinistryAudioLibraryScreen(),
        routes: [
          GoRoute(
            path: 'mixer/:recordingId',
            name: 'ministry-audio-mixer',
            builder: (_, state) {
              final extra = state.extra;
              final rec = extra is MinistryAudioRecording ? extra : null;
              return MinistryAudioMixerScreen(
                recordingId: state.pathParameters['recordingId']!,
                title: rec?.title,
                subtitle: rec == null
                    ? null
                    : [
                        if (rec.artist.isNotEmpty) rec.artist,
                        if (rec.version.isNotEmpty) 'Versão ${rec.version}',
                      ].join(' • '),
              );
            },
          ),
        ],
      ),
      GoRoute(
        path: '/vocal',
        name: 'vocal-player',
        builder: (_, __) => const VocalPlayerScreen(),
      ),
      GoRoute(
        path: '/rehearsal-packages',
        name: 'rehearsal-packages',
        builder: (_, __) => const RehearsalPackagesScreen(),
      ),
      GoRoute(
        path: '/',
        name: 'home',
        // Watched by the page, not by the router's own `ref`: a change in the
        // account must not build a new router and drop the open screens.
        builder: (_, __) => Consumer(builder: (context, ref, _) {
          final auth = ref.watch(authNotifierProvider);
          if (auth.isInitializing) {
            return const Scaffold(
              body: Center(child: CircularProgressIndicator()),
            );
          }
          if (auth.hasBootstrapError) {
            final theme = Theme.of(context);
            return Scaffold(
              appBar: AppBar(title: const Text('LouvAIO')),
              body: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24.0),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.cloud_off_outlined,
                        size: 56,
                        color: theme.colorScheme.error,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        'Falha na conexão',
                        style: theme.textTheme.titleLarge?.copyWith(
                          fontWeight: FontWeight.bold,
                        ),
                      ),
                      const SizedBox(height: 8),
                      Text(
                        auth.failure?.message ??
                            'Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.',
                        textAlign: TextAlign.center,
                        style: theme.textTheme.bodyMedium?.copyWith(
                          color: theme.colorScheme.onSurface.withValues(
                            alpha: 0.7,
                          ),
                        ),
                      ),
                      const SizedBox(height: 24),
                      FilledButton.icon(
                        onPressed: () {
                          ref
                              .read(authNotifierProvider.notifier)
                              .retryBootstrap();
                        },
                        icon: const Icon(Icons.refresh),
                        label: const Text('Tentar novamente'),
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: () {
                          ref.read(authNotifierProvider.notifier).logout();
                        },
                        child: const Text('Sair da Conta'),
                      ),
                    ],
                  ),
                ),
              ),
            );
          }
          return const ForegroundRefresh(child: AppShell());
        }),
      ),
      GoRoute(
        path: '/app',
        name: 'app',
        redirect: (BuildContext context, GoRouterState state) => '/',
      ),
      GoRoute(
        path: '/login',
        name: 'login',
        builder: (BuildContext context, GoRouterState state) =>
            const LoginScreen(),
      ),
      GoRoute(
        path: '/select-ministry',
        name: 'select-ministry',
        builder: (BuildContext context, GoRouterState state) =>
            const MinistrySelectorScreen(),
      ),
      GoRoute(
        path: '/no-ministry',
        name: 'no-ministry',
        builder: (BuildContext context, GoRouterState state) =>
            const MinistryEmptyScreen(),
      ),
    ],
  );
}

class _RouterRefreshNotifier extends ChangeNotifier {
  bool _hasAuthenticatedSession = false;
  final GlobalKey<NavigatorState> _rootNavKey;

  _RouterRefreshNotifier(Ref ref, this._rootNavKey) {
    // Early initialize push listeners so pre-auth notification taps and foreground handlers are active
    Future.microtask(() {
      try {
        ref.read(pushNotificationNotifierProvider.notifier).initializeEarly();
      } catch (_) {}
      try {
        ref.read(shareIntentRouterProvider).initialize();
      } catch (_) {}
    });

    ref.listen<AuthState>(authNotifierProvider, (previous, next) {
      if (next.isAuthenticated && previous?.user?.id != next.user?.id) {
        final isInitialAuthentication =
            shouldPreservePendingShareOnAuthentication(
              previous,
              hasAuthenticatedSession: _hasAuthenticatedSession,
            );
        resetAuthenticatedFeatures(
          ref,
          preservePendingShareIntent: isInitialAuthentication,
          preserveSavedMinistrySelection: isInitialAuthentication,
        );
        _hasAuthenticatedSession = true;
        ref
            .read(ministryContextNotifierProvider.notifier)
            .bootstrap(userId: next.user?.id);
      } else if (next.isUnauthenticated) {
        final isInitialUnauthenticated =
            previous == null || previous.isInitializing;
        resetAuthenticatedFeatures(
          ref,
          preservePendingShareIntent: isInitialUnauthenticated,
        );
        _hasAuthenticatedSession = false;
      }
      notifyListeners();
    });

    ref.listen<MinistryContextState>(ministryContextNotifierProvider, (
      previous,
      next,
    ) {
      if (next.isReady) {
        // Trigger push notification sync upon authenticated bootstrap
        try {
          ref
              .read(pushNotificationNotifierProvider.notifier)
              .initializeAndSync();
        } catch (_) {}
        _dispatchPendingNotificationAfterNavigationReady(ref, _rootNavKey);
      }
      if (next.isReady || next.isEmpty) {
        _dispatchPendingShareAfterNavigationReady(ref, _rootNavKey);
      }
      notifyListeners();
    });

    // Handle case where auth is already authenticated before router initialization
    final auth = ref.read(authNotifierProvider);
    final ministry = ref.read(ministryContextNotifierProvider);
    if (auth.isAuthenticated && ministry.isInitializing) {
      Future.microtask(() {
        ref
            .read(ministryContextNotifierProvider.notifier)
            .bootstrap(userId: auth.user?.id);
      });
    } else if (auth.isAuthenticated && (ministry.isReady || ministry.isEmpty)) {
      Future.microtask(() {
        if (ministry.isReady) {
          try {
            ref
                .read(pushNotificationNotifierProvider.notifier)
                .initializeAndSync();
          } catch (_) {}
          try {
            ref.read(notificationRouterProvider).dispatchPendingIfReady();
          } catch (_) {}
        }
        _dispatchPendingShareAfterNavigationReady(ref, _rootNavKey);
      });
    }
  }
}

/// Waits for the frame, so a redirect away from the ministry picker does not
/// take the opened screen with it.
void _dispatchPendingNotificationAfterNavigationReady(
  Ref ref,
  GlobalKey<NavigatorState> navigatorKey,
) {
  WidgetsBinding.instance.addPostFrameCallback((_) {
    if (navigatorKey.currentState == null) return;
    try {
      ref.read(notificationRouterProvider).dispatchPendingIfReady();
    } catch (_) {}
  });
  WidgetsBinding.instance.ensureVisualUpdate();
}

void _dispatchPendingShareAfterNavigationReady(
  Ref ref,
  GlobalKey<NavigatorState> navigatorKey,
) {
  WidgetsBinding.instance.addPostFrameCallback((_) {
    if (navigatorKey.currentState == null) return;
    try {
      ref.read(shareIntentRouterProvider).dispatchPendingIfReady();
    } catch (_) {}
  });
}
