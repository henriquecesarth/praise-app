import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../data/study_repository.dart';
import 'studies_controller.dart';

final studyRepositoryProvider = Provider<StudyRepository>((ref) {
  return HttpStudyRepository(apiClient: ref.watch(apiClientProvider));
});

/// Ministry-scoped list of weekly studies, shared by the Início card and the
/// Estudos screen. Reset on logout and ministry switch.
final studiesNotifierProvider =
    StateNotifierProvider<StudiesNotifier, StudiesState>((ref) {
  return StudiesNotifier(repository: ref.watch(studyRepositoryProvider));
});
