/**
 * Editing model for the visual chord editor. Pure functions over one line; the saved format is
 * unchanged: `[Chord]` marks and `{{annotation}}` marks written into the lyric text.
 *
 * Contract shared with the Dart port (`smart_chord_editing.dart`) through
 * `shared/fixtures/chord-editing-v1.json`. Offsets are UTF-16 code unit indexes into `text`
 * (the lyric without marks), so both platforms agree on them.
 *
 * Invariant: `lineToRaw(parseLine(raw)) === raw` for every line, and every edit returns a line that
 * reads back as the same marks (otherwise null). Callers split the content on "\n" and keep a
 * trailing "\r" out of the line they edit.
 */
import { isBarProgression, isMusicalChord, isTablatureLine, getSectionLabel } from './smart_chord';
import { syllabifyPortugueseWord } from './portuguese_syllabifier';
import { keyPrefersFlats } from './chord_spelling';

export type MarkKind = 'chord' | 'annotation';

export interface LineMark {
  /** Position in `text` where the mark sits, 0..text.length. */
  readonly offset: number;
  readonly kind: MarkKind;
  /** Chord: the text inside the brackets. Annotation: the text inside the braces (may start with ^). */
  readonly value: string;
}

export interface EditableLine {
  readonly text: string;
  /** Sorted by offset; marks sharing an offset keep their source order. */
  readonly marks: readonly LineMark[];
}

const MARK_REGEX = /\{\{.*?\}\}|\[(.*?)\]/g;

function isChordValue(value: string): boolean {
  return isMusicalChord(value) || isBarProgression(value);
}

/** The trimmed chord when the T2 grammar accepts it, otherwise null. */
export function normalizeChordInput(input: string): string | null {
  const value = input.trim();
  if (!value || /[[\]{}\r\n\u2028\u2029]/.test(value)) return null;
  return isChordValue(value) ? value : null;
}

/** The annotation body when it can be saved as `{{...}}`, otherwise null. */
export function normalizeAnnotationInput(input: string): string | null {
  const value = input.trim();
  if (!value || /[\r\n\u2028\u2029]/.test(value) || /[{}]/.test(value)) return null;
  return value;
}

export function parseLine(raw: string): EditableLine {
  if (!raw || isTablatureLine(raw)) return { text: raw, marks: [] };
  let text = '';
  const marks: LineMark[] = [];
  let lastPos = 0;
  const regex = new RegExp(MARK_REGEX);
  let match: RegExpExecArray | null;
  while ((match = regex.exec(raw)) !== null) {
    const isAnnotation = match[0].startsWith('{{');
    const value = isAnnotation ? match[0].slice(2, -2) : match[1];
    if (!isAnnotation && !isChordValue(value)) continue;
    text += raw.substring(lastPos, match.index);
    marks.push({ offset: text.length, kind: isAnnotation ? 'annotation' : 'chord', value });
    lastPos = regex.lastIndex;
  }
  text += raw.substring(lastPos);
  return { text, marks };
}

export function lineToRaw(line: EditableLine): string {
  let raw = '';
  let next = 0;
  for (let i = 0; i <= line.text.length; i++) {
    while (next < line.marks.length && line.marks[next].offset === i) {
      const mark = line.marks[next++];
      raw += mark.kind === 'chord' ? `[${mark.value}]` : `{{${mark.value}}}`;
    }
    if (i < line.text.length) raw += line.text[i];
  }
  return raw;
}

function insertMark(marks: readonly LineMark[], mark: LineMark, atGroupStart = false): LineMark[] {
  const result = [...marks];
  let index = result.findIndex(item => (atGroupStart ? item.offset >= mark.offset : item.offset > mark.offset));
  if (index < 0) index = result.length;
  result.splice(index, 0, mark);
  return result;
}

function validOffset(line: EditableLine, offset: number): boolean {
  if (!Number.isInteger(offset) || offset < 0 || offset > line.text.length) return false;
  // Never split a surrogate pair (emoji).
  const before = line.text.charCodeAt(offset - 1);
  const after = line.text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}

