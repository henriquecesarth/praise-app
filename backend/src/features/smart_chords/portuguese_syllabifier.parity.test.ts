import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { syllabifyPortugueseWord } from './portuguese_syllabifier';

// The web and Dart editors port this syllabifier. This test keeps the original tied to the
// syllable offsets they share in shared/fixtures/chord-editing-v1.json.
const corpusPath = resolve(__dirname, '../../../../shared/fixtures/chord-editing-v1.json');
const corpus = JSON.parse(readFileSync(corpusPath, 'utf8')) as {
  syllableStarts: Array<{ id: string; text: string; starts: number[] }>;
};

function startsOf(text: string): number[] {
  const starts: number[] = [];
  for (const match of text.matchAll(/\S+/g)) {
    if (!/[A-Za-zÀ-ÿ]/.test(match[0])) continue;
    for (const syllable of syllabifyPortugueseWord(match[0])) starts.push(match.index! + syllable.startIdx);
  }
  return starts;
}

describe('syllabifier parity with the shared chord-editing fixture', () => {
  for (const c of corpus.syllableStarts) {
    it(c.id, () => expect(startsOf(c.text)).toEqual(c.starts));
  }
});
