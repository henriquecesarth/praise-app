import { describe, expect, it } from 'vitest';
import corpus from '../../../shared/fixtures/chord-editing-v1.json';
import { isMusicalChord } from './smart_chord';
import {
  addAnnotation,
  addChord, commitHistory, createHistory, chordLeadPads, chordPlacement, getLineAnnotation, getPartAnnotation, harmonicField, isLabelLine,
  lineToRaw, moveMark, normalizeChordInput, parseLine, redoHistory, removeMark, replaceMark,
  setLineAnnotation, setPartAnnotation, shiftMarkBySyllable, snapToSyllable, syllableStarts, undoHistory,
  type EditableLine,
} from './smart_chord_editing';

type Json = Record<string, any>;
const out = (line: EditableLine | null) => (line === null ? null : lineToRaw(line));

function runOp(raw: string, op: string, a: Json): EditableLine | null {
  const line = parseLine(raw);
  switch (op) {
    case 'addChord': return addChord(line, a.offset, a.chord);
    case 'replaceMark': return replaceMark(line, a.index, a.value);
    case 'addAnnotation': return addAnnotation(line, a.offset, a.text);
    case 'removeMark': return removeMark(line, a.index);
    case 'moveMark': return moveMark(line, a.index, a.offset);
    case 'shiftMarkBySyllable': return shiftMarkBySyllable(line, a.index, a.direction);
    case 'setLineAnnotation': return setLineAnnotation(line, a.text);
    default: throw new Error(`unknown op ${op}`);
  }
}

describe('chord editing contract (shared fixture)', () => {
  it('round-trips every raw line byte for byte', () => {
    for (const raw of corpus.roundTrip) expect(lineToRaw(parseLine(raw)), raw).toBe(raw);
  });

  for (const c of corpus.parse) {
    it(`parse: ${c.id}`, () => {
      const line = parseLine(c.raw);
      expect(line.text).toBe(c.text);
      expect(line.marks.map(m => [m.offset, m.kind, m.value])).toEqual(c.marks);
    });
  }

  for (const c of corpus.ops) {
    it(`op: ${c.id}`, () => {
      expect(out(runOp(c.raw, c.op, c.args))).toBe(c.expected);
    });
  }

  for (const c of corpus.partAnnotation) {
    it(`part annotation: ${c.id}`, () => {
      expect(setPartAnnotation(c.lines, c.header, c.text)).toEqual(c.expected);
    });
  }
  for (const c of corpus.partAnnotationRead) {
    it(`part annotation read: ${c.id}`, () => {
      expect(getPartAnnotation(c.lines, c.header)).toBe(c.expected);
    });
  }

  for (const c of corpus.snap) {
    it(`snap: ${c.id}`, () => expect(snapToSyllable(c.text, c.offset)).toBe(c.expected));
  }
  for (const c of corpus.syllableStarts) {
    it(`syllable starts: ${c.id}`, () => expect(syllableStarts(c.text)).toEqual(c.starts));
  }
  for (const c of corpus.labelLine) {
    it(`label line: ${c.id}`, () => expect(isLabelLine(c.text)).toBe(c.expected));
  }
  for (const c of corpus.chordSpacing) {
    it(`chord spacing: ${c.id}`, () => {
      const slots = (c.cells as Array<[number, number | null]>).map(([width, tier]) => ({ width, tier }));
      expect(chordLeadPads(slots, c.gap)).toEqual(c.expected);
    });
  }

  for (const c of corpus.harmonicField) {
    it(`harmonic field: ${c.id}`, () => {
      const field = harmonicField(c.key);
      expect(field.map(d => d.triad)).toEqual(c.triads);
      expect(field.map(d => d.seventh)).toEqual(c.sevenths);
      for (const degree of field) {
        expect(isMusicalChord(degree.triad), degree.triad).toBe(true);
        expect(isMusicalChord(degree.seventh), degree.seventh).toBe(true);
      }
      if (field.length) {
        const degrees = c.key.endsWith('m') ? corpus.harmonicFieldDegrees.minor : corpus.harmonicFieldDegrees.major;
        expect(field.map(d => d.degree)).toEqual(degrees);
      }
    });
  }
});