/**
 * An edit is kept only when the saved text reads back as exactly the same marks. A mark dropped
 * inside a skipped `[...]` span (a section header, say) or next to stray braces would otherwise
 * be lost or merged on the next load.
 */
function checked(line: EditableLine): EditableLine | null {
  const again = parseLine(lineToRaw(line));
  const same = again.text === line.text && again.marks.length === line.marks.length
    && again.marks.every((m, i) => m.offset === line.marks[i].offset && m.kind === line.marks[i].kind && m.value === line.marks[i].value);
  return same ? line : null;
}

/** Adds a chord at `offset`. Null when the chord is not valid or the offset is outside the text. */
export function addChord(line: EditableLine, offset: number, chord: string): EditableLine | null {
  const value = normalizeChordInput(chord);
  if (value === null || !validOffset(line, offset) || isTablatureLine(line.text)) return null;
  return checked({ text: line.text, marks: insertMark(line.marks, { offset, kind: 'chord', value }) });
}

/** Adds an inline annotation `{{text}}` at `offset` (before any chord already there). Null when not savable. */
export function addAnnotation(line: EditableLine, offset: number, text: string): EditableLine | null {
  const value = normalizeAnnotationInput(text);
  if (value === null || !validOffset(line, offset) || isTablatureLine(line.text)) return null;
  return checked({ text: line.text, marks: insertMark(line.marks, { offset, kind: 'annotation', value }, true) });
}

/** Replaces the value of mark `index`; chords are validated, annotations must be savable. */
export function replaceMark(line: EditableLine, index: number, input: string): EditableLine | null {
  const mark = line.marks[index];
  if (!mark) return null;
  const value = mark.kind === 'chord' ? normalizeChordInput(input) : normalizeAnnotationInput(input);
  if (value === null) return null;
  return checked({ text: line.text, marks: line.marks.map((item, i) => (i === index ? { ...item, value } : item)) });
}

export function removeMark(line: EditableLine, index: number): EditableLine | null {
  if (!line.marks[index]) return null;
  return checked({ text: line.text, marks: line.marks.filter((_, i) => i !== index) });
}

export function moveMark(line: EditableLine, index: number, offset: number): EditableLine | null {
  const mark = line.marks[index];
  if (!mark || !validOffset(line, offset)) return null;
  if (mark.offset === offset) return line;
  const rest = line.marks.filter((_, i) => i !== index);
  return checked({ text: line.text, marks: insertMark(rest, { ...mark, offset }) });
}

export interface ChordSlot {
  /** Width of the cell's lyric text. */
  width: number;
  /** Width of the chord (and notes) drawn above the cell, or null when it has none. */
  tier: number | null;
  /** The cell continues a word: opening space before it would split the word. */
  inWord?: boolean;
}

/**
 * Like `chordLeadPads`, but a word is never split: where a chord inside a word would touch the previous chord, the
 * chord alone moves to the right (`shifts`), the lyric stays put. Between words the space is still opened before the cell.
 */
export function chordPlacement(slots: ChordSlot[], gap: number): { pads: number[]; shifts: number[] } {
  const pads: number[] = [];
  const shifts: number[] = [];
  let x = 0;
  let right = Number.NEGATIVE_INFINITY;
  for (const slot of slots) {
    let pad = 0;
    let shift = 0;
    if (slot.tier !== null) {
      const need = Math.max(0, right + gap - x);
      if (slot.inWord) shift = need; else { pad = need; x += pad; }
      right = x + shift + slot.tier;
    }
    pads.push(pad);
    shifts.push(shift);
    x += slot.width;
  }
  return { pads, shifts };
}

/**
 * Chords are drawn over their syllable without widening it. Space is opened before a cell only when its chord would
 * touch the previous chord, and only by what is needed to keep `gap` between them. Returns that extra space per cell.
 */
export function chordLeadPads(slots: ChordSlot[], gap: number): number[] {
  const pads: number[] = [];
  let x = 0;
  let right = Number.NEGATIVE_INFINITY;
  for (const slot of slots) {
    let pad = 0;
    if (slot.tier !== null) {
      pad = Math.max(0, right + gap - x);
      x += pad;
      right = x + slot.tier;
    }
    pads.push(pad);
    x += slot.width;
  }
  return pads;
}

