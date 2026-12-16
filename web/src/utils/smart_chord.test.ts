import { describe, it, expect } from 'vitest';
import {
  isMusicalChord,
  isTablatureLine,
  transposeNote,
  transposeChord,
  transposeSmartChord,
  renderSmartChordLine,
  rawToVisual,
  visualToRaw,
  parseSmartChord,
  hasBarProgression,
  isBarProgression,
  parseBarProgressionLine,
  updateBarProgressionChord,
  CHORD_FONT_FAMILIES,
  getFontFamilyCss,
} from './smart_chord';

describe('Web Smart Chord Utility Test Suite', () => {
  describe('0. Chord Sheet Line Parsing', () => {
    it('parses bracketed chord text into line segments', () => {
      const parsed = parseSmartChord('[A9]Graças Te [A7M/9]dou');
      expect(parsed).toHaveLength(1);
      expect(parsed[0].segments).toHaveLength(2);
      expect(parsed[0].segments[0].chord).toBe('A9');
      expect(parsed[0].segments[0].text).toBe('Graças Te ');
      expect(parsed[0].segments[1].chord).toBe('A7M/9');
      expect(parsed[0].segments[1].text).toBe('dou');
    });
  });

  describe('1. Musical Chord Validation', () => {
    it('accepts standard musical chords and extensions', () => {
      expect(isMusicalChord('A')).toBe(true);
      expect(isMusicalChord('A9')).toBe(true);
      expect(isMusicalChord('A7M')).toBe(true);
      expect(isMusicalChord('A7M/9')).toBe(true);
      expect(isMusicalChord('D/F#')).toBe(true);
      expect(isMusicalChord('C#m7')).toBe(true);
      expect(isMusicalChord('Bb')).toBe(true);
      expect(isMusicalChord('Gadd9')).toBe(true);
      expect(isMusicalChord('Dsus4')).toBe(true);
      expect(isMusicalChord('(G)')).toBe(true);
      expect(isMusicalChord('(Am)')).toBe(true);
      expect(isMusicalChord('Am(G)')).toBe(true);
      expect(isMusicalChord('Am (G)')).toBe(true);
    });

    it('rejects plain text words and descriptive text', () => {
      expect(isMusicalChord('Baixo')).toBe(false);
      expect(isMusicalChord('Bateria')).toBe(false);
      expect(isMusicalChord('Corte')).toBe(false);
      expect(isMusicalChord('Dedilhado')).toBe(false);
      expect(isMusicalChord('Fim')).toBe(false);
      expect(isMusicalChord('Solo')).toBe(false);
      expect(isMusicalChord('Intro')).toBe(false);
      expect(isMusicalChord('(marca/corte)')).toBe(false);
      expect(isMusicalChord('(Baixo)')).toBe(false);
      expect(isMusicalChord('(Dedilhado)')).toBe(false);
      expect(isMusicalChord('(Fim)')).toBe(false);
    });
  });

  describe('2. Transposition of Single Chords & Notes', () => {
    it('transposes single notes across semitone boundaries', () => {
      expect(transposeNote('C', 2)).toBe('D');
      expect(transposeNote('B', 1)).toBe('C');
      expect(transposeNote('Bb', 2)).toBe('C');
      expect(transposeNote('A', -2)).toBe('G');
    });

    it('transposes standard chords and slash chords', () => {
      expect(transposeChord('A', 2)).toBe('B');
      expect(transposeChord('A9', 2)).toBe('B9');
      expect(transposeChord('A7M/9', 2)).toBe('B7M/9');
      expect(transposeChord('D/F#', 2)).toBe('E/G#');
      expect(transposeChord('C#m7', 1)).toBe('Dm7');
      expect(transposeChord('(G)', 2)).toBe('(A)');
      expect(transposeChord('Am (G)', 2)).toBe('Bm (A)');
      expect(transposeChord('Am(G)', 2)).toBe('Bm(A)');
    });

    it('transposes bracketed bar expressions preserving barlines, repeat signs and percentage marks', () => {
      expect(transposeChord('||: A | A7M | D | % :||', 2)).toBe('||: B | B7M | E | % :||');
      expect(transposeChord('||: A9 | A7M/9 | D9 | % :||', 2)).toBe('||: B9 | B7M/9 | E9 | % :||');
      expect(transposeChord('| A9 | D9 |', 2)).toBe('| B9 | E9 |');
      expect(transposeChord('| | | |', 2)).toBe('| | | |');
      expect(transposeChord('||', 2)).toBe('||');
    });
  });

  describe('3. Transposition of Bracketed Smart Chord Text', () => {
    it('transposes chord-over-lyric bracket text', () => {
      const input = '[A9]Graças Te [A7M/9]dou pelo [D9]Teu amor';
      const transposed = transposeSmartChord(input, 2);
      expect(transposed).toBe('[B9]Graças Te [B7M/9]dou pelo [E9]Teu amor');
    });

    it('transposes bracketed bar markup without altering barlines', () => {
      const input = '[||: A9 | A7M/9 | D9 | % :||]';
      const transposed = transposeSmartChord(input, 2);
      expect(transposed).toBe('[||: B9 | B7M/9 | E9 | % :||]');
    });

    it('preserves performance annotations alongside bracketed bar markup', () => {
      const input = 'Intro: (riff viol) [||: A | A7M | D | % :||]';
      const transposed = transposeSmartChord(input, 2);
      expect(transposed).toBe('Intro: (riff viol) [||: B | B7M | E | % :||]');
    });
  });

  describe('4. Render Smart Chord Line (Two-Tier Visual Representation)', () => {
    it('renders bracketed bar markup purely on chord tier with empty lyrics tier', () => {
      const line = '[||: A9 | A7M/9 | D9 | % :||]';
      const rendered = renderSmartChordLine(line, 0);

      expect(rendered.lyricsLine).toBe('');
      expect(rendered.chordLine).toBe('||: A9 | A7M/9 | D9 | % :||');
    });

    it('renders and transposes bracketed bar markup purely on chord tier', () => {
      const line = '[||: A9 | A7M/9 | D9 | % :||]';
      const rendered = renderSmartChordLine(line, 2);

      expect(rendered.lyricsLine).toBe('');
      expect(rendered.chordLine).toBe('||: B9 | B7M/9 | E9 | % :||');
    });

    it('renders section annotation on lyrics tier and barlines on chord tier', () => {
      const line = 'Solo: (gaita) [||: A9 | A7M/9 | D9 | % :||]';
      const rendered = renderSmartChordLine(line, 0);

      expect(rendered.lyricsLine).toBe('Solo: (gaita) ');
      expect(rendered.chordLine.trim()).toBe('||: A9 | A7M/9 | D9 | % :||');
      // Chord tier starts after the annotation
      expect(rendered.chordLine.indexOf('||:')).toBe('Solo: (gaita) '.length);
    });

    it('renders chords positioned directly over lyrics without collision', () => {
      const line = '[G]Graças Te dou [D/F#]pelo Teu amor';
      const rendered = renderSmartChordLine(line, 0);

      expect(rendered.lyricsLine).toBe('Graças Te dou pelo Teu amor');
      expect(rendered.chordLine.startsWith('G')).toBe(true);
      expect(rendered.chordLine.includes('D/F#')).toBe(true);
    });
  });

  describe('5. Raw to Visual and Visual to Raw Roundtripping', () => {
    it('roundtrips bracketed bar markup through visual editor representation', () => {
      const raw = '[||: A9 | A7M/9 | D9 | % :||]';
      const visual = rawToVisual(raw);
      expect(visual.cleanText).toBe('');
      expect(visual.chords[0]).toBe('||: A9 | A7M/9 | D9 | % :||');

      const back = visualToRaw(visual);
      expect(back).toBe(raw);
    });

    it('roundtrips chord-over-lyric lines accurately', () => {
      const raw = 'cer[D9]teza [E9]que';
      const visual = rawToVisual(raw);
      expect(visual.cleanText).toBe('certeza que');
      expect(visual.chords[3]).toBe('D9');
      expect(visual.chords[8]).toBe('E9');

      const back = visualToRaw(visual);
      expect(back).toBe(raw);
    });
  });

  describe('6. Instrumental Bar Progression Editing Safety (Hotfix R1.2)', () => {
    describe('Progression Detection', () => {
      it('detects bracketed bar markup and rejects plain lyric chords', () => {
        expect(hasBarProgression('[||: A9 | A7M/9 | D9 | % :||]')).toBe(true);
        expect(hasBarProgression('[| A | F#m | D | E |]')).toBe(true);
        expect(hasBarProgression('[| | | | | |]')).toBe(true);
        expect(hasBarProgression('| C7(b9) (Am) | % N.C. 2x |')).toBe(true);
        expect(hasBarProgression('[||]')).toBe(true);
        expect(hasBarProgression('Intro: (riff viol) [||: A | A7M | D | % :||]')).toBe(true);

        expect(hasBarProgression('cer[D9]teza')).toBe(false);
        expect(hasBarProgression('Ne[A7M/9]nhum')).toBe(false);
        expect(hasBarProgression('[A9]Graças Te [A7M/9]dou')).toBe(false);
        expect(hasBarProgression('Texto comum sem acordes')).toBe(false);
        const naked = '| C7(b9) (Am) | % N.C. 2x |';
        expect(parseBarProgressionLine(naked).filter(token => token.type === 'chord').map(token => token.value)).toEqual(['C7(b9)', 'Am']);
        expect(updateBarProgressionChord(naked, 0, 'D7(b9)')).toBe('| D7(b9) (Am) | % N.C. 2x |');
      });

      it('evaluates individual tokens via isBarProgression', () => {
        expect(isBarProgression('||: A9 | A7M/9 | D9 | % :||')).toBe(true);
        expect(isBarProgression('| A | F#m | D | E |')).toBe(true);
        expect(isBarProgression('| | |')).toBe(true);
        expect(isBarProgression('||')).toBe(true);
        expect(isBarProgression('%')).toBe(true);

        expect(isBarProgression('A9')).toBe(false);
        expect(isBarProgression('C/E')).toBe(false);
        expect(isBarProgression('F#m7')).toBe(false);
      });
    });

    describe('Token-Level Parsing', () => {
      it('losslessly parses CASE 1: [||: A9 | A7M/9 | D9 | % :||]', () => {
        const input = '[||: A9 | A7M/9 | D9 | % :||]';
        const tokens = parseBarProgressionLine(input);

        // Lossless roundtrip invariant
        expect(tokens.map(t => t.value).join('')).toBe(input);

        const chordTokens = tokens.filter(t => t.type === 'chord');
        expect(chordTokens).toHaveLength(3);
        expect(chordTokens[0].value).toBe('A9');
        expect(chordTokens[0].chordIndex).toBe(0);
        expect(chordTokens[1].value).toBe('A7M/9');
        expect(chordTokens[1].chordIndex).toBe(1);
        expect(chordTokens[2].value).toBe('D9');
        expect(chordTokens[2].chordIndex).toBe(2);

        // Delimiters are not harmonic chords
        const delimiterTokens = tokens.filter(t => t.type === 'delimiter');
        expect(delimiterTokens.map(d => d.value)).toEqual(['||:', '|', '|', '|', '%', ':||']);
      });

      it('losslessly parses CASE 2: [| A | F#m | D | E |]', () => {
        const input = '[| A | F#m | D | E |]';
        const tokens = parseBarProgressionLine(input);

        expect(tokens.map(t => t.value).join('')).toBe(input);

        const chordTokens = tokens.filter(t => t.type === 'chord');
        expect(chordTokens).toHaveLength(4);
        expect(chordTokens.map(c => c.value)).toEqual(['A', 'F#m', 'D', 'E']);
        expect(chordTokens.map(c => c.chordIndex)).toEqual([0, 1, 2, 3]);
      });

      it('losslessly parses CASE 3: empty measures [| | | | | |] with 0 chords', () => {
        const input = '[| | | | | |]';
        const tokens = parseBarProgressionLine(input);

        expect(tokens.map(t => t.value).join('')).toBe(input);
        const chordTokens = tokens.filter(t => t.type === 'chord');
        expect(chordTokens).toHaveLength(0);
      });

      it('losslessly parses CASE 4: section barline [||] with 0 chords', () => {
        const input = '[||]';
        const tokens = parseBarProgressionLine(input);

        expect(tokens.map(t => t.value).join('')).toBe(input);
        const chordTokens = tokens.filter(t => t.type === 'chord');
        expect(chordTokens).toHaveLength(0);
      });

      it('losslessly parses CASE 5: Intro: (riff viol) [||: A | A7M | D | % :||]', () => {
        const input = 'Intro: (riff viol) [||: A | A7M | D | % :||]';
        const tokens = parseBarProgressionLine(input);

        expect(tokens.map(t => t.value).join('')).toBe(input);
        expect(tokens[0].type).toBe('text');
        expect(tokens[0].value).toBe('Intro: (riff viol) ');

        const chordTokens = tokens.filter(t => t.type === 'chord');
        expect(chordTokens).toHaveLength(3);
        expect(chordTokens.map(c => c.value)).toEqual(['A', 'A7M', 'D']);
      });

      it('losslessly parses slash chords [| C/E | G/B | Am7 | F9 |]', () => {
        const input = '[| C/E | G/B | Am7 | F9 |]';
        const tokens = parseBarProgressionLine(input);

        expect(tokens.map(t => t.value).join('')).toBe(input);
        const chordTokens = tokens.filter(t => t.type === 'chord');
        expect(chordTokens).toHaveLength(4);
        expect(chordTokens.map(c => c.value)).toEqual(['C/E', 'G/B', 'Am7', 'F9']);
      });
    });

    describe('Safe Progression Chord Updating', () => {
      it('reproduces and resolves the defect: edits only D9 -> E9 in [||: A9 | A7M/9 | D9 | % :||]', () => {
        const original = '[||: A9 | A7M/9 | D9 | % :||]';
        const updated = updateBarProgressionChord(original, 2, 'E9');

        expect(updated).toBe('[||: A9 | A7M/9 | E9 | % :||]');
        // Verify individual components
        expect(updated).toContain('A9');
        expect(updated).toContain('A7M/9');
        expect(updated).toContain('E9');
        expect(updated).not.toContain('D9');
        expect(updated.startsWith('[||:')).toBe(true);
        expect(updated.endsWith(':||]')).toBe(true);
        expect(updated).toContain('%');
      });

      it('edits the first chord A9 -> B9', () => {
        const original = '[||: A9 | A7M/9 | D9 | % :||]';
        const updated = updateBarProgressionChord(original, 0, 'B9');
        expect(updated).toBe('[||: B9 | A7M/9 | D9 | % :||]');
      });

      it('edits the middle chord A7M/9 -> A7M', () => {
        const original = '[||: A9 | A7M/9 | D9 | % :||]';
        const updated = updateBarProgressionChord(original, 1, 'A7M');
        expect(updated).toBe('[||: A9 | A7M | D9 | % :||]');
      });

      it('edits repeated instances independently in [| A | F#m | A | E |]', () => {
        const original = '[| A | F#m | A | E |]';
        // Edit second instance of A (chordIndex 2) to D
        const updated = updateBarProgressionChord(original, 2, 'D');

        expect(updated).toBe('[| A | F#m | D | E |]');
        // The first instance at index 0 must remain A
        const tokens = parseBarProgressionLine(updated);
        const chords = tokens.filter(t => t.type === 'chord');
        expect(chords[0].value).toBe('A');
        expect(chords[1].value).toBe('F#m');
        expect(chords[2].value).toBe('D');
        expect(chords[3].value).toBe('E');
      });

      it('preserves barlines and repeat markers across edits', () => {
        const original = '[||: A9 | A7M/9 | D9 | % :||]';
        const updated = updateBarProgressionChord(original, 1, 'C#m7');
        expect(updated).toBe('[||: A9 | C#m7 | D9 | % :||]');
      });

      it('preserves slash chords and complex extensions', () => {
        const original = '[| C/E | G/B | Am7 | F9 |]';
        const updated = updateBarProgressionChord(original, 0, 'D/F#');
        expect(updated).toBe('[| D/F# | G/B | Am7 | F9 |]');
      });

      it('preserves annotations and section prefixes when editing chords', () => {
        const original = 'Intro: (riff viol) [||: A | A7M | D | % :||]';
        const updated = updateBarProgressionChord(original, 2, 'E');
        expect(updated).toBe('Intro: (riff viol) [||: A | A7M | E | % :||]');
      });

      it('safely rejects invalid chord values without mutation', () => {
        const original = '[||: A9 | A7M/9 | D9 | % :||]';

        expect(updateBarProgressionChord(original, 2, 'not_a_chord')).toBe(original);
        expect(updateBarProgressionChord(original, 2, 'Solo')).toBe(original);
        expect(updateBarProgressionChord(original, 2, '')).toBe(original);
        expect(updateBarProgressionChord(original, 2, '   ')).toBe(original);
        expect(updateBarProgressionChord(original, 99, 'E9')).toBe(original);
      });

      it('transposes correctly both before and after chord editing', () => {
        const original = '[||: A9 | A7M/9 | D9 | % :||]';
        // Transpose before edit (+2 semitones)
        const transposedBefore = transposeSmartChord(original, 2);
        expect(transposedBefore).toBe('[||: B9 | B7M/9 | E9 | % :||]');

        // Perform edit: D9 -> E9
        const edited = updateBarProgressionChord(original, 2, 'E9');
        expect(edited).toBe('[||: A9 | A7M/9 | E9 | % :||]');

        // Transpose after edit (+2 semitones)
        const transposedAfter = transposeSmartChord(edited, 2);
        expect(transposedAfter).toBe('[||: B9 | B7M/9 | F#9 | % :||]');
      });

      it('safely roundtrips save-and-reload without structural corruption', () => {
        const songContent = [
          'Intro: (riff viol) [||: A | A7M | D | % :||]',
          '[A]Graças Te dou [D/F#]pelo Teu amor',
          '[||]',
        ].join('\n');

        // Edit the intro's middle chord A7M -> C#m7
        const lines = songContent.split('\n');
        lines[0] = updateBarProgressionChord(lines[0], 1, 'C#m7');
        const reloaded = lines.join('\n');

        expect(reloaded).toBe([
          'Intro: (riff viol) [||: A | C#m7 | D | % :||]',
          '[A]Graças Te dou [D/F#]pelo Teu amor',
          '[||]',
        ].join('\n'));

        // Verify line parsing of all lines in reloaded content
        const parsed = parseSmartChord(reloaded);
        expect(parsed).toHaveLength(3);
      });
    });
  });

  describe('7. Sheet Typography & Font Families', () => {
    it('exports all 6 standard font family options including monospace default', () => {
      expect(CHORD_FONT_FAMILIES).toHaveLength(6);
      const values = CHORD_FONT_FAMILIES.map(f => f.value);
      expect(values).toEqual([
        'monospace',
        'Arial',
        'Times New Roman',
        'Georgia',
        'Verdana',
        'Courier New',
      ]);
    });

    it('resolves correct CSS font-family strings for each option', () => {
      expect(getFontFamilyCss('monospace')).toBe('monospace, "Courier New", Courier');
      expect(getFontFamilyCss('Arial')).toBe('Arial, Helvetica, sans-serif');
      expect(getFontFamilyCss('Times New Roman')).toBe('"Times New Roman", Times, serif');
      expect(getFontFamilyCss('Georgia')).toBe('Georgia, serif');
      expect(getFontFamilyCss('Verdana')).toBe('Verdana, Geneva, sans-serif');
      expect(getFontFamilyCss('Courier New')).toBe('"Courier New", Courier, monospace');
    });

    it('falls back safely to monospaced font on unknown, empty or undefined font family', () => {
      expect(getFontFamilyCss('')).toBe('monospace, "Courier New", Courier');
      expect(getFontFamilyCss('Comic Sans')).toBe('monospace, "Courier New", Courier');
      expect(getFontFamilyCss(undefined as unknown as string)).toBe('monospace, "Courier New", Courier');
    });

    it('resolves CSS correctly when queried by label instead of value', () => {
      expect(getFontFamilyCss('Padrão (monoespaçada)')).toBe('monospace, "Courier New", Courier');
      expect(getFontFamilyCss('Arial')).toBe('Arial, Helvetica, sans-serif');
    });

    it('maintains chord and syllable parsing invariants regardless of selected font', () => {
      const raw = '[A9]Graças Te [A7M/9]dou';
      const parsed = parseSmartChord(raw);
      expect(parsed[0].segments[0].chord).toBe('A9');
      expect(parsed[0].segments[0].text).toBe('Graças Te ');
      expect(parsed[0].segments[1].chord).toBe('A7M/9');
      expect(parsed[0].segments[1].text).toBe('dou');

      const bar = '[||: A9 | A7M/9 | D9 | % :||]';
      const tokens = parseBarProgressionLine(bar);
      expect(tokens[0].type).toBe('bracket_open');
      expect(tokens[tokens.length - 1].type).toBe('bracket_close');
    });
  });
});


