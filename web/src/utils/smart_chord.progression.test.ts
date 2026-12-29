import { describe, expect, it } from 'vitest';
import { groupBarMeasures, parseBarProgressionLine } from './smart_chord';

describe('groupBarMeasures', () => {
  const measures = (line: string) => groupBarMeasures(parseBarProgressionLine(line)).map(group => group.map(item => item.token.value).join(''));

  it('keeps the label apart and starts each measure at its bar line, never splitting "G7M (D)"', () => {
    const groups = measures('Intro: [| G7M (D) | D | Em7 |]');
    expect(groups[0].startsWith('Intro:')).toBe(true);
    expect(groups[0]).not.toContain('|');
    expect(groups.slice(1).some(group => /G7M \(D\)/.test(group))).toBe(true);
    for (const group of groups.slice(1)) expect(group.trimStart().startsWith('|')).toBe(true);
  });

  it('keeps every token and its original index', () => {
    const tokens = parseBarProgressionLine('Solo: [| C9 | G7M (D) | Am7 |]');
    const grouped = groupBarMeasures(tokens);
    expect(grouped.flat().map(item => item.tokenIdx)).toEqual(tokens.map((_, index) => index));
  });

  it('a line without a label is a sequence of measures', () => {
    const groups = measures('[| Am7 | D |]');
    expect(groups.length).toBeGreaterThanOrEqual(2);
  });

  it('a naked progression starts at its first bar; % never starts a measure; an end-repeat ":|" stays with its measure', () => {
    const naked = measures('| Am7 | D | G7M (D) |');
    expect(naked[0].trimStart().startsWith('|')).toBe(true);
    const repeats = groupBarMeasures(parseBarProgressionLine('Final: [| C9 | G7M (D) :| % |]')).map(group => group.map(item => item.token.value).join(''));
    for (const group of repeats.slice(1)) expect(group.trimStart().startsWith(':')).toBe(false);
  });
});
