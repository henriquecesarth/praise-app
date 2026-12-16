import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../app/providers.dart';
import '../../../../core/storage/preferences_storage.dart';
import '../../domain/chord_spelling.dart';

/// Sharps-or-flats choice for transposed chords, kept on this device only.
class ChordSpellingNotifier extends StateNotifier<ChordSpelling> {
  ChordSpellingNotifier(this._storage)
      : super(ChordSpelling.fromStorage(_storage.getChordSpelling()));

  final PreferencesStorage _storage;

  Future<void> select(ChordSpelling value) async {
    state = value;
    await _storage.setChordSpelling(value.storageValue);
  }
}

final chordSpellingProvider =
    StateNotifierProvider<ChordSpellingNotifier, ChordSpelling>((ref) {
  return ChordSpellingNotifier(ref.watch(preferencesStorageProvider));
});