describe('R4-M9 progression token representation', () => {
  it.each(['[ G | D ]', 'Solo: [ Am | D ]', 'Interlúdio: [ ||: G | D | % :|| ]',
    'Intro: (riff viol) [ ||: A | A7M | D | % :|| ]', '[||: A | D :||]'])('renders %s as one musical row', (line) => {
    expect(hasBarProgression(line)).toBe(true);
    const tokens = parseBarProgressionLine(line);
    expect(tokens.filter(t => t.type === 'chord').length).toBeGreaterThanOrEqual(2);
    expect(tokens.filter(t => !t.type.startsWith('bracket_')).map(t => t.value).join(''))
      .toBe(line.replace(/[\[\]]/g, ''));
  });
  it('transposes and edits only musical tokens, retaining labels, annotation and spacing', () => {
    const line = 'Intro: (riff viol) [ G | D | (tocar A E juntos) Am ]';
    expect(transposeSmartChord(line, 2)).toBe('Intro: (riff viol) [ A | E | (tocar A E juntos) Bm ]');
    expect(updateBarProgressionChord(line, 1, 'D/F#')).toBe('Intro: (riff viol) [ G | D/F# | (tocar A E juntos) Am ]');
    expect(transposeSmartChord('[ A | E | F#m ]', 2)).toBe('[ B | F# | G#m ]');
    expect(hasBarProgression('[G]Graças Te dou [D]pelo Teu amor')).toBe(false);
  });
});

