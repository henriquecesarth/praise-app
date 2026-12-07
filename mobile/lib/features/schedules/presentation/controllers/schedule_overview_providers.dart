import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../app/providers.dart';
import '../../domain/schedule.dart';

/// Musical functions of a ministry's members, keyed by member id, user id and
/// lower-case name. Another ministry is another provider, so answers never mix.
final memberFunctionsProvider = FutureProvider.autoDispose
    .family<Map<String, String>, String>((ref, ministryId) async {
  final repository = ref.watch(membersRepositoryProvider);
  final members = await repository.getMembers(ministryId);
  final roles = await repository.getRoles(ministryId);
  final names = {for (final role in roles) role.id: role.name};

  final functions = <String, String>{};
  for (final member in members) {
    final display = member.roleIds
        .map((id) => names[id])
        .whereType<String>()
        .join(' • ');
    functions[member.id] = display;
    if (member.userId != null) functions[member.userId!] = display;
    functions[member.name.trim().toLowerCase()] = display;
  }
  return functions;
});

typedef ScheduleKey = ({String ministryId, String scheduleId});

/// Full schedule behind the "next schedule" card on the home screen. It has its
/// own state so it never disturbs the detail screen.
final scheduleOverviewProvider = FutureProvider.autoDispose
    .family<ScheduleDetail, ScheduleKey>((ref, key) {
  return ref
      .watch(scheduleRepositoryProvider)
      .getScheduleDetail(key.ministryId, key.scheduleId);
});

/// Key of one schedule song in [multitrackSongsProvider].
String scheduleSongAudioKey(ScheduleSong song) =>
    '${song.id}::${song.versionId ?? ''}';

/// Argument of [multitrackSongsProvider]: ministry and songs, comparable by
/// value.
String multitrackQuery(String ministryId, List<ScheduleSong> songs) => [
      ministryId,
      for (final song in songs)
        if (song.id.isNotEmpty) scheduleSongAudioKey(song),
    ].join('\n');

/// Schedule songs that have a multitrack. Watch it only while the audio library
/// is enabled.
final multitrackSongsProvider = FutureProvider.autoDispose
    .family<Set<String>, String>((ref, query) async {
  final source = ref.watch(songMultitrackSourceProvider);
  final cancel = CancelToken();
  ref.onDispose(cancel.cancel);

  final [ministryId, ...keys] = query.split('\n');
  Future<bool> has(String songId, String? versionId) async {
    final page = await source.listSongRecordings(
      ministryId: ministryId,
      songId: songId,
      versionId: versionId,
      cancelToken: cancel,
    );
    return page.items.isNotEmpty;
  }

  final found = <String>{};
  for (final key in keys) {
    final [songId, versionId] = key.split('::');
    try {
      // The version's own recording, then the one covering the whole song.
      if ((versionId.isNotEmpty && await has(songId, versionId)) ||
          await has(songId, null)) {
        found.add(key);
      }
    } catch (_) {
      if (cancel.isCancelled) rethrow;
    }
  }
  return found;
});
