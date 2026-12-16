import { parseLine } from './smart_chord_editing';

/**
 * Renders bracket text as "chords above the lyric" for a monospaced preview: each line that holds
 * chords becomes a chord row plus the lyric row, with every chord at its lyric offset. Chords that
 * would overlap are pushed right by one space. Lines without chords are kept as they are.
 */
export function chordOverLyric(content: string): string {
  const out: string[] = [];
  for (const raw of content.split(/\r\n|\r|\n/)) {
    const line = parseLine(raw);
    const marks = line.marks.filter((mark) => mark.kind === 'chord' || mark.value.trim() !== '');
    if (marks.length === 0) {
      out.push(raw);
      continue;
    }
    let row = '';
    for (const mark of marks) {
      const label = mark.kind === 'chord' ? mark.value : `(${mark.value.replace(/^\^/, '')})`;
      const gap = row.length === 0 ? 0 : 1;
      row = row.padEnd(Math.max(mark.offset, row.length + gap), ' ') + label;
    }
    out.push(row);
    if (line.text.trim() !== '') out.push(line.text);
  }
  return out.join('\n');
}