describe('M20-C4 web tablature and bracketed annotation preservation', () => {
  it('correctly identifies tablature lines across standard formats', () => {
    expect(isTablatureLine('e|--0h2--2p0--[7]--12/14--|')).toBe(true);
    expect(isTablatureLine('B|--3----3----[7]---------|')).toBe(true);
    expect(isTablatureLine('G|--2----2----[7]---------|')).toBe(true);
    expect(isTablatureLine('D|--0----0----------------|')).toBe(true);
    expect(isTablatureLine('A|------------------------|')).toBe(true);
    expect(isTablatureLine('E|------------------------|')).toBe(true);
    expect(isTablatureLine('e | -- 0h2 -- 2p0 -- |')).toBe(true);
    expect(isTablatureLine('E | ---------------- |')).toBe(true);
    expect(isTablatureLine('|--0h2--2p0--|')).toBe(true);
    expect(isTablatureLine('e|──0h2──2p0──|')).toBe(true);
    expect(isTablatureLine('[G]Graças Te dou')).toBe(false);
    expect(isTablatureLine('Intro: ||: G | D | % :||')).toBe(false);
  });

  it('renders tablature lines without extracting false chords or losing harmonics', () => {
    const tabLine = 'e|--0h2--2p0--[7]--12/14--|';
    const rendered = renderSmartChordLine(tabLine, 2);
    expect(rendered.chordLine).toBe('');
    expect(rendered.lyricsLine).toBe(tabLine);
  });

  it('does not transpose tablature lines during transposeSmartChord', () => {
    const tabSheet = 'e|--0h2--2p0--[7]--12/14--|\nB|--3----3----[7]---------|\n[G]Graças Te dou';
    const transposed = transposeSmartChord(tabSheet, 2);
    expect(transposed).toBe('e|--0h2--2p0--[7]--12/14--|\nB|--3----3----[7]---------|\n[A]Graças Te dou');
  });

  it('preserves tablature lines in rawToVisual as clean text without chords', () => {
    const tabLine = 'e|--0h2--2p0--[7]--12/14--|';
    const visual = rawToVisual(tabLine);
    expect(visual.cleanText).toBe(tabLine);
    expect(Object.keys(visual.chords)).toHaveLength(0);
  });

  it('preserves section headers like [Intro] in cleanText rather than chords', () => {
    const line = '[Intro]';
    const rendered = renderSmartChordLine(line, 0);
    expect(rendered.chordLine).toBe('');
    expect(rendered.lyricsLine).toBe('[Intro]');
  });

  it('round-trips annotations and distinct chords at one visible lyric offset during edits', () => {
    const raw = '[C][G]Luz {{nota}} [A]vem';
    const visual = rawToVisual(raw);
    expect(visualToRaw(visual)).toBe(raw);
    visual.chords[0] = 'D';
    expect(visualToRaw(visual)).toBe('[C][D]Luz {{nota}} [A]vem');
    expect(visualToRaw(rawToVisual('[C]Luz {{nota}} [G]vem'))).toBe('[C]Luz {{nota}} [G]vem');
  });

  it('edits a naked bar chord around inline annotations without deleting source text', () => {
    expect(updateBarProgressionChord('| C{{nota}}7 | Am |', 0, 'D')).toBe('| D{{nota}}7 | Am |');
    expect(updateBarProgressionChord('| C{{nota}}7 | Am |', 1, 'Bm')).toBe('| C{{nota}}7 | Bm |');
    expect(updateBarProgressionChord('| C {{S\u00f3 viol\u00e3o}} | Am |', 0, 'D')).toBe('| D {{S\u00f3 viol\u00e3o}} | Am |');
    expect(updateBarProgressionChord('||: C | Am :|| 2x', 0, 'D')).toBe('||: D | Am :|| 2x');
    expect(updateBarProgressionChord('| C(add9)/E | Am |', 0, 'D7/F#')).toBe('| D7/F# | Am |');
    expect(updateBarProgressionChord('| C{{nota}}/E G | Am |', 0, 'D')).toBe('| D{{nota}}/E G | Am |');
    expect(updateBarProgressionChord('| C | (Am) |', 1, 'Bm')).toBe('| C | (Bm) |');
    expect(updateBarProgressionChord('[| C7 | Am |]', 0, 'D')).toBe('[| D | Am |]');
    expect(updateBarProgressionChord('| C | Am |', -1, 'D')).toBe('| C | Am |');
    expect(updateBarProgressionChord('| C | Am |', Number.NaN, 'D')).toBe('| C | Am |');
    expect(updateBarProgressionChord('| C{{unclosed G | Am |', 0, 'D')).toBe('| C{{unclosed G | Am |');
    expect(parseBarProgressionLine('| C{{unclosed G | Am |').map(token => token.value).join('')).toBe('| C{{unclosed G | Am |');
    expect(parseBarProgressionLine('| {{[G]nota}} C |').filter(token => token.type === 'chord').map(token => token.value)).toEqual(['C']);
    const exact = '||:  C(add9)/E {{^intro}}  | (Am)  :|| 2x  ';
    const exactEdited = updateBarProgressionChord(exact, 0, 'D7/F#');
    expect(exactEdited).toBe('||:  D7/F# {{^intro}}  | (Am)  :|| 2x  ');
    expect(exactEdited.slice(0, exact.indexOf('C(add9)/E'))).toBe(exact.slice(0, exact.indexOf('C(add9)/E')));
    expect(exactEdited.slice(exactEdited.indexOf(' {{^intro}}'))).toBe(exact.slice(exact.indexOf(' {{^intro}}')));
    expect(updateBarProgressionChord('| C{{nota}} G | Am |', 0, 'D')).toBe('| D{{nota}} G | Am |');
    expect(updateBarProgressionChord('| C {{[G]nota}} | Am |', 1, 'D')).toBe('| C {{[G]nota}} | D |');
  });
});