describe('chord editing (web specifics)', () => {
  it('never mutates the line it receives', () => {
    const line = parseLine('San[C]to');
    const snapshot = JSON.stringify(line);
    moveMark(line, 0, 5);
    removeMark(line, 0);
    replaceMark(line, 0, 'G');
    expect(JSON.stringify(line)).toBe(snapshot);
  });

  it('every edit reads back as the same marks', () => {
    for (const c of corpus.ops) {
      const result = runOp(c.raw, c.op, c.args);
      if (!result) continue;
      const again = parseLine(lineToRaw(result));
      expect(again.marks, c.id).toEqual(result.marks);
      expect(again.text, c.id).toBe(result.text);
    }
  });

  it('snap never returns NaN', () => {
    expect(snapToSyllable('123', NaN)).toBe(0);
    expect(snapToSyllable('Santo', NaN)).toBe(0);
  });

  it('exposes the line annotation', () => {
    expect(getLineAnnotation(parseLine('{{2x}}[C]a'))).toBe('2x');
    expect(getLineAnnotation(parseLine('[C]a'))).toBeNull();
  });

  it('normalizes chord input through the T2 grammar', () => {
    expect(normalizeChordInput(' C#m7/G# ')).toBe('C#m7/G#');
    expect(normalizeChordInput('Verso')).toBeNull();
    expect(normalizeChordInput('')).toBeNull();
  });

  it('undoes and redoes, clears redo on a new edit and ignores unchanged values', () => {
    let h = createHistory('a');
    h = commitHistory(h, 'b');
    h = commitHistory(h, 'b');
    h = commitHistory(h, 'c');
    expect(h.past).toEqual(['a', 'b']);
    h = undoHistory(h);
    expect(h.present).toBe('b');
    h = redoHistory(h);
    expect(h.present).toBe('c');
    h = undoHistory(undoHistory(h));
    h = commitHistory(h, 'x');
    expect(h.future).toEqual([]);
    expect(redoHistory(h)).toBe(h);
    expect(undoHistory(createHistory('z')).present).toBe('z');
  });

  it('keeps at most the history limit', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) h = commitHistory(h, i, 3);
    expect(h.past).toEqual([7, 8, 9]);
    expect(h.present).toBe(10);
  });
});


describe('chordPlacement (shared fixture)', () => {
  for (const c of corpus.chordPlacement) {
    it(c.id, () => {
      const slots = (c.cells as [number, number | null, boolean][]).map(([width, tier, inWord]) => ({ width, tier, inWord }));
      expect(chordPlacement(slots, c.gap)).toEqual(c.expected);
    });
  }
});

describe('chordPlacement', () => {
  const slots = (inWord: boolean) => [{ width: 20, tier: 30 }, { width: 20, tier: 30, inWord }];
  it('opens space before a cell between words, as chordLeadPads does', () => {
    expect(chordPlacement(slots(false), 8)).toEqual({ pads: [0, 18], shifts: [0, 0] });
    expect(chordPlacement(slots(false), 8).pads).toEqual(chordLeadPads(slots(false), 8));
  });
  it('never splits a word: inside it the chord alone moves right and the lyric stays', () => {
    expect(chordPlacement(slots(true), 8)).toEqual({ pads: [0, 0], shifts: [0, 18] });
  });
  it('counts the moved chord when placing the next one', () => {
    const three = [{ width: 20, tier: 30 }, { width: 20, tier: 30, inWord: true }, { width: 20, tier: 30 }];
    // second chord ends at 20+18+30=68; the third starts at 40, so it needs 68+8-40=36 before it.
    expect(chordPlacement(three, 8)).toEqual({ pads: [0, 0, 36], shifts: [0, 18, 0] });
  });
});
