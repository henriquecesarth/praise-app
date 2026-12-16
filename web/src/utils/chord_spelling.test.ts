import { beforeEach, describe, expect, it } from 'vitest';
import {
  CHORD_SPELLING_STORAGE_KEY,
  keyPrefersFlats,
  readChordSpelling,
  resolvePreferFlats,
  saveChordSpelling,
} from './chord_spelling';

describe('chord spelling by key', () => {
  it('uses flats in the flat keys and sharps in the others', () => {
    for (const key of ['F', 'Bb', 'Eb', 'Ab', 'Db', 'Dm', 'Gm', 'Cm', 'Fm', 'Bbm', 'Ebm']) {
      expect(keyPrefersFlats(key), key).toBe(true);
    }
    for (const key of ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'Am', 'Em', 'Bm', 'F#m', 'C#m']) {
      expect(keyPrefersFlats(key), key).toBe(false);
    }
  });

  it('follows the transposed key, not only the original one', () => {
    expect(keyPrefersFlats('G', 3)).toBe(true); // G +3 = Bb
    expect(keyPrefersFlats('Bb', 2)).toBe(false); // Bb +2 = C
    expect(keyPrefersFlats('Am', 3)).toBe(true); // Am +3 = Cm
    expect(keyPrefersFlats('Am', 2)).toBe(false); // Am +2 = Bm
  });

  it('treats an empty or unknown key as sharps', () => {
    expect(keyPrefersFlats('')).toBe(false);
    expect(keyPrefersFlats(null)).toBe(false);
    expect(keyPrefersFlats('texto')).toBe(false);
  });

  it('lets the user force sharps or flats', () => {
    expect(resolvePreferFlats('F', 0, 'sharps')).toBe(false);
    expect(resolvePreferFlats('G', 0, 'flats')).toBe(true);
    expect(resolvePreferFlats('F', 0, 'auto')).toBe(true);
    expect(resolvePreferFlats('G', 0, 'auto')).toBe(false);
  });
});

describe('chord spelling preference', () => {
  beforeEach(() => window.localStorage.clear());

  it('defaults to auto and ignores invalid stored values', () => {
    expect(readChordSpelling()).toBe('auto');
    window.localStorage.setItem(CHORD_SPELLING_STORAGE_KEY, 'lixo');
    expect(readChordSpelling()).toBe('auto');
  });

  it('stores flats and sharps and clears on auto', () => {
    saveChordSpelling('flats');
    expect(readChordSpelling()).toBe('flats');
    saveChordSpelling('sharps');
    expect(readChordSpelling()).toBe('sharps');
    saveChordSpelling('auto');
    expect(window.localStorage.getItem(CHORD_SPELLING_STORAGE_KEY)).toBeNull();
  });
});
