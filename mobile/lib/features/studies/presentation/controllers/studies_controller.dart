import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/errors/app_failure.dart';
import '../../data/study_repository.dart';
import '../../domain/study.dart';

@immutable
class StudiesState {
  /// Ministry the items belong to; anything else is stale.
  final String? ministryId;
  final List<Study> items;
  final String? nextCursor;
  final bool isLoading;
  final bool isLoadingMore;
  final String? error;
  final String? loadMoreError;

  /// True once the first page of [ministryId] arrived.
  final bool loaded;

  const StudiesState({
    this.ministryId,
    this.items = const [],
    this.nextCursor,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.error,
    this.loadMoreError,
    this.loaded = false,
  });

  bool get hasMore => nextCursor != null;

  /// Featured study (see [studyOfTheWeek]).
  Study? get ofTheWeek => studyOfTheWeek(items);

  StudiesState copyWith({
    String? ministryId,
    List<Study>? items,
    String? nextCursor,
    bool clearCursor = false,
    bool? isLoading,
    bool? isLoadingMore,
    String? error,
    bool clearError = false,
    String? loadMoreError,
    bool clearLoadMoreError = false,
    bool? loaded,
  }) {
    return StudiesState(
      ministryId: ministryId ?? this.ministryId,
      items: items ?? this.items,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      error: clearError ? null : (error ?? this.error),
      loadMoreError:
          clearLoadMoreError ? null : (loadMoreError ?? this.loadMoreError),
      loaded: loaded ?? this.loaded,
    );
  }
}

class StudiesNotifier extends StateNotifier<StudiesState> {
  final StudyRepository _repository;
  int _sequence = 0;

  StudiesNotifier({required StudyRepository repository})
      : _repository = repository,
        super(const StudiesState());

  /// Loads the first page for [ministryId]. A ministry switch drops the old
  /// list at once; a late answer for another ministry is discarded.
  Future<void> load(String ministryId, {bool force = false}) async {
    final sameMinistry = state.ministryId == ministryId;
    if (!force && sameMinistry && (state.isLoading || state.loaded)) return;
    final seq = ++_sequence;
    state = sameMinistry
        ? state.copyWith(
            isLoading: true,
            isLoadingMore: false,
            clearError: true,
            clearLoadMoreError: true,
          )
        : StudiesState(ministryId: ministryId, isLoading: true);

    try {
      final page = await _repository.getStudies(ministryId);
      if (seq != _sequence) return;
      state = StudiesState(
        ministryId: ministryId,
        items: page.items,
        nextCursor: page.nextCursor,
        loaded: true,
      );
    } on AppFailure catch (e) {
      if (seq != _sequence) return;
      state = state.copyWith(isLoading: false, error: e.message);
    } catch (_) {
      if (seq != _sequence) return;
      state = state.copyWith(
        isLoading: false,
        error: 'Não foi possível carregar os estudos.',
      );
    }
  }

  Future<void> refresh() {
    final ministryId = state.ministryId;
    if (ministryId == null) return Future.value();
    return load(ministryId, force: true);
  }

  /// Appends the next page; ignored while another request is running.
  Future<void> loadMore() async {
    final ministryId = state.ministryId;
    final cursor = state.nextCursor;
    if (ministryId == null ||
        cursor == null ||
        state.isLoading ||
        state.isLoadingMore) {
      return;
    }
    final seq = ++_sequence;
    state = state.copyWith(isLoadingMore: true, clearLoadMoreError: true);
    try {
      final page = await _repository.getStudies(ministryId, cursor: cursor);
      if (seq != _sequence || state.ministryId != ministryId) return;
      final known = state.items.map((s) => s.id).toSet();
      state = state.copyWith(
        items: [
          ...state.items,
          ...page.items.where((s) => !known.contains(s.id)),
        ],
        nextCursor: page.nextCursor,
        clearCursor: page.nextCursor == null,
        isLoadingMore: false,
      );
    } on AppFailure catch (e) {
      if (seq != _sequence) return;
      state = state.copyWith(isLoadingMore: false, loadMoreError: e.message);
    } catch (_) {
      if (seq != _sequence) return;
      state = state.copyWith(
        isLoadingMore: false,
        loadMoreError: 'Não foi possível carregar mais estudos.',
      );
    }
  }

  /// Shows a saved edit at once, before the reload answers.
  void replace(String ministryId, Study study) {
    if (state.ministryId != ministryId) return;
    state = state.copyWith(items: [
      for (final item in state.items) item.id == study.id ? study : item,
    ]);
  }

  /// Drops a deleted study at once, even if the reload fails.
  void remove(String ministryId, String id) {
    if (state.ministryId != ministryId) return;
    state = state.copyWith(
        items: state.items.where((s) => s.id != id).toList(growable: false));
  }

  void reset() {
    ++_sequence;
    state = const StudiesState();
  }
}
