import { MAX_MINISTRY_TRACK_NAME_LENGTH } from './ministry-audio-contract';

export const TRACK_NAME_SUGGESTIONS = ['Voz', 'Backing vocal', 'Bateria', 'Baixo', 'Violão', 'Guitarra', 'Teclado', 'Piano', 'Cordas', 'Click', 'Guia', 'Outros'] as const;
type Suggestion = (typeof TRACK_NAME_SUGGESTIONS)[number];

// Instrument words found in exported file names (English as in Moises and most studios, and Portuguese).
const WORDS: Record<string, Suggestion> = {
  vocals: 'Voz', vocal: 'Voz', voice: 'Voz', vox: 'Voz', voz: 'Voz', vozes: 'Voz',
  drums: 'Bateria', drum: 'Bateria', bateria: 'Bateria',
  bass: 'Baixo', baixo: 'Baixo',
  acoustic: 'Violão', violao: 'Violão',
  guitar: 'Guitarra', guitars: 'Guitarra', guitarra: 'Guitarra',
  keys: 'Teclado', keyboard: 'Teclado', keyboards: 'Teclado', synth: 'Teclado', teclado: 'Teclado',
  piano: 'Piano', strings: 'Cordas', cordas: 'Cordas', backing: 'Backing vocal',
  click: 'Click', metronome: 'Click', metronomo: 'Click',
  guide: 'Guia', cue: 'Guia', cues: 'Guia', guia: 'Guia',
  other: 'Outros', others: 'Outros', outros: 'Outros',
};

const baseName = (fileName: string) => fileName.replace(/\.[^.]*$/, '');

// Moises export, verified against a real one: "<song>-<instrument>-<key> major|minor-<n>bpm-<n>hz".
const MOISES_NAME = /-([^-]+)-[A-G](?:#|b|♯|♭)? ?(?:major|minor)-\d+(?:\.\d+)?bpm-\d+(?:\.\d+)?hz$/i;

function instrumentIn(text: string): Suggestion | undefined {
  const words = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (let index = words.length - 1; index >= 0; index -= 1) {
    const word = words[index]!;
    const before = words[index - 1];
    if ((word === 'guitar' || word === 'guitars') && before === 'acoustic') return 'Violão';
    if ((word === 'vocal' || word === 'vocals') && (before === 'background' || before === 'backing')) return 'Backing vocal';
    if (Object.prototype.hasOwnProperty.call(WORDS, word)) return WORDS[word];
  }
  return undefined;
}

/** The suggested name of one file: its instrument (the Moises segment, or the last instrument word), or the file name. */
export function suggestTrackName(fileName: string): string {
  // In a Moises name only the instrument segment counts, so that words of the song title cannot be mistaken for it.
  const segment = MOISES_NAME.exec(baseName(fileName))?.[1];
  const found = instrumentIn(segment ?? baseName(fileName));
  if (found) return found;
  const fallback = (segment ?? baseName(fileName)).replace(/[\p{Cc}\p{Cf}]/gu, '').trim();
  return fallback.slice(0, MAX_MINISTRY_TRACK_NAME_LENGTH).trim() || 'Faixa';
}

const INSTRUMENT_BY_SUGGESTION: Partial<Record<Suggestion, string>> = {
  Voz: 'vocals', 'Backing vocal': 'vocals', Bateria: 'drums', Baixo: 'bass', 'Violão': 'acoustic',
  Guitarra: 'electric', Teclado: 'keys', Piano: 'keys', Click: 'click', Guia: 'guide',
};

/** Colour family of a track, from the instrument word in its name; undefined keeps the neutral colour. */
export function trackInstrument(name: string): string | undefined {
  const found = instrumentIn(name);
  return found ? INSTRUMENT_BY_SUGGESTION[found] : undefined;
}

export const trackNameKey =(name: string) => name.trim().normalize('NFC').toLocaleLowerCase('pt-BR');

/** `name`, or `name 2`, `name 3`… when it is already taken. */
export function uniqueTrackName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map(trackNameKey));
  let candidate = name;
  for (let number = 2; used.has(trackNameKey(candidate)); number += 1) {
    const suffix = ` ${number}`;
    candidate = `${name.slice(0, MAX_MINISTRY_TRACK_NAME_LENGTH - suffix.length)}${suffix}`;
  }
  return candidate;
}
