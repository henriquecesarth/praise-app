import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { chordWords, groupWords, measureChordPads, readerChordGap } from './chord_sheet_layout';

const corpus = JSON.parse(readFileSync(resolve(__dirname, '../../../shared/fixtures/chord-editing-v1.json'), 'utf-8'));

// jsdom has no layout: every element reports the width written in data-w.
const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
  configurable: true,
  get(this: HTMLElement) { return Number(this.dataset.w ?? (this.dataset.chordLine !== undefined ? 1000 : 0)); },
});
afterEach(() => { document.body.innerHTML = ''; });
void original;

function lineOf(cells: Array<[number, number | null]>): HTMLElement {
  const root = document.createElement('div');
  const line = document.createElement('div');
  line.dataset.chordLine = '';
  cells.forEach(([width, tier], index) => {
    const cell = document.createElement('span');
    cell.dataset.chordCell = '';
    cell.dataset.chordKey = `0:${index}`;
    const text = document.createElement('span');
    text.dataset.chordText = '';
    text.dataset.w = String(width);
    cell.appendChild(text);
    if (tier !== null) {
      const chord = document.createElement('span');
      chord.dataset.chordTier = '';
      chord.dataset.w = String(tier);
      cell.appendChild(chord);
    }
    line.appendChild(cell);
  });
  root.appendChild(line);
  document.body.appendChild(root);
  return root;
}

describe('chord sheet layout (one rule for editor, reader, PDF)', () => {
  for (const c of corpus.chordSpacing as Array<{ id: string; gap: number; cells: Array<[number, number | null]>; expected: number[] }>) {
    it(`measured pads match the shared fixture: ${c.id}`, () => {
      const pads = measureChordPads(lineOf(c.cells), c.gap);
      c.expected.forEach((pad, index) => expect(pads[`0:${index}`] ?? 0).toBe(Math.ceil(pad * 2) / 2));
    });
  }

  it('a line that is not laid out gets no pads', () => {
    const root = lineOf([[10, 40], [10, 40]]);
    root.querySelector<HTMLElement>('[data-chord-line]')!.dataset.w = '0';
    expect(measureChordPads(root, 2)).toEqual({});
  });

  it('groups items into whole words and keeps the open last word', () => {
    expect(groupWords(['Sa', 'n', 'to ', 'Se', 'nhor'], item => item.endsWith(' '))).toEqual([['Sa', 'n', 'to '], ['Se', 'nhor']]);
    expect(chordWords(['a', 'b ', 'c'], [false, true, false])).toHaveLength(2);
  });

  it('keeps half the font size between two chords', () => {
    expect(readerChordGap(16)).toBe(8);
    expect(readerChordGap(2)).toBe(2);
  });
});