const PART_NAME = /^\s*(?:intro|verso|pre[- ]?refrao|refrao|ponte|solo|interludio|inter|final|coda|tag|outro)(?:\s*\d{1,2})?\s*:\s*$/;
const BRACKET_LINE = /^\s*\[[^[\]]{1,40}\]\s*$/;

/**
 * A known part name ("Intro:", "Refrão 2:", "Pré-refrão:", accents optional) or a line that is only a [bracketed label].
 * It is shown as one piece and never split into syllables. A short lyric that merely ends in a colon
 * ("Deus é fiel:") is not a label.
 */
export function isLabelLine(text: string): boolean {
  if (BRACKET_LINE.test(text)) return true;
  return PART_NAME.test(text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
}

/** Offsets where each syllable of each word begins. Tokens without letters are skipped. */
export function syllableStarts(text: string): number[] {
  const starts: number[] = [];
  const words = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = words.exec(text)) !== null) {
    if (!/[A-Za-zÀ-ÿ]/.test(match[0])) continue;
    for (const syllable of syllabifyPortugueseWord(match[0])) starts.push(match.index + syllable.startIdx);
  }
  return starts;
}

/** Start of the syllable under `offset`; inside whitespace, the next syllable (or the end of the text). */
export function snapToSyllable(text: string, offset: number): number {
  const clamped = Number.isFinite(offset) ? Math.min(Math.max(Math.trunc(offset), 0), text.length) : 0;
  const starts = syllableStarts(text);
  if (starts.length === 0) return clamped;
  let current = -1;
  for (const start of starts) if (start <= clamped) current = start;
  if (current >= 0 && !/\s/.test(text.slice(current, clamped))) return current;
  const following = starts.find(start => start > clamped);
  return following ?? text.length;
}

/** Moves mark `index` to the previous (-1) or next (1) syllable. Null when there is none. */
export function shiftMarkBySyllable(line: EditableLine, index: number, direction: -1 | 1): EditableLine | null {
  const mark = line.marks[index];
  if (!mark) return null;
  const starts = syllableStarts(line.text);
  const target = direction === 1
    ? starts.find(start => start > mark.offset)
    : [...starts].reverse().find(start => start < mark.offset);
  return target === undefined ? null : moveMark(line, index, target);
}

/** Sets, replaces or (empty text) clears the annotation that opens the line. Null when `text` is not savable. */
export function setLineAnnotation(line: EditableLine, text: string): EditableLine | null {
  const first = line.marks.findIndex(mark => mark.offset === 0 && mark.kind === 'annotation');
  const hasOwn = first >= 0;
  if (!text.trim()) return hasOwn ? removeMark(line, first) : line;
  const value = normalizeAnnotationInput(text);
  if (value === null) return null;
  if (hasOwn) return replaceMark(line, first, value);
  return checked({ text: line.text, marks: insertMark(line.marks, { offset: 0, kind: 'annotation', value }, true) });
}

/** Quick choices offered for an annotation; any other text can be typed. Same list in the Dart editor. */
export const ANNOTATION_SUGGESTIONS: readonly string[] = ['2x', 'Só voz', 'Instrumental', 'Pausa', 'Ritardando', 'Sobe ½ tom'];

/** The annotation that opens the line, or null. */
export function getLineAnnotation(line: EditableLine): string | null {
  return line.marks.find(mark => mark.offset === 0 && mark.kind === 'annotation')?.value ?? null;
}

// Part annotations live on their own line right below the section header, so the header line
// stays exactly `[Refrão]` and keeps being recognised as a section label.
// One single annotation and nothing else: `{{a}}{{b}}` or `{{x}} lyric {{y}}` are lyric lines, not a part note.
const PART_ANNOTATION_LINE = /^\s*\{\{(?!\^)((?:(?!\}\}).)*)\}\}\s*$/;

