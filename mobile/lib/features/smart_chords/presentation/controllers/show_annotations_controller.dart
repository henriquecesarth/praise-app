import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../../../core/storage/preferences_storage.dart';

/// Whether the `{{...}}` annotations are shown while reading and in the PDF: shown by default,
/// kept on this device only.
class ShowAnnotationsNotifier extends StateNotifier<bool> {
  ShowAnnotationsNotifier(this._storage) : super(_storage.getShowAnnotations());

  final PreferencesStorage _storage;

  Future<void> set(bool show) async {
    state = show;
    await _storage.setShowAnnotations(show);
  }
}

final showAnnotationsProvider =
    StateNotifierProvider<ShowAnnotationsNotifier, bool>((ref) {
  return ShowAnnotationsNotifier(ref.watch(preferencesStorageProvider));
});