describe('tablet alternative notation compatibility', () => {
  it('transposes alternatives in semantic lyric and progression tokens', () => {
    expect(transposeChord('Am(G)', 1)).toBe('A#m(G#)');
    expect(transposeSmartChord('[||: C | Am(G) | C(add9)/E :|| 2x]', 1)).toBe('[||: C# | A#m(G#) | C#(add9)/F :|| 2x]');
    expect(parseSmartChord('[Am(G)]letra')[0].segments[0].chord).toBe('Am(G)');
  });
});

it('keeps alternative notation strict and restores original source at zero', () => {
  for (const text of ['Am(cresce marcando)', 'Am(Dedilhado)', 'Am(G)(C)', 'Am()', '(cresce marcando)', 'Baixo', 'Dedilhado']) {
    expect(isMusicalChord(text)).toBe(false);
    expect(transposeChord(text, 1)).toBe(text);
  }
  const source = '[C]Amanhece [Am(G)]em luz de[C(add9)/E] ensaio';
  expect(transposeSmartChord(source, 1)).toBe('[C#]Amanhece [A#m(G#)]em luz de[C#(add9)/F] ensaio');
  expect(transposeSmartChord(source, 0)).toBe(source);
  expect(transposeChord('A#m(G#)', -1)).toBe('Am(G)');
});

