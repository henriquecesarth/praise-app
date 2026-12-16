/// How transposed chords are spelled: with sharps (A#) or flats (Bb).
///
/// Mirrors web/src/utils/chord_spelling.ts. The default (auto) follows the key
/// of the song: flat keys (F, Bb, Eb, Ab, Db and the minors Cm, Dm, Ebm, Fm,
/// Gm, Bbm) are spelled with flats and every other key with sharps.
enum ChordSpelling {
  auto,
  sharps,
  flats;

  /// Storage value; [auto] is stored as the absence of a value.
  String? get storageValue => this == auto ? null : name;

  static ChordSpelling fromStorage(String? value) => switch (value) {
        'sharps' => ChordSpelling.sharps,
        'flats' => ChordSpelling.flats,
        _ => ChordSpelling.auto,
      };

  String get label => switch (this) {
        ChordSpelling.auto => 'Pelo tom',
        ChordSpelling.sharps => 'Sustenidos (♯)',
        ChordSpelling.flats => 'Bemóis (♭)',
      };
}

const Map<String, int> _natural = {
  'C': 0,
  'D': 2,
  'E': 4,
  'F': 5,
  'G': 7,
  'A': 9,
  'B': 11,
};
const Set<int> _flatMajorTonics = {1, 3, 5, 8, 10}; // Db Eb F Ab Bb
const Set<int> _flatMinorTonics = {0, 2, 3, 5, 7, 10}; // Cm Dm Ebm Fm Gm Bbm

final RegExp _keyRegex = RegExp(r'^\s*([A-Ga-g])([#b♯♭]?)\s*(m(?!aj)|min|-)?');

/// True when the key, moved by [semitones], is conventionally written with
/// flats. An empty or unknown key is spelled with sharps.
bool keyPrefersFlats(String? key, [int semitones = 0]) {
  final match = _keyRegex.firstMatch(key ?? '');
  if (match == null) return false;
  final accidental = switch (match.group(2)) {
    '#' || '♯' => 1,
    'b' || '♭' => -1,
    _ => 0,
  };
  final tonic =
      ((_natural[match.group(1)!.toUpperCase()]! + accidental + semitones) % 12 + 12) % 12;
  return (match.group(3) != null ? _flatMinorTonics : _flatMajorTonics)
      .contains(tonic);
}

/// Whether chords of a song in [originalKey], moved by [semitones], should be
/// spelled with flats.
bool resolvePreferFlats(
  String? originalKey,
  int semitones,
  ChordSpelling preference,
) =>
    switch (preference) {
      ChordSpelling.flats => true,
      ChordSpelling.sharps => false,
      ChordSpelling.auto => keyPrefersFlats(originalKey, semitones),
    };