export function getPartAnnotation(lines: readonly string[], headerIndex: number): string | null {
  if (!getSectionLabel(lines[headerIndex] ?? '')) return null;
  const match = PART_ANNOTATION_LINE.exec(lines[headerIndex + 1] ?? '');
  return match ? match[1] : null;
}

/** Sets or (empty text) clears the annotation below section header `headerIndex`. Null when not a header or not savable. */
export function setPartAnnotation(lines: readonly string[], headerIndex: number, text: string): string[] | null {
  if (!getSectionLabel(lines[headerIndex] ?? '')) return null;
  const has = getPartAnnotation(lines, headerIndex) !== null;
  const result = [...lines];
  if (!text.trim()) {
    if (has) result.splice(headerIndex + 1, 1);
    return result;
  }
  const value = normalizeAnnotationInput(text);
  if (value === null || value.startsWith('^')) return null;
  if (has) result[headerIndex + 1] = `{{${value}}}`;
  else result.splice(headerIndex + 1, 0, `{{${value}}}`);
  return result;
}

export interface HarmonicDegree {
  degree: string;
  triad: string;
  seventh: string;
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NATURAL_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR_FIELD = [
  [0, 'I', '', '7M'], [2, 'ii', 'm', 'm7'], [4, 'iii', 'm', 'm7'], [5, 'IV', '', '7M'],
  [7, 'V', '', '7'], [9, 'vi', 'm', 'm7'], [11, 'vii°', 'º', 'm7(b5)'],
] as const;
const MINOR_FIELD = [
  [0, 'i', 'm', 'm7'], [2, 'ii°', 'º', 'm7(b5)'], [3, 'III', '', '7M'], [5, 'iv', 'm', 'm7'],
  [7, 'v', 'm', 'm7'], [8, 'VI', '', '7M'], [10, 'VII', '', '7'],
] as const;

/**
 * Diatonic triads and sevenths of `key` (major, or natural minor when the key ends in "m").
 * Spelling follows the key (flats for flat keys) unless `preferFlats` says otherwise.
 * Unknown key: empty list.
 */
export function harmonicField(key: string | null | undefined, preferFlats?: boolean): HarmonicDegree[] {
  const match = /^\s*([A-Ga-g])([#b♯♭]?)\s*(m(?!aj)|min|-)?\s*$/.exec(key ?? '');
  if (!match) return [];
  const accidental = match[2] === '#' || match[2] === '♯' ? 1 : match[2] === 'b' || match[2] === '♭' ? -1 : 0;
  const tonic = (((NATURAL_PC[match[1].toUpperCase()] + accidental) % 12) + 12) % 12;
  const names = (preferFlats ?? keyPrefersFlats(key)) ? FLAT_NAMES : SHARP_NAMES;
  return (match[3] ? MINOR_FIELD : MAJOR_FIELD).map(([interval, degree, triad, seventh]) => {
    const root = names[(tonic + interval) % 12];
    return { degree, triad: root + triad, seventh: root + seventh };
  });
}

/** Undo/redo over any immutable snapshot (the editor uses the whole content string). */
export interface EditHistory<T> {
  readonly past: readonly T[];
  readonly present: T;
  readonly future: readonly T[];
}

export const HISTORY_LIMIT = 200;

export function createHistory<T>(present: T): EditHistory<T> {
  return { past: [], present, future: [] };
}

/** Records `next` as the new present; an unchanged value is not recorded and the redo stack is cleared otherwise. */
export function commitHistory<T>(history: EditHistory<T>, next: T, limit = HISTORY_LIMIT): EditHistory<T> {
  if (Object.is(next, history.present)) return history;
  return { past: [...history.past, history.present].slice(-limit), present: next, future: [] };
}

export function undoHistory<T>(history: EditHistory<T>): EditHistory<T> {
  if (history.past.length === 0) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1],
    future: [history.present, ...history.future],
  };
}

export function redoHistory<T>(history: EditHistory<T>): EditHistory<T> {
  if (history.future.length === 0) return history;
  return {
    past: [...history.past, history.present],
    present: history.future[0],
    future: history.future.slice(1),
  };
}
