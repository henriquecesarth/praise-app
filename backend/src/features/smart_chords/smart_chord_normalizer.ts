import { SmartChordImportDraft, ImportWarning } from './smart_chord_import.types';
import { syllabifyPortugueseWord } from './portuguese_syllabifier';

export const ROOT_REGEX = /^([A-G][#b]?)(.*)$/i;
// Keep this suffix grammar in step with web/src/utils/smart_chord.ts and the Flutter SmartChordParser:
// the three recognise the same written chords (including the Brazilian 7M and the º/°/ø signs).
export const EXT_REGEX = /^(m|min|maj|M|dim|aug|sus[24]?|add[249]?|[0-9]+|\+|\-|\((b5|#5|b9|#9|4|9|b11|11|#11|13|b13|#13|5-|5\+|maj7|M7|7M|add(?:11|13)|add[249]?)\)|b5|#5|b9|#9|b11|b13|#11|#13|alt|7M|M7|º|°|ø)*$/;
// Slash parts that extend the chord instead of naming a bass: /9, /4(9).
// Only chord degrees, so a marker such as A/2 or a date is not a chord.
export const NUMERIC_EXTENSION_REGEX = /^(?:4|5|6|7|9|11|13)(\((?:4|9|11|13|[b#](?:5|9|11|13))\))*$/;

export const SECTION_HEADER_REGEX = /^(Intro|Verso|Pré-refrão|Pre-refrao|Refrão|Refrao|Coro|Ponte|Solo|Interlúdio|Interludio|Instrumental|Final|Coda|Tag)(\s+\d+)?[:\s]*$/i;
export const BRACKETED_SECTION_REGEX = /^\[(Intro|Verso|Pré-refrão|Pre-refrao|Refrão|Refrao|Coro|Ponte|Solo|Interlúdio|Interludio|Instrumental|Final|Coda|Tag)(\s+\d+)?\]$/i;

export const CHROMATIC_SCALE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const FLAT_MAP: Record<string, string> = {
  'Db': 'C#',
  'Eb': 'D#',
  'Gb': 'F#',
  'Ab': 'G#',
  'Bb': 'A#',
  // Enharmonic spellings that the scale does not list; without them a chord such as Cb never moved.
  'Cb': 'B',
  'Fb': 'E',
  'E#': 'F',
  'B#': 'C',
};

/**
 * Validates if a token is a musical chord (e.g. A9, A7M/9, D/F#, F#m)
 * and distinguishes it from non-chord text (e.g. Baixo, Corte, Dedilhado, Fim).
 */
// Am(G) or Am (G) means Am with alternative G; performance text is never an alternative.
function alternativeChordParts(token: string): RegExpMatchArray | null {
  const match = token.match(/^([^()\s]+)\s*\(([^()\s]+)\)$/);
  return match && isMusicalChord(match[1]) && isMusicalChord(match[2]) ? match : null;
}

/** Longest real chord ("C7M(#11)/E" has 10); anything longer is not run through the regexes. */
const MAX_CHORD_TOKEN_LENGTH = 24;

export function isMusicalChord(token: string): boolean {
  if (!token || typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (!trimmed) return false;
  // The extension grammar is ambiguous; a long token must not reach it (ReDoS).
  if (trimmed.length > MAX_CHORD_TOKEN_LENGTH) return false;

  if (trimmed.startsWith('(') && trimmed.endsWith(')') && trimmed.length > 2) {
    const inner = trimmed.slice(1, -1).trim();
    if (isMusicalChord(inner)) return true;
  }

  if (alternativeChordParts(trimmed)) return true;

  const slashParts = trimmed.split('/');

  const mainPart = slashParts[0];
  const match = mainPart.match(ROOT_REGEX);
  if (!match) return false;

  const ext = match[2];
  if (ext && !EXT_REGEX.test(ext)) return false;

  const rest = slashParts.slice(1);
  while (rest.length && NUMERIC_EXTENSION_REGEX.test(rest[0])) rest.shift();
  if (rest.length > 1) return false;
  if (rest.length === 1) {
    const bassPart = rest[0];
    if (!bassPart) return false;
    const isBassRoot = ROOT_REGEX.test(bassPart) && EXT_REGEX.test(bassPart.match(ROOT_REGEX)?.[2] || '');
    if (!isBassRoot) return false;
  }

  return true;
}

/**
 * Transposes a single note by semitones.
 */
export function transposeNote(note: string, semitones: number): string {
  let normalized = note;
  if (note in FLAT_MAP) {
    normalized = FLAT_MAP[note];
  }
  const index = CHROMATIC_SCALE.indexOf(normalized.toUpperCase());
  if (index === -1) return note;
  let newIndex = (index + semitones) % 12;
  if (newIndex < 0) newIndex += 12;
  return CHROMATIC_SCALE[newIndex];
}

function transposeSingleChordRoot(part: string, semitones: number): string {
  const match = part.match(ROOT_REGEX);
  if (!match) return part;
  const root = match[1];
  const ext = match[2];
  if (ext && !EXT_REGEX.test(ext)) {
    // Non-chord annotation like Baixo, Corte
    return part;
  }
  const newRoot = transposeNote(root, semitones);
  return newRoot + ext;
}

/**
 * Transposes a chord token safely without corrupting non-chord words.
 */
export function transposeChordSafe(chord: string, semitones: number): string {
  if (!chord || semitones === 0) return chord;

  const trimmed = chord.trim();
  if (trimmed.startsWith('(') && trimmed.endsWith(')') && trimmed.length > 2) {
    const inner = trimmed.slice(1, -1).trim();
    if (isMusicalChord(inner)) {
      const openIdx = chord.indexOf('(');
      const closeIdx = chord.lastIndexOf(')');
      const prefix = chord.slice(0, openIdx);
      const suffix = chord.slice(closeIdx + 1);
      return `${prefix}(${transposeChordSafe(inner, semitones)})${suffix}`;
    }
  }

  const alternative = alternativeChordParts(chord);
  if (alternative) {
    const part1 = alternative[1];
    const part2 = alternative[2];
    const openParenIndex = chord.indexOf('(');
    const sep = chord.slice(chord.indexOf(part1) + part1.length, openParenIndex);
    return transposeChordSafe(part1, semitones) + sep + '(' + transposeChordSafe(part2, semitones) + ')';
  }

  if (chord.includes('|') || chord.includes('%')) {
    return chord.replace(/([A-G][#b]?(?:[^\s|%:]*))/g, (match) => {
      if (isMusicalChord(match)) {
        return transposeChordSafe(match, semitones);
      }
      return match;
    });
  }

  if (!isMusicalChord(chord)) return chord;

  if (chord.includes('/')) {
    // Compound extensions such as A7M/9 are kept as written.
    return chord.split('/')
      .map((part, index) => (index > 0 && NUMERIC_EXTENSION_REGEX.test(part) ? part : transposeSingleChordRoot(part, semitones)))
      .join('/');
  }

  return transposeSingleChordRoot(chord, semitones);
}

export interface TokenWithPosition {
  text: string;
  index: number;
  isChord: boolean;
}

export function tokenizeLine(line: string): TokenWithPosition[] {
  const tokens: TokenWithPosition[] = [];
  const regex = /\([^()]*\)|\[[^[\]]*\]|\S+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(line)) !== null) {
    tokens.push({
      text: match[0],
      index: match.index,
      isChord: isMusicalChord(match[0]),
    });
  }
  return tokens;
}

/** Start offset of every syllable of the words in `text`. Same contract as the web and Dart editors (shared fixture). */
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

/**
 * Start of the syllable under `offset`; inside whitespace, the next syllable (or the end of the text).
 * A chord written above the middle of a syllable belongs to that syllable.
 */
export function snapToSyllable(text: string, offset: number): number {
  return snapWithStarts(text, syllableStarts(text), offset);
}

/** `snapToSyllable` with the syllable starts of `text` already computed (sorted ascending). */
function snapWithStarts(text: string, starts: readonly number[], offset: number): number {
  const clamped = Number.isFinite(offset) ? Math.min(Math.max(Math.trunc(offset), 0), text.length) : 0;
  if (starts.length === 0) return clamped;
  // Binary search: index of the first start greater than `clamped`.
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (starts[mid] <= clamped) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && !/\s/.test(text.slice(starts[low - 1], clamped))) return starts[low - 1];
  return low < starts.length ? starts[low] : text.length;
}

const REPEAT_OR_SILENCE_TOKEN = /^(?:\d+[xX]|[xX]\d+|N\.?C\.?)$/i;
const INLINE_SECTION_TOKEN = /^(Intro|Solo|Verso|Refrão|Refrao|Coro|Ponte|Pausa|Interlúdio|Interludio|Final)[:\s]*$/i;

/** Tokens of a chord line that are neither chords, bars, annotations, repeat marks nor section names. */
export function unknownChordLikeTokens(tokens: TokenWithPosition[]): string[] {
  const bars = ['|', '||', '||:', ':||', '|:', ':|', '%', '/'];
  return tokens
    .filter(t => !t.isChord
      && !bars.includes(t.text)
      // Separators and arrows between chords (C - G, C → G) carry no letter or digit.
      && /[\p{L}\p{N}]/u.test(t.text)
      && !/^\([^()]*\)$/.test(t.text)
      && !/^\[[^[\]]*\]$/.test(t.text)
      && !REPEAT_OR_SILENCE_TOKEN.test(t.text)
      && !SECTION_HEADER_REGEX.test(t.text)
      && !INLINE_SECTION_TOKEN.test(t.text))
    .map(t => t.text);
}

export function isChordLine(line: string): boolean {
  if (!line || !line.trim()) return false;
  // If line contains section header, it's not a pure chord line
  if (SECTION_HEADER_REGEX.test(line.trim()) || BRACKETED_SECTION_REGEX.test(line.trim())) {
    return false;
  }
  // If line is a single parenthesized annotation, it's an annotation line, not a chord line
  if (/^\s*\([^()]*\)\s*$/.test(line.trim()) && !isMusicalChord(line.trim())) {
    return false;
  }

  const tokens = tokenizeLine(line);
  if (tokens.length === 0) return false;

  let chordCount = 0;
  let nonAnnotationCount = 0;
  for (const t of tokens) {
    if ((/^\([^()]*\)$/.test(t.text) || /^\[[^[\]]*\]$/.test(t.text)) && !t.isChord) {
      continue;
    }
    nonAnnotationCount++;
    if (t.isChord || ['|', '||', '||:', ':||', '|:', '%', '/'].includes(t.text)) {
      chordCount++;
    }
  }

  if (nonAnnotationCount === 0) return false;
  return (chordCount / nonAnnotationCount) >= 0.6;
}

/**
 * Normalizes plain-text chord sheets (including chord-over-lyric layout) into
 * standard LouvAIO bracketed notation [Chord]lyric.
 */
export function normalizeChordText(rawText: string): SmartChordImportDraft {
  const warnings: ImportWarning[] = [];
  if (!rawText || !rawText.trim()) {
    return {
      title: 'Nova Cifra',
      artist_name: null,
      original_key: null,
      content: '',
      warnings: [{ code: 'UNSUPPORTED_LAYOUT', message: 'Conteúdo vazio fornecido para importação.' }],
      source_type: 'text',
    };
  }

  const normalizedEol = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalizedEol.split('\n');

  let title = '';
  let artistName: string | null = null;
  let originalKey: string | null = null;

  const contentLines: string[] = [];
  let i = 0;

  // Metadata extraction pass on leading lines
  while (i < rawLines.length && i < 15) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    const titleMatch = trimmed.match(/^(?:Título|Titulo|Title):\s*(.+)$/i);
    if (titleMatch) {
      title = titleMatch[1].trim();
      i++;
      continue;
    }

    const artistMatch = trimmed.match(/^(?:Artista|Artist|Banda|Por|By|Intérprete|Interprete|Compositor):\s*(.+)$/i);
    if (artistMatch) {
      artistName = artistMatch[1].trim();
      i++;
      continue;
    }

    const keyMatch = trimmed.match(/^(?:Tom|Key|Tom\s+Original):\s*([A-G][#b]?(?:m|maj|min)?)\s*$/i);
    if (keyMatch) {
      originalKey = keyMatch[1].trim();
      i++;
      continue;
    }

    break;
  }

  // Check if text already has widespread inline brackets [Chord]
  const remainingText = rawLines.slice(i).join('\n');
  const bracketMatches = remainingText.match(/\[(?:[|:\s]*[A-G][#b]?[^\]]*|[A-G][#b]?[^\]]*)\]/g);
  const isAlreadyBracketed = (bracketMatches && bracketMatches.length >= 3);

  if (isAlreadyBracketed) {
    // Already in bracket format, preserve and validate
    for (let lineIdx = i; lineIdx < rawLines.length; lineIdx++) {
      contentLines.push(rawLines[lineIdx]);
    }
  } else {
    // Process two-line chord-over-lyric and progression layout
    while (i < rawLines.length) {
      const currentLine = rawLines[i];
      const trimmed = currentLine.trim();

      if (!trimmed) {
        contentLines.push('');
        i++;
        continue;
      }

      // Check for section header
      if (SECTION_HEADER_REGEX.test(trimmed)) {
        contentLines.push('[' + trimmed.replace(/[:\s]+$/, '') + ']');
        i++;
        continue;
      }
      if (BRACKETED_SECTION_REGEX.test(trimmed)) {
        contentLines.push(trimmed);
        i++;
        continue;
      }

      // Check for parenthetical performance annotation e.g. (violão/pad)
      if (/^\s*\(.*?\)\s*$/.test(trimmed) && !isMusicalChord(trimmed)) {
        contentLines.push(trimmed);
        i++;
        continue;
      }

      // Check if current line is a chord line
      if (isChordLine(currentLine)) {
        const currentTokens = tokenizeLine(currentLine);
        // A line that is mostly chords may still hold a symbol this parser does not know (for
        // example a chord written in a notation not yet supported). It stays in the text, but the
        // user must be told, otherwise the chord silently loses its brackets.
        for (const unknown of unknownChordLikeTokens(currentTokens)) {
          if (!warnings.some(w => w.code === 'UNKNOWN_CHORD_TOKEN' && w.message.includes(`"${unknown}"`))) {
            warnings.push({
              code: 'UNKNOWN_CHORD_TOKEN',
              message: `Acorde ou símbolo não reconhecido "${unknown}" mantido no texto para revisão.`,
              line: i + 1,
            });
          }
        }
        const hasBarlines = currentTokens.some(t => ['|', '||', '||:', ':||', '%'].includes(t.text));
        // A bar-delimited progression is a complete musical line. Never project
        // its chords into the following text line, which may itself contain
        // unrecognized chord notation (for example Unicode accidentals).
        const nextLine =
            !hasBarlines && i + 1 < rawLines.length ? rawLines[i + 1] : null;
        const nextTrimmed = nextLine ? nextLine.trim() : '';

        // If next line exists, is non-empty, and is NOT another chord line, section header, or annotation:
        if (
          nextLine !== null &&
          currentTokens.every(t => t.isChord || /^\([^()]*\)$/.test(t.text)) &&
          !/[\u266d\u266f\u266e]/.test(nextLine) &&
          !/^\s*(?:\{\{|[eBGDAE]\|)/.test(nextLine) &&
          nextTrimmed !== '' &&
          !isChordLine(nextLine) &&
          !SECTION_HEADER_REGEX.test(nextTrimmed) &&
          !BRACKETED_SECTION_REGEX.test(nextTrimmed) &&
          !/^\s*\(.*?\)\s*$/.test(nextTrimmed)
        ) {
          // Project chords into the lyric line below
          const tokens = [...currentTokens];
          // Insert in descending order of column index
          tokens.sort((a, b) => b.index - a.index);

          let combined = nextLine;
          // Syllabify the lyric once, not once per token (a long line must stay linear).
          const lyricStarts = syllableStarts(nextLine);
          for (const t of tokens) {
            const chordBracket = t.isChord ? '[' + t.text + ']' : t.text;
            if (t.index >= nextLine.length) {
              // Past the end of the lyric there is no syllable: keep the column (padding).
              if (t.index >= combined.length) {
                const padding = ' '.repeat(t.index - combined.length);
                combined = combined + padding + chordBracket;
              } else {
                combined = combined.slice(0, t.index) + chordBracket + combined.slice(t.index);
              }
            } else {
              // The chord goes to the start of the syllable under its column. Tokens are applied from
              // the right, so the original lyric is untouched to the left of every insertion.
              const at = snapWithStarts(nextLine, lyricStarts, t.index);
              combined = combined.slice(0, at) + chordBracket + combined.slice(at);
            }
          }
          contentLines.push(combined);
          i += 2; // Consumed both chord line and lyric line
          continue;
        } else {
          // Instrumental progression line without lyrics (e.g. Intro progression or solo)
          const tokens = currentTokens;

          if (!hasBarlines) {
            const formattedParts = tokens.map(t => {
              if (t.isChord) return '[' + t.text + ']';
              return t.text;
            });
            contentLines.push(formattedParts.join(' '));
          } else {
            // Group bar structure into bracketed bar markup [| ... |]
            const resultParts: string[] = [];
            let currentBarRun: string[] = [];

            const flushBarRun = () => {
              if (currentBarRun.length > 0) {
                resultParts.push('[' + currentBarRun.join(' ') + ']');
                currentBarRun = [];
              }
            };

            for (const t of tokens) {
              const isBar = ['|', '||', '||:', ':||', '%'].includes(t.text);
              const isAnnot = /^\(.*?\)$/.test(t.text) || /^\[.*?\]$/.test(t.text);
              const isSec = SECTION_HEADER_REGEX.test(t.text) || /^(Intro|Solo|Verso|Refrão|Refrao|Coro|Ponte|Pausa|Interlúdio|Interludio|Final)[:\s]*$/i.test(t.text);

              if (isAnnot || isSec) {
                flushBarRun();
                resultParts.push(t.text);
              } else if (isBar || t.isChord) {
                currentBarRun.push(t.text);
              } else {
                currentBarRun.push(t.text);
              }
            }

            flushBarRun();
            contentLines.push(resultParts.join(' '));
          }
          i++;
          continue;
        }
      }

      // Ordinary lyric line without chords
      contentLines.push(currentLine);
      i++;
    }
  }

  const finalContent = contentLines.join('\n').trim();

  // If title was not extracted from metadata, attempt derivation from first non-empty line
  if (!title) {
    for (const line of contentLines) {
      const clean = line.replace(/\[.*?\]/g, '').trim();
      if (clean && !SECTION_HEADER_REGEX.test(clean) && !/^\(.*?\)$/.test(clean)) {
        title = clean.slice(0, 80);
        break;
      }
    }
  }
  if (!title) {
    title = 'Cifra Importada';
  }

  // If original key was not extracted, try to deduce from the first valid chord
  if (!originalKey) {
    const firstChordMatch = finalContent.match(/\[[|:\s]*([A-G][#b]?(?:m|maj|min)?)[^\]]*\]/);
    if (firstChordMatch) {
      originalKey = firstChordMatch[1];
    } else {
      warnings.push({
        code: 'MISSING_ORIGINAL_KEY',
        message: 'Tom original não identificado automaticamente no texto.',
      });
    }
  }

  return {
    title,
    artist_name: artistName,
    original_key: originalKey,
    content: finalContent,
    warnings,
    source_type: 'text',
    original_text: rawText,
  };
}
