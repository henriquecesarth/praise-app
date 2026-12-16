import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { snapToSyllable, syllableStarts } from './smart_chord_normalizer';

// The web and Dart editors port this syllabifier, and the import normalizer uses it to put a pasted
// chord on its syllable. This test keeps all of them tied to the offsets they share in
// shared/fixtures/chord-editing-v1.json.
const corpusPath = resolve(__dirname, '../../../../shared/fixtures/chord-editing-v1.json');
const corpus = JSON.parse(readFileSync(corpusPath, 'utf8')) as {
  syllableStarts: Array<{ id: string; text: string; starts: number[] }>;
  snap: Array<{ id: string; text: string; offset: number; expected: number }>;
};

describe('syllabifier parity with the shared chord-editing fixture', () => {
  for (const c of corpus.syllableStarts) {
    it(c.id, () => expect(syllableStarts(c.text)).toEqual(c.starts));
  }
});

describe('snapToSyllable parity with the shared chord-editing fixture', () => {
  for (const c of corpus.snap) {
    it(c.id, () => expect(snapToSyllable(c.text, c.offset)).toBe(c.expected));
  }
});
