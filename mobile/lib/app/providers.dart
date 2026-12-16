import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../core/http/api_client.dart';
import '../core/logging/app_logger.dart';
import '../core/storage/preferences_storage.dart';
import '../features/auth/data/auth_repository.dart';
import '../features/auth/domain/auth_user.dart';
import '../features/auth/presentation/controllers/auth_controller.dart';
import '../features/dashboard/data/dashboard_repository.dart';
import '../features/dashboard/presentation/controllers/dashboard_controller.dart';
import '../features/ministry_audio/data/ministry_audio_download_manager.dart';
import '../features/ministry_audio/data/ministry_audio_player_port.dart';
import '../features/ministry_audio/presentation/controllers/ministry_audio_library_controller.dart';
import '../features/ministry_audio/presentation/controllers/ministry_audio_playback_controller.dart';
import '../features/ministry_audio/domain/ministry_audio_models.dart';
import '../features/ministry_audio/data/ministry_audio_repository.dart';
import '../features/ministry_audio/data/ministry_audio_storage_info.dart';
import '../features/ministry_audio/data/ministry_audio_transfer_policy.dart';
import '../features/ministry_audio/data/ministry_audio_transport.dart';
import '../features/ministry_context/data/ministry_repository.dart';
import '../features/ministry_context/presentation/controllers/ministry_context_controller.dart';
import 'environment/app_environment.dart';
import 'router/app_router.dart';
import '../features/schedules/presentation/controllers/schedule_providers.dart';
import '../features/studies/presentation/controllers/studies_providers.dart';
import '../features/repertoire/presentation/controllers/repertoire_providers.dart';
import '../features/availability/presentation/controllers/availability_providers.dart';
import '../features/push_notifications/presentation/controllers/push_notification_providers.dart';
import '../features/members/presentation/controllers/members_providers.dart';
import '../features/notifications/presentation/controllers/notification_providers.dart';
import '../features/smart_chords/presentation/controllers/smart_chord_providers.dart';
import '../features/ministry_context/presentation/controllers/create_ministry_controller.dart';
import '../features/ministry_context/presentation/controllers/join_ministry_controller.dart';
import '../features/members/presentation/controllers/invite_code_controller.dart';
import '../features/teams/presentation/controllers/teams_providers.dart';
import '../features/vocal/presentation/controllers/vocal_providers.dart';
import '../features/rehearsal_packages/presentation/controllers/rehearsal_package_controller.dart';
export '../features/schedules/presentation/controllers/schedule_providers.dart';
export '../features/studies/presentation/controllers/studies_providers.dart';
export '../features/repertoire/presentation/controllers/repertoire_providers.dart';
export '../features/availability/presentation/controllers/availability_providers.dart';
export '../features/push_notifications/presentation/controllers/push_notification_providers.dart';
export '../features/members/presentation/controllers/members_providers.dart';
export '../features/smart_chords/presentation/controllers/smart_chord_providers.dart';
export '../features/ministry_context/presentation/controllers/create_ministry_controller.dart';
export '../features/ministry_context/presentation/controllers/join_ministry_controller.dart';
export '../features/members/presentation/controllers/invite_code_controller.dart';
export '../features/teams/presentation/controllers/teams_providers.dart';
export '../features/vocal/presentation/controllers/vocal_providers.dart';
export '../features/rehearsal_packages/presentation/controllers/rehearsal_package_controller.dart';

