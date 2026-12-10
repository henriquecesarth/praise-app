import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../data/study_repository.dart';
import 'studies_controller.dart';

final studyRepositoryProvider = Provider<StudyRepository>((ref) {
  return HttpStudyRepository(apiClient: ref.watch(apiClientProvider));
});

/// Whether to offer publishing, editing and deleting: admin of the selected
/// ministry only. Visual rule; the API enforces the role.
final canManageStudiesProvider =
    Provider.family<bool, String>((ref, ministryId) {
  final selected = ref.watch(ministryContextNotifierProvider
      .select((state) => state.selectedMinistry));
  return selected != null && selected.id == ministryId && selected.isAdmin;
});

/// Ministry-scoped list of weekly studies, shared by the Início card and the
/// Estudos screen. Reset on logout and ministry switch.
final studiesNotifierProvider =
    StateNotifierProvider<StudiesNotifier, StudiesState>((ref) {
  return StudiesNotifier(repository: ref.watch(studyRepositoryProvider));
});