it('treats the Brazilian 7M and 7+ as major sevenths, keeping the written form when transposing', () => {
  const written = ['C7M', 'C7M(9)', 'C7M/E', 'Cm7M', 'Cm(7M)', 'C7M(#11)', 'C7+', 'Cm7+'];
  const plusTwo = ['D7M', 'D7M(9)', 'D7M/F#', 'Dm7M', 'Dm(7M)', 'D7M(#11)', 'D7+', 'Dm7+'];
  written.forEach((chord, index) => {
    expect(isMusicalChord(chord), chord).toBe(true);
    expect(transposeChord(chord, 2), chord).toBe(plusTwo[index]);
    expect(transposeChord(chord, 0), chord).toBe(chord);
  });
  expect(transposeSmartChord('[C7M]Luz [Cm(7M)]sobre [C7+]nós', 2)).toBe('[D7M]Luz [Dm(7M)]sobre [D7+]nós');
});

it('does not hang on a very long token that looks like a chord', () => {
  const started = Date.now();
  expect(isMusicalChord('A' + '1'.repeat(40) + 'x')).toBe(false);
  expect(Date.now() - started).toBeLessThan(200);
});

it('spells transposed chords with flats when asked, and keeps sharps by default', () => {
  expect(transposeChord('A', 1)).toBe('A#');
  expect(transposeChord('A', 1, true)).toBe('Bb');
  expect(transposeChord('F#m7/C#', 3, true)).toBe('Am7/E');
  expect(transposeChord('Cm7/G', 1, true)).toBe('Dbm7/Ab');
  expect(transposeChord('C7M(#11)', 3, true)).toBe('Eb7M(#11)');
  expect(transposeSmartChord('[A]Luz [D]sobre', 1, true)).toBe('[Bb]Luz [Eb]sobre');
  expect(transposeSmartChord('[A]Luz [D]sobre', 1)).toBe('[A#]Luz [D#]sobre');
});

it('moves the enharmonic roots Cb, Fb, E# and B# instead of leaving them untouched', () => {
  expect(transposeChord('Cb', 2)).toBe('C#');
  expect(transposeChord('Fbmaj7', 1)).toBe('Fmaj7');
  expect(transposeChord('E#m7', 2)).toBe('Gm7');
  expect(transposeChord('B#/D', 1)).toBe('C#/D#');
  expect(transposeNote('Cb', 1)).toBe('C');
  expect(transposeChord('Cb', 0)).toBe('Cb');
  expect(transposeSmartChord('[Cb]Luz [E#m]sobre', 2)).toBe('[C#]Luz [Gm]sobre');
});
