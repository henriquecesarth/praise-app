/// Portuguese syllable splitter. Port of backend `portuguese_syllabifier.ts` and
/// web `portuguese_syllabifier.ts`; the three share their expectations through
/// `shared/fixtures/chord-editing-v1.json`.
class SyllableToken {
  final String text;
  final int startIdx;
  final int endIdx;

  const SyllableToken(this.text, this.startIdx, this.endIdx);

  @override
  bool operator ==(Object other) =>
      other is SyllableToken &&
      other.text == text &&
      other.startIdx == startIdx &&
      other.endIdx == endIdx;

  @override
  int get hashCode => Object.hash(text, startIdx, endIdx);

  @override
  String toString() => 'SyllableToken("$text", $startIdx, $endIdx)';
}

const Set<String> _vowels = {
  'a', 'e', 'i', 'o', 'u', 'á', 'é', 'í', 'ó', 'ú', 'â', 'ê', 'ô', 'ã', 'õ', //
  'à', 'ü',
};
const Set<String> _accentedHiatus = {'í', 'ú'};
const Set<String> _inseparable = {
  'ch', 'lh', 'nh', 'qu', 'gu', //
  'bl', 'cl', 'fl', 'gl', 'pl', 'tl', //
  'br', 'cr', 'dr', 'fr', 'gr', 'pr', 'tr', 'vr',
};
const Set<String> _diphthongs = {
  'ai', 'ei', 'oi', 'ui', 'au', 'eu', 'iu', 'ou', //
  'ão', 'ãe', 'õe', 'ia', 'ie', 'io', 'ua', 'ue', 'uo', //
  'éu', 'éi', 'ói', 'ái',
};
const Set<String> _risingBeforeU = {'ia', 'ie', 'io'};
const Set<String> _triphthongs = {'uai', 'uei', 'uiu', 'uou', 'uão'};
final RegExp _letter = RegExp(r'[a-zA-ZáéíóúâêôãõàüÁÉÍÓÚÂÊÔÃÕÀÜ]');

bool _isVowel(String c) => _vowels.contains(c.toLowerCase());

final RegExp _vowelStart = RegExp(r'^[mzaeiouáéíóúâêôãõàü]');

/// The u of que, qui, gue and gui is silent: it belongs to the consonant
/// cluster, not to a vowel nucleus.
bool _isSilentU(String core, int i) {
  if (core[i].toLowerCase() != 'u' || i == 0) return false;
  final prev = core[i - 1].toLowerCase();
  final next = i + 1 < core.length ? core[i + 1].toLowerCase() : '';
  if (prev == 'q') return next.isNotEmpty && _isVowel(next);
  return prev == 'g' && const ['e', 'i', 'é', 'ê', 'í'].contains(next);
}

List<SyllableToken> syllabifyPortugueseWord(String word) {
  List<SyllableToken> whole() => [SyllableToken(word, 0, word.length)];
  if (word.length <= 1) return whole();

  var coreStart = 0;
  while (coreStart < word.length && !_letter.hasMatch(word[coreStart])) {
    coreStart++;
  }
  var coreEnd = word.length;
  while (coreEnd > coreStart && !_letter.hasMatch(word[coreEnd - 1])) {
    coreEnd--;
  }

  final core = word.substring(coreStart, coreEnd);
  if (core.length <= 1) return whole();

  final nuclei = <(int, int)>[];
  var i = 0;
  while (i < core.length) {
    if (_isSilentU(core, i)) {
      i++;
    } else if (_isVowel(core[i])) {
      final start = i;
      var end = i + 1;

      if (end < core.length && _isVowel(core[end])) {
        final c1 = core[start].toLowerCase();
        final c2 = core[end].toLowerCase();
        final pair = c1 + c2;
        final after = core.substring(end + 1).toLowerCase();

        final isHiatus = _accentedHiatus.contains(c1) ||
            _accentedHiatus.contains(c2) ||
            c1 == c2 ||
            (pair == 'ui' && _vowelStart.hasMatch(after)) ||
            (_risingBeforeU.contains(pair) && after.startsWith('u'));
        final isDiphthong = !isHiatus && _diphthongs.contains(pair);

        if (isDiphthong) {
          end++;
          if (end < core.length && _isVowel(core[end])) {
            final triplet = pair + core[end].toLowerCase();
            if (_triphthongs.contains(triplet)) end++;
          }
        }
      }

      nuclei.add((start, end));
      i = end;
    } else {
      i++;
    }
  }

  if (nuclei.length <= 1) return whole();

  final splitPoints = <int>[];
  for (var k = 0; k < nuclei.length - 1; k++) {
    final consStart = nuclei[k].$2;
    final consEnd = nuclei[k + 1].$1;
    final consLen = consEnd - consStart;
    final cons = core.substring(consStart, consEnd).toLowerCase();

    if (consLen == 0) {
      splitPoints.add(nuclei[k + 1].$1);
    } else if (consLen == 1) {
      splitPoints.add(consStart);
    } else if (consLen == 2) {
      splitPoints.add(_inseparable.contains(cons) ? consStart : consStart + 1);
    } else if (consLen == 3) {
      splitPoints.add(
        _inseparable.contains(cons.substring(1)) ? consStart + 1 : consStart + 2,
      );
    } else {
      splitPoints.add(consStart + 2);
    }
  }

  final syllables = <SyllableToken>[];
  var prevCoreIdx = 0;
  for (var s = 0; s < splitPoints.length; s++) {
    final pt = splitPoints[s];
    final sStart = s == 0 ? 0 : coreStart + prevCoreIdx;
    final sEnd = coreStart + pt;
    syllables.add(SyllableToken(word.substring(sStart, sEnd), sStart, sEnd));
    prevCoreIdx = pt;
  }
  syllables.add(SyllableToken(
    word.substring(coreStart + prevCoreIdx),
    coreStart + prevCoreIdx,
    word.length,
  ));
  return syllables;
}