/// Clears all authenticated feature caches from memory upon logout or user change.
/// Accepts either [Ref] or [ProviderContainer].
void resetAuthenticatedFeatures(
  dynamic refOrContainer, {
  bool preservePendingShareIntent = false,
  bool preserveSavedMinistrySelection = false,
}) {
  final dynamic container =
      refOrContainer is Ref ? refOrContainer.container : refOrContainer;
  try {
    container.read(teamFormNotifierProvider.notifier).invalidateTenant();
  } catch (_) {}
  try {
    container.read(teamFormNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(teamsListNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(createMinistryNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(joinMinistryNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(inviteCodeNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(ministryContextNotifierProvider.notifier).reset(
          preserveSavedSelection: preserveSavedMinistrySelection,
        );
  } catch (_) {}
  try {
    container.read(dashboardNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(studiesNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(scheduleListNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container
        .read(scheduleFormNotifierProvider.notifier)
        .invalidateTenant();
  } catch (_) {}
  try {
    container.read(membersDirectoryNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container
        .read(memberDetailNotifierProvider.notifier)
        .invalidateTenant();
  } catch (_) {}
  try {
    container.read(memberDetailNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(memberFormNotifierProvider.notifier).invalidateTenant();
  } catch (_) {}
  try {
    container.read(memberFormNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(adminAvailabilityNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container
        .read(manualMemberAvailabilityNotifierProvider.notifier)
        .reset();
  } catch (_) {}
  try {
    container.read(smartChordListNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(songSmartChordsNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container
        .read(smartChordRepertoireLinkNotifierProvider.notifier)
        .reset();
  } catch (_) {}
  try {
    container.read(smartChordDetailNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(smartChordFormNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(smartChordImportNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(songFormNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(repertoireFoldersNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(repertoireArtistsNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(customVocalExercisesNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(rehearsalPackagesNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(songVersionAudioBindingsNotifierProvider.notifier).reset();
  } catch (_) {}
  try {
    container.read(rehearsalPackageManagerProvider).invalidateSession();
  } catch (_) {}

  container.invalidate(createMinistryNotifierProvider);
  container.invalidate(joinMinistryNotifierProvider);
  container.invalidate(inviteCodeNotifierProvider);
  container.invalidate(dashboardNotifierProvider);
  container.invalidate(studiesNotifierProvider);
  container.invalidate(scheduleListNotifierProvider);
  container.invalidate(scheduleDetailNotifierProvider);
  container.invalidate(scheduleFormNotifierProvider);
  container.invalidate(commentsNotifierProvider);
  container.invalidate(membersDirectoryNotifierProvider);
  container.invalidate(memberDetailNotifierProvider);
  container.invalidate(memberFormNotifierProvider);
  container.invalidate(availabilityListNotifierProvider);
  container.invalidate(adminAvailabilityNotifierProvider);
  container.invalidate(manualMemberAvailabilityNotifierProvider);
  container.invalidate(repertoireListNotifierProvider);
  container.invalidate(repertoireFoldersNotifierProvider);
  container.invalidate(repertoireArtistsNotifierProvider);
  container.invalidate(songDetailNotifierProvider);
  container.invalidate(songFormNotifierProvider);
  container.invalidate(smartChordListNotifierProvider);
  container.invalidate(songSmartChordsNotifierProvider);
  container.invalidate(smartChordRepertoireLinkNotifierProvider);
  container.invalidate(smartChordDetailNotifierProvider);
  container.invalidate(smartChordFormNotifierProvider);
  container.invalidate(smartChordImportNotifierProvider);
  container.invalidate(customVocalExercisesNotifierProvider);
  container.invalidate(rehearsalPackagesNotifierProvider);
  container.invalidate(songVersionAudioBindingsNotifierProvider);
  // Close the player first (it keeps its cache lease until native confirms).
  container.invalidate(ministryAudioPlaybackControllerProvider);
  container.invalidate(ministryAudioLibraryControllerProvider);
  container.invalidate(ministryAudioRepositoryProvider);
  container.invalidate(songMultitrackSourceProvider);
  container.invalidate(multitrackSongsSourceProvider);
  container.invalidate(ministryAudioCacheProvider);
  container.invalidate(ministryAudioDownloadManagerProvider);

  container.invalidate(unreadNotificationCountProvider);
  container.invalidate(notificationListProvider);
  // The first authentication after being signed out keeps what was opened before
  // it: a shared text, or a tapped notification (only ids, and the router checks
  // the ministry against the account that signed in). Signing out or switching
  // accounts drops both.
  if (!preservePendingShareIntent) {
    try {
      container.read(notificationRouterProvider).clearPendingPayload();
    } catch (_) {}
    try {
      container.read(shareIntentRouterProvider).clearPendingPayload();
    } catch (_) {}
  }
}

/// Provider for the active runtime environment.
final appEnvironmentProvider = Provider<AppEnvironment>((ref) {
  return AppEnvironment.fromDartDefines();
});

/// Provider for the sanitizing logger.
final appLoggerProvider = Provider<AppLogger>((ref) {
  final environment = ref.watch(appEnvironmentProvider);
  return AppLogger(isDebug: !environment.isProduction);
});

/// Provider for local preferences storage.
/// Overridden in bootstrap() with the initialized SharedPreferences instance.
final preferencesStorageProvider = Provider<PreferencesStorage>((ref) {
  return InMemoryPreferencesStorage();
});

class InMemoryPreferencesStorage
    implements
        PreferencesStorage,
        UserChordFontPreferencesStorage,
        UserChordLineSpacingPreferencesStorage,
        UserPdfMarkerPreferencesStorage,
        UserVocalRangePreferencesStorage,
        UserMultitrackChoiceStorage,
        VocalPlayerVolumePreferencesStorage,
        UserMinistrySelectionStorage,
        ChordSpellingPreferenceStorage,
        UserNotificationInviteStorage {
  @override
  Future<void> setChordSpelling(String? value) async {
    if (value == null) {
      _data.remove('chordSpelling');
    } else {
      _data['chordSpelling'] = value;
    }
  }

  @override
  String? getChordSpelling() => _data['chordSpelling'];

  @override
  Future<void> setNotificationInvite(String userId, String record) async {
    _data['pushInvite:$userId'] = record;
  }

  @override
  String? getNotificationInvite(String userId) => _data['pushInvite:$userId'];

  final Map<String, String> _data = {};
  final Map<String, int> _intData = {};
  final Map<String, bool> _boolData = {};
  final Map<String, double> _doubleData = {};

  @override
  Future<void> setSelectedMinistryId(String? ministryId) async {
    if (ministryId == null) {
      _data.remove('selectedMinistryId');
    } else {
      _data['selectedMinistryId'] = ministryId;
    }
  }

  @override
  String? getSelectedMinistryId() => _data['selectedMinistryId'];

  @override
  Future<void> setSelectedMinistryIdForUser(
      String userId, String? ministryId) async {
    final key = 'selectedMinistryId:$userId';
    if (ministryId == null) {
      _data.remove(key);
    } else {
      _data[key] = ministryId;
    }
  }

  @override
  String? getSelectedMinistryIdForUser(String userId) =>
      _data['selectedMinistryId:$userId'];

  @override
  Future<void> setThemeMode(String? themeMode) async {
    if (themeMode == null) {
      _data.remove('themeMode');
    } else {
      _data['themeMode'] = themeMode;
    }
  }

  @override
  String? getThemeMode() => _data['themeMode'];

  @override
  Future<void> setUserChordFontFamily(String userId, String? fontFamily) async {
    final key = 'louvaio_chord_font_user_$userId';
    if (fontFamily == null) {
      _data.remove(key);
    } else {
      _data[key] = fontFamily;
    }
  }

  @override
  String? getUserChordFontFamily(String userId) =>
      _data['louvaio_chord_font_user_$userId'];

  @override
  Future<void> setUserChordLineSpacingPx(
      String userId, int? lineSpacingPx) async {
    final key = 'louvaio_chord_line_spacing_user_$userId';
    if (lineSpacingPx == null) {
      _intData.remove(key);
    } else {
      _intData[key] = lineSpacingPx;
    }
  }

  @override
  int? getUserChordLineSpacingPx(String userId) =>
      _intData['louvaio_chord_line_spacing_user_$userId'];

  @override
  Future<void> setUserPdfMarkerText(String userId, String? markerText) async {
    final key = 'louvaio_pdf_marker_text_user_$userId';
    if (markerText == null) {
      _data.remove(key);
    } else {
      _data[key] = markerText;
    }
  }

  @override
  String? getUserPdfMarkerText(String userId) =>
      _data['louvaio_pdf_marker_text_user_$userId'];

  @override
  Future<void> setUserPdfMarkerEnabled(String userId, bool enabled) async {
    _boolData['louvaio_pdf_marker_enabled_user_$userId'] = enabled;
  }

  @override
  bool getUserPdfMarkerEnabled(String userId) =>
      _boolData['louvaio_pdf_marker_enabled_user_$userId'] ?? false;

  @override
  Future<void> setUserVocalRange(
    String userId,
    int? minMidi,
    int? maxMidi,
  ) async {
    final minKey = 'louvaio_vocal_min_midi_user_$userId';
    final maxKey = 'louvaio_vocal_max_midi_user_$userId';
    if (minMidi == null || maxMidi == null) {
      _intData.remove(minKey);
      _intData.remove(maxKey);
    } else {
      _intData[minKey] = minMidi;
      _intData[maxKey] = maxMidi;
    }
  }

  @override
  Future<void> setUserMultitrackChoice(
      String userId, String scope, String recordingId) async {
    _data['louvaio_multitrack_user_${userId}_$scope'] = recordingId;
  }

  @override
  String? getUserMultitrackChoice(String userId, String scope) =>
      _data['louvaio_multitrack_user_${userId}_$scope'];

  @override
  (int, int)? getUserVocalRange(String userId) {
    final minVal = _intData['louvaio_vocal_min_midi_user_$userId'];
    final maxVal = _intData['louvaio_vocal_max_midi_user_$userId'];
    if (minVal == null || maxVal == null) return null;
    return (minVal, maxVal);
  }

  @override
  Future<void> setVocalPlayerVolume(double volume, {String? userId}) async {
    final clamped = volume.isFinite ? volume.clamp(0.0, 1.0) : 1.0;
    final key = userId != null && userId.isNotEmpty
        ? 'louvaio_vocal_player_volume_user_$userId'
        : 'louvaio_vocal_player_volume_default';
    _doubleData[key] = clamped;
  }

  @override
  double? getVocalPlayerVolume({String? userId}) {
    if (userId != null && userId.isNotEmpty) {
      final specific = _doubleData['louvaio_vocal_player_volume_user_$userId'];
      if (specific != null && specific.isFinite) {
        return specific.clamp(0.0, 1.0);
      }
    }
    final fallback = _doubleData['louvaio_vocal_player_volume_default'];
    if (fallback != null && fallback.isFinite) {
      return fallback.clamp(0.0, 1.0);
    }
    return null;
  }

  @override
  Future<void> clear() async {
    _data.clear();
    _intData.clear();
    _boolData.clear();
    _doubleData.clear();
  }
}

/// Provider for the FirebaseAuth instance.
final firebaseAuthProvider = Provider<FirebaseAuth?>((ref) {
  try {
    return FirebaseAuth.instance;
  } catch (_) {
    return null;
  }
});

/// Provider for the central HTTP API client.
final Provider<ApiClient> apiClientProvider = Provider<ApiClient>((ref) {
  final environment = ref.watch(appEnvironmentProvider);
  final logger = ref.watch(appLoggerProvider);
  return ApiClient(
    environment: environment,
    logger: logger,
  );
});

/// Provider for the authentication repository.
final authRepositoryProvider = Provider<AuthRepository>((ref) {
  final auth = ref.watch(firebaseAuthProvider);
  if (auth == null) {
    return const _NoopAuthRepository();
  }
  final apiClient = ref.watch(apiClientProvider);
  final repository = FirebaseAuthRepository(
    firebaseAuth: auth,
    apiClient: apiClient,
    preferencesStorage: ref.watch(preferencesStorageProvider),
  );
  Future<String?> tokenProvider({bool forceRefresh = false}) =>
      repository.getIdToken(forceRefresh: forceRefresh);
  var cancellingPushToken = false;
  Future<void> onAuthenticationFailed() async {
    // Forced exit: cancel the push token too (server best effort, local always),
    // so a rejected session stops receiving notifications. Not re-entrant: the
    // cancel request can itself come back 401.
    Future<void>? cancelPush;
    if (!cancellingPushToken) {
      cancellingPushToken = true;
      try {
        cancelPush = ref
            .read(pushNotificationNotifierProvider.notifier)
            .unregisterOnLogout()
            .timeout(const Duration(seconds: 8))
            .catchError((_) {});
      } catch (_) {
        cancellingPushToken = false;
      }
    }
    // The interceptor checks the initiating session immediately before this
    // callback. Fence native mutations and clear features before yielding,
    // so a newer login cannot be cleared by an old 401 callback.
    try {
      final signOut = repository.signOut();
      resetAuthenticatedFeatures(ref.container);
      await signOut;
    } finally {
      if (cancelPush != null) {
        try {
          await cancelPush;
        } finally {
          cancellingPushToken = false;
        }
      }
    }
  }

  apiClient.tokenProvider = tokenProvider;
  apiClient.onAuthenticationFailed = onAuthenticationFailed;
  ref.onDispose(() {
    if (identical(apiClient.tokenProvider, tokenProvider)) {
      apiClient.tokenProvider = null;
    }
    if (identical(apiClient.onAuthenticationFailed, onAuthenticationFailed)) {
      apiClient.onAuthenticationFailed = null;
    }
    repository.dispose();
  });
  return repository;
});

class _NoopAuthRepository
    implements AuthRepository, ChordFontPreferenceUpdater {
  const _NoopAuthRepository();

  @override
  Stream<User?> authStateChanges() => const Stream.empty();

  @override
  User? get currentFirebaseUser => null;

  @override
  Future<String?> getIdToken({bool forceRefresh = false}) async => null;

  @override
  Future<UserCredential> signInWithEmailAndPassword({
    required String email,
    required String password,
  }) =>
      throw UnimplementedError();

  @override
  Future<AuthUser> signUp({
    required String name,
    required String email,
    required String password,
  }) =>
      throw UnimplementedError();

  @override
  Future<AuthUser> getMe() => throw UnimplementedError();

  @override
  Future<String> updateChordFontPreference({
    required String chordFontFamily,
  }) =>
      throw UnimplementedError();

  @override
  Future<void> signOut() async {}
}

/// Provider for the authentication state notifier.
final authNotifierProvider =
    StateNotifierProvider<AuthNotifier, AuthState>((ref) {
  return AuthNotifier(
    ref.watch(authRepositoryProvider),
    onBeforeSignOut: () async {
      try {
        await ref
            .read(pushNotificationNotifierProvider.notifier)
            .unregisterOnLogout();
      } catch (_) {}
    },
  );
});

/// Reactive provider for the active user's effective chord font preference.
final chordFontPreferenceProvider = Provider<String>((ref) {
  final authState = ref.watch(authNotifierProvider);
  return authState.chordFontFamily;
});

final chordLineSpacingPreferenceProvider = Provider<int>((ref) {
  final authState = ref.watch(authNotifierProvider);
  return authState.chordLineSpacingPx;
});

/// Provider for the ministry repository.
final ministryRepositoryProvider = Provider<MinistryRepository>((ref) {
  return HttpMinistryRepository(
    apiClient: ref.watch(apiClientProvider),
  );
});

/// Provider for the ministry context state notifier.
final ministryContextNotifierProvider =
    StateNotifierProvider<MinistryContextNotifier, MinistryContextState>((ref) {
  return MinistryContextNotifier(
    repository: ref.watch(ministryRepositoryProvider),
    preferencesStorage: ref.watch(preferencesStorageProvider),
  );
});

/// Read-only ministry audio library repository bound to the authenticated
/// [ApiClient] session and to the active ministry context (id + generation
/// stamp, so A -> B -> A and notifier rebuilds are detected).
final ministryAudioRepositoryProvider = Provider<MinistryAudioRepository>(
  _ministryAudioRepository,
);

/// The same repository, seen as the source of a song's multitracks.
final songMultitrackSourceProvider = Provider<SongMultitrackSource>(
  _ministryAudioRepository,
);

final multitrackSongsSourceProvider = Provider<MultitrackSongsSource>(
  _ministryAudioRepository,
);

final ministryMultitrackSongsProvider = FutureProvider.autoDispose
    .family<MultitrackSongList, String>((ref, ministryId) => ref
        .watch(multitrackSongsSourceProvider)
        .listMultitrackSongs(ministryId: ministryId));

/// Local `.louvaio-rehearsal.zip` packages are discontinued: members rehearse
/// with the multitracks the admin imports. The code stays behind this flag
/// (`--dart-define=LOCAL_REHEARSAL_PACKAGES=true`); imported files are kept.
final localRehearsalPackagesEnabledProvider = Provider<bool>(
  (ref) => const bool.fromEnvironment('LOCAL_REHEARSAL_PACKAGES'),
);

HttpMinistryAudioRepository _ministryAudioRepository(Ref ref) {
  final notifier = ref.watch(ministryContextNotifierProvider.notifier);
  return HttpMinistryAudioRepository(
    apiClient: ref.watch(apiClientProvider),
    activeMinistryId: () => notifier.contextStamp?.ministryId,
    contextEpoch: () => notifier.contextStamp,
  );
}

/// Storage query for the future ministry audio library (reuses the single
/// rehearsal SAF adapter; performs no writes).
final ministryAudioStorageInfoSourceProvider =
    Provider<MinistryAudioStorageInfoSource>((ref) {
  return SafMinistryAudioStorageInfoSource(
    port: ref.watch(rehearsalPackageSafPortProvider),
  );
});

/// Secure six-stem WAV download/storage (no UI, no playback). Bound to the
/// authenticated session and the ministry context stamp; disposed (cancelling
/// any running transfer) on logout/account switch.
final ministryAudioDownloadManagerProvider =
    Provider<MinistryAudioDownloadManager>((ref) {
  final notifier = ref.watch(ministryContextNotifierProvider.notifier);
  final apiClient = ref.watch(apiClientProvider);
  final transport = DioMinistryAudioTransport(
    apiClient: apiClient,
    policy: MinistryAudioTransferPolicy.forEnvironment(
      ref.watch(appEnvironmentProvider),
    ),
  );
  final manager = MinistryAudioDownloadManager(
    repository: ref.watch(ministryAudioRepositoryProvider),
    transport: transport,
    storage: ref.watch(ministryAudioStorageInfoSourceProvider),
    context: () {
      final session = apiClient.sessionContextProvider?.call();
      final stamp = notifier.contextStamp;
      final ministryId = stamp?.ministryId;
      if (session == null || stamp == null || ministryId == null) return null;
      return MinistryAudioDownloadContext(
        userId: session.userId,
        sessionGeneration: session.sessionGeneration,
        ministryId: ministryId,
        epoch: stamp,
      );
    },
  );
  ref.onDispose(() {
    manager.dispose();
    transport.close();
  });
  return manager;
});

/// Quota + LRU + online revalidation over the download manager (no UI, no
/// playback). Disposed on logout/account switch with the manager.
final ministryAudioCacheProvider = Provider<MinistryAudioCache>((ref) {
  final cache = MinistryAudioCache(
    manager: ref.watch(ministryAudioDownloadManagerProvider),
  );
  ref.onDispose(cache.dispose);
  return cache;
});

/// Compile-time opt-in (`--dart-define=MINISTRY_AUDIO_LIBRARY=true`). Off by
/// default; the library backend is restricted to test environments.
const bool _ministryAudioLibraryDefine =
    bool.fromEnvironment('MINISTRY_AUDIO_LIBRARY', defaultValue: false);

/// The audio library UI exists only for development/staging builds that opt
/// in explicitly. Production is ALWAYS off, whatever the define says.
bool isMinistryAudioLibraryEnabled(
  AppEnvironment environment, {
  bool define = _ministryAudioLibraryDefine,
}) =>
    !environment.isProduction && define;

/// Build capability AND the backend's per-ministry answer for the active
/// ministry (`Ministry.audioLibraryEnabled`); closed until it is known.
final ministryAudioLibraryEnabledProvider = Provider<bool>((ref) {
  if (!isMinistryAudioLibraryEnabled(ref.watch(appEnvironmentProvider))) {
    return false;
  }
  return ref.watch(ministryContextNotifierProvider.select(
    (state) => state.selectedMinistry?.audioLibraryEnabled ?? false,
  ));
});

/// Library listing (published recordings of the active ministry). No UI state
/// survives a logout/ministry change: it is invalidated with the repository.
final ministryAudioLibraryControllerProvider = StateNotifierProvider<
    MinistryAudioLibraryController, MinistryAudioLibraryState>((ref) {
  final notifier = ref.watch(ministryContextNotifierProvider.notifier);
  final apiClient = ref.watch(apiClientProvider);
  final controller = MinistryAudioLibraryController(
    repository: ref.watch(ministryAudioRepositoryProvider),
    context: () {
      final session = apiClient.sessionContextProvider?.call();
      final stamp = notifier.contextStamp;
      final ministryId = stamp?.ministryId;
      if (session == null || stamp == null || ministryId == null) return null;
      return MinistryAudioDownloadContext(
        userId: session.userId,
        sessionGeneration: session.sessionGeneration,
        ministryId: ministryId,
        epoch: stamp,
      );
    },
  );
  ref.listen(ministryContextNotifierProvider, (_, __) => controller.checkContext());
  ref.listen(authNotifierProvider, (_, __) => controller.checkContext());
  ref.onDispose(notifier.addContextInvalidationListener(controller.checkContext));
  return controller;
});

/// The single native channel of the ministry audio player (typed commands,
/// never paths or URLs).
final ministryAudioPlayerPortProvider = Provider<MinistryAudioPlayerPort>((ref) {
  final port = MethodChannelMinistryAudioPlayerPort();
  ref.onDispose(port.dispose);
  return port;
});

/// Playback orchestration (ensureCached -> native engine -> lease). Rebuilt
/// (hence closed) whenever the cache is invalidated by logout/account switch,
/// and told about every auth/ministry change. No UI is attached yet.
final ministryAudioPlaybackControllerProvider = StateNotifierProvider<
    MinistryAudioPlaybackController, MinistryAudioPlaybackState>((ref) {
  final notifier = ref.watch(ministryContextNotifierProvider.notifier);
  final apiClient = ref.watch(apiClientProvider);
  final controller = MinistryAudioPlaybackController(
    cache: ref.watch(ministryAudioCacheProvider),
    port: ref.watch(ministryAudioPlayerPortProvider),
    context: () {
      final session = apiClient.sessionContextProvider?.call();
      final stamp = notifier.contextStamp;
      final ministryId = stamp?.ministryId;
      if (session == null || stamp == null || ministryId == null) return null;
      return MinistryAudioDownloadContext(
        userId: session.userId,
        sessionGeneration: session.sessionGeneration,
        ministryId: ministryId,
        epoch: stamp,
      );
    },
  );
  ref.listen(ministryContextNotifierProvider, (_, __) => controller.checkContext());
  // The generation advances at the START of select/refresh/reset, before any
  // state change: stop serving the old ministry right then, not after the
  // async work (and not by polling).
  ref.onDispose(notifier.addContextInvalidationListener(controller.checkContext));
  ref.listen(authNotifierProvider, (_, __) => controller.checkContext());
  final lifecycle = MinistryAudioLifecycleBinding(controller.handleAppLifecycle);
  ref.onDispose(lifecycle.dispose);
  return controller;
});

/// Provider for the create ministry state notifier.
final createMinistryNotifierProvider =
    StateNotifierProvider<CreateMinistryNotifier, CreateMinistryState>((ref) {
  final auth = ref.watch(authNotifierProvider);
  return CreateMinistryNotifier(
    repository: ref.watch(ministryRepositoryProvider),
    contextNotifier: ref.watch(ministryContextNotifierProvider.notifier),
    boundUserId: auth.user?.id,
  );
});

/// Provider for the join ministry state notifier.
final joinMinistryNotifierProvider =
    StateNotifierProvider<JoinMinistryNotifier, JoinMinistryState>((ref) {
  final auth = ref.watch(authNotifierProvider);
  return JoinMinistryNotifier(
    repository: ref.watch(ministryRepositoryProvider),
    contextNotifier: ref.watch(ministryContextNotifierProvider.notifier),
    boundUserId: auth.user?.id,
  );
});

/// Provider for the invite code state notifier.
final inviteCodeNotifierProvider =
    StateNotifierProvider<InviteCodeNotifier, InviteCodeState>((ref) {
  final auth = ref.watch(authNotifierProvider);
  final ministry = ref.watch(ministryContextNotifierProvider);
  return InviteCodeNotifier(
    repository: ref.watch(ministryRepositoryProvider),
    boundMinistryId: ministry.selectedMinistry?.id,
    boundUserId: auth.user?.id,
  );
});

/// Provider for the dashboard repository.
final dashboardRepositoryProvider = Provider<DashboardRepository>((ref) {
  return HttpDashboardRepository(
    apiClient: ref.watch(apiClientProvider),
  );
});

/// Provider for the dashboard state notifier.
final dashboardNotifierProvider =
    StateNotifierProvider<DashboardNotifier, DashboardState>((ref) {
  return DashboardNotifier(
    repository: ref.watch(dashboardRepositoryProvider),
  );
});

/// Provider for application routing.
final routerProvider = Provider<GoRouter>((ref) {
  return createRouter(ref);
});
