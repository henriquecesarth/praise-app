/**
 * How transposed chords are spelled: with sharps (A#) or flats (Bb).
 *
 * The default ("auto") follows the key of the song: flat keys (F, Bb, Eb, Ab, Db and the minors
 * Cm, Dm, Ebm, Fm, Gm, Bbm) are spelled with flats and every other key with sharps. The user may
 * force either spelling. The choice is a local, non-authoritative preference of this browser.
 */
import { useSyncExternalStore } from 'react';

export type ChordSpelling = 'auto' | 'sharps' | 'flats';

export const CHORD_SPELLING_STORAGE_KEY = 'louvaio_chord_spelling';

const NATURAL: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const FLAT_MAJOR_TONICS = new Set([1, 3, 5, 8, 10]); // Db Eb F Ab Bb
const FLAT_MINOR_TONICS = new Set([0, 2, 3, 5, 7, 10]); // Cm Dm Ebm Fm Gm Bbm

/** True when the key, moved by `semitones`, is conventionally written with flats. Unknown keys: false. */
export function keyPrefersFlats(key: string | null | undefined, semitones = 0): boolean {
  const match = /^\s*([A-Ga-g])([#b♯♭]?)\s*(m(?!aj)|min|-)?/.exec(key ?? '');
  if (!match) return false;
  const accidental = match[2] === '#' || match[2] === '♯' ? 1 : match[2] === 'b' || match[2] === '♭' ? -1 : 0;
  const tonic = (((NATURAL[match[1].toUpperCase()] + accidental + semitones) % 12) + 12) % 12;
  return (match[3] ? FLAT_MINOR_TONICS : FLAT_MAJOR_TONICS).has(tonic);
}

/** Whether the chords of a song in `originalKey`, moved by `semitones`, should be spelled with flats. */
export function resolvePreferFlats(
  originalKey: string | null | undefined,
  semitones: number,
  preference: ChordSpelling,
): boolean {
  if (preference === 'flats') return true;
  if (preference === 'sharps') return false;
  return keyPrefersFlats(originalKey, semitones);
}

/** Kept when the browser refuses storage, so the choice still holds until the page closes. */
let memoryValue: ChordSpelling | null = null;

export function readChordSpelling(): ChordSpelling {
  try {
    const value = window.localStorage.getItem(CHORD_SPELLING_STORAGE_KEY);
    memoryValue = null;
    return value === 'sharps' || value === 'flats' ? value : 'auto';
  } catch {
    return memoryValue ?? 'auto';
  }
}

const listeners = new Set<() => void>();

export function saveChordSpelling(value: ChordSpelling): void {
  try {
    if (value === 'auto') window.localStorage.removeItem(CHORD_SPELLING_STORAGE_KEY);
    else window.localStorage.setItem(CHORD_SPELLING_STORAGE_KEY, value);
  } catch {
    memoryValue = value;
  }
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === CHORD_SPELLING_STORAGE_KEY || event.key === null) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** The user's spelling preference, shared by every reader on the page. */
export function useChordSpelling(): [ChordSpelling, (value: ChordSpelling) => void] {
  const value = useSyncExternalStore(subscribe, readChordSpelling, () => 'auto' as ChordSpelling);
  return [value, saveChordSpelling];
}
