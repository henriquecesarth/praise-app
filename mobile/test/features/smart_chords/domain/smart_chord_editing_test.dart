import 'package:flutter_test/flutter_test.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/portuguese_syllabifier.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_editing.dart';
import 'package:louvaio_mobile/features/smart_chords/domain/smart_chord_parser.dart';

import '../../../support/chord_editing_corpus.dart';

String? _out(EditableLine? line) => line == null ? null : lineToRaw(line);

EditableLine? _runOp(String raw, String op, Map<String, dynamic> a) {
  final line = parseLine(raw);
  switch (op) {
    case 'addChord':
      return addChord(line, a['offset'] as int, a['chord'] as String);
    case 'replaceMark':
      return replaceMark(line, a['index'] as int, a['value'] as String);
    case 'addAnnotation':
      return addAnnotation(line, a['offset'] as int, a['text'] as String);
    case 'removeMark':
      return removeMark(line, a['index'] as int);
    case 'moveMark':
      return moveMark(line, a['index'] as int, a['offset'] as int);
    case 'shiftMarkBySyllable':
      return shiftMarkBySyllable(line, a['index'] as int, a['direction'] as int);
    case 'setLineAnnotation':
      return setLineAnnotation(line, a['text'] as String);
  }
  throw StateError('unknown op $op');
}

List<Map<String, dynamic>> _cases(Map<String, dynamic> corpus, String key) =>
    (corpus[key] as List).cast<Map<String, dynamic>>();

void main() {
  final corpus = loadChordEditingCorpus();

  group('chord editing contract (shared fixture)', () {
    test('round-trips every raw line byte for byte', () {
      for (final raw in (corpus['roundTrip'] as List).cast<String>()) {
        expect(lineToRaw(parseLine(raw)), raw, reason: raw);
      }
    });

    for (final c in _cases(corpus, 'parse')) {
      test('parse: ${c['id']}', () {
        final line = parseLine(c['raw'] as String);
        expect(line.text, c['text']);
        expect(
          [
            for (final m in line.marks) [m.offset, m.kind.name, m.value],
          ],
          c['marks'],
        );
      });
    }

    for (final c in _cases(corpus, 'ops')) {
      test('op: ${c['id']}', () {
        expect(
          _out(_runOp(
            c['raw'] as String,
            c['op'] as String,
            (c['args'] as Map).cast<String, dynamic>(),
          )),
          c['expected'],
        );
      });
    }

    for (final c in _cases(corpus, 'partAnnotation')) {
      test('part annotation: ${c['id']}', () {
        expect(
          setPartAnnotation(
            (c['lines'] as List).cast<String>(),
            c['header'] as int,
            c['text'] as String,
          ),
          c['expected'] == null ? isNull : (c['expected'] as List).cast<String>(),
        );
      });
    }
    for (final c in _cases(corpus, 'partAnnotationRead')) {
      test('part annotation read: ${c['id']}', () {
        expect(
          getPartAnnotation(
            (c['lines'] as List).cast<String>(),
            c['header'] as int,
          ),
          c['expected'],
        );
      });
    }

    for (final c in _cases(corpus, 'snap')) {
      test('snap: ${c['id']}', () {
        expect(snapToSyllable(c['text'] as String, c['offset'] as int), c['expected']);
      });
    }
    for (final c in _cases(corpus, 'syllableStarts')) {
      test('syllable starts: ${c['id']}', () {
        expect(syllableStarts(c['text'] as String), (c['starts'] as List).cast<int>());
      });
    }
    for (final c in _cases(corpus, 'labelLine')) {
      test('label line: ${c['id']}', () {
        expect(isLabelLine(c['text'] as String), c['expected'] as bool);
      });
    }
    for (final c in _cases(corpus, 'chordSpacing')) {
      test('chord spacing: ${c['id']}', () {
        final cells = [
          for (final cell in c['cells'] as List)
            (
              width: ((cell as List)[0] as num).toDouble(),
              tier: cell[1] == null ? null : (cell[1] as num).toDouble(),
            ),
        ];
        final expected = [
          for (final value in c['expected'] as List) (value as num).toDouble(),
        ];
        expect(chordLeadPads(cells, (c['gap'] as num).toDouble()), expected);
      });
    }

    for (final c in _cases(corpus, 'chordPlacement')) {
      test('chord placement: ${c['id']}', () {
        final cells = <ChordPlacementSlot>[
          for (final cell in c['cells'] as List)
            (
              width: ((cell as List)[0] as num).toDouble(),
              tier: cell[1] == null ? null : (cell[1] as num).toDouble(),
              inWord: cell[2] as bool,
            ),
        ];
        final expected = c['expected'] as Map<String, dynamic>;
        List<double> doubles(String key) => [
              for (final value in expected[key] as List) (value as num).toDouble(),
            ];
        final placed = chordPlacement(cells, (c['gap'] as num).toDouble());
        expect(placed.pads, doubles('pads'));
        expect(placed.shifts, doubles('shifts'));
      });
    }

    final degrees = corpus['harmonicFieldDegrees'] as Map<String, dynamic>;
    for (final c in _cases(corpus, 'harmonicField')) {
      test('harmonic field: ${c['id']}', () {
        final key = c['key'] as String;
        final field = harmonicField(key);
        expect(field.map((d) => d.triad).toList(), (c['triads'] as List).cast<String>());
        expect(field.map((d) => d.seventh).toList(), (c['sevenths'] as List).cast<String>());
        for (final d in field) {
          expect(SmartChordParser.isMusicalChord(d.triad), isTrue, reason: d.triad);
          expect(SmartChordParser.isMusicalChord(d.seventh), isTrue, reason: d.seventh);
        }
        if (field.isNotEmpty) {
          expect(
            field.map((d) => d.degree).toList(),
            (degrees[key.endsWith('m') ? 'minor' : 'major'] as List).cast<String>(),
          );
        }
      });
    }
  });

  group('chord editing (Dart specifics)', () {
    test('never mutates the line it receives', () {
      final line = parseLine('San[C]to');
      final before = lineToRaw(line);
      moveMark(line, 0, 5);
      removeMark(line, 0);
      replaceMark(line, 0, 'G');
      expect(lineToRaw(line), before);
    });

    test('exposes the line annotation', () {
      expect(getLineAnnotation(parseLine('{{2x}}[C]a')), '2x');
      expect(getLineAnnotation(parseLine('[C]a')), isNull);
    });

    test('syllabifier splits like the backend', () {
      expect(
        syllabifyPortugueseWord('certeza').map((s) => s.text).toList(),
        ['cer', 'te', 'za'],
      );
      expect(
        syllabifyPortugueseWord('(Aleluia').first.startIdx,
        0,
      );
    });

    test('undoes and redoes, clears redo on a new edit, ignores unchanged values', () {
      var h = EditHistory<String>.initial('a');
      h = h.commit('b').commit('b').commit('c');
      expect(h.past, ['a', 'b']);
      h = h.undo();
      expect(h.present, 'b');
      h = h.redo();
      expect(h.present, 'c');
      h = h.undo().undo().commit('x');
      expect(h.future, isEmpty);
      expect(h.redo(), same(h));
      expect(EditHistory<String>.initial('z').undo().present, 'z');
    });

    test('keeps at most the history limit', () {
      var h = EditHistory<int>.initial(0);
      for (var i = 1; i <= 10; i++) {
        h = h.commit(i, limit: 3);
      }
      expect(h.past, [7, 8, 9]);
      expect(h.present, 10);
    });
  });
}
