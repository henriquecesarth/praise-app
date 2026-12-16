import { describe, it, expect } from 'vitest';
import {
  isMusicalChord,
  transposeChordSafe,
  normalizeChordText,
  isChordLine,
} from './smart_chord_normalizer';

describe('Smart Chord Normalizer & Chord Grammar Test Suite', () => {
  describe('1. Musical Chord Grammar & Non-Chord Word Rejection', () => {
    it('accepts valid roots and standard extensions', () => {
      expect(isMusicalChord('A')).toBe(true);
      expect(isMusicalChord('A9')).toBe(true);
      expect(isMusicalChord('A7M')).toBe(true);
      expect(isMusicalChord('A7M/9')).toBe(true);
      expect(isMusicalChord('D9')).toBe(true);
      expect(isMusicalChord('F#m')).toBe(true);
      expect(isMusicalChord('E9')).toBe(true);
      expect(isMusicalChord('C#m7')).toBe(true);
      expect(isMusicalChord('Bb')).toBe(true);
      expect(isMusicalChord('Cm7(5-)')).toBe(true);
      expect(isMusicalChord('Gadd9')).toBe(true);
      expect(isMusicalChord('Dsus4')).toBe(true);
      expect(isMusicalChord('Bdim')).toBe(true);
      expect(isMusicalChord('Caug')).toBe(true);
      expect(isMusicalChord('E7(#9)')).toBe(true);
      expect(isMusicalChord('C6/9')).toBe(true);
    });

    it('accepts slash chords with bass notes or numeric extensions', () => {
      expect(isMusicalChord('D/F#')).toBe(true);
      expect(isMusicalChord('C/E')).toBe(true);
      expect(isMusicalChord('Am7/G')).toBe(true);
      expect(isMusicalChord('G/B')).toBe(true);
      expect(isMusicalChord('A7/9')).toBe(true);
    });

    it('rejects common descriptive words starting with A-G as chords', () => {
      expect(isMusicalChord('Baixo')).toBe(false);
      expect(isMusicalChord('Bateria')).toBe(false);
      expect(isMusicalChord('Corte')).toBe(false);
      expect(isMusicalChord('Dedilhado')).toBe(false);
      expect(isMusicalChord('Fim')).toBe(false);
      expect(isMusicalChord('Gesto')).toBe(false);
      expect(isMusicalChord('Amor')).toBe(false);
      expect(isMusicalChord('Dia')).toBe(false);
      expect(isMusicalChord('Ele')).toBe(false);
      expect(isMusicalChord('Graça')).toBe(false);
      expect(isMusicalChord('Como')).toBe(false);
      expect(isMusicalChord('Bem')).toBe(false);
      expect(isMusicalChord('Fala')).toBe(false);
      expect(isMusicalChord('marca/corte')).toBe(false);
      expect(isMusicalChord('violão/pad')).toBe(false);
      expect(isMusicalChord('(marca/corte)')).toBe(false);
    });
  });

  it('recognizes alternatives and projects the exact tablet chord row', () => {
    expect(isMusicalChord('Am(G)')).toBe(true);
    expect(isMusicalChord('Am (G)')).toBe(true);
    expect(isMusicalChord('(G)')).toBe(true);
    expect(isMusicalChord('(Am)')).toBe(true);
    expect(isMusicalChord('C(add9)/E')).toBe(true);
    expect(transposeChordSafe('Am(G)', 1)).toBe('A#m(G#)');
    expect(transposeChordSafe('Am (G)', 1)).toBe('A#m (G#)');
    expect(transposeChordSafe('(G)', 2)).toBe('(A)');
    const source = 'C        Am(G)    C(add9)/E\nAmanhece em luz de ensaio';
    const draft = normalizeChordText(source);
    expect(draft.content).toBe('[C]Amanhece [Am(G)]em luz [C(add9)/E]de ensaio');
    expect(draft.original_text).toBe(source);

    const source2 = 'C        Am (G)    (G)\nAmanhece em luz de ensaio';
    const draft2 = normalizeChordText(source2);
    expect(draft2.content).toBe('[C]Amanhece [Am]em [(G)]luz de [(G)]ensaio');
  });

  it('keeps the full source while normalizing only recognized musical structure', () => {
    const source = ['QA M20 - Original sheet', 'C        Am(G)    C(add9)/E',
      'Amanhece em luz de ensaio', '||: C | Am(G) | C(add9)/E :|| 2x',
      'B\u266dmaj7        F\u266fm E\u266e', '{{^Entrada: baixo}}',
      '{{Din\u00e2mica: suave}}', 'e|--0--2--|', 'B|--1--3--|', 'G|--0--2--|'].join('\n');
    const expected = source.replace('C        Am(G)    C(add9)/E\nAmanhece em luz de ensaio',
      '[C]Amanhece [Am(G)]em luz [C(add9)/E]de ensaio')
      .replace('||: C | Am(G) | C(add9)/E :|| 2x', '[||: C | Am(G) | C(add9)/E :|| 2x]');
    const draft = normalizeChordText(source);
    expect(draft.content).toBe(expected);
    expect(draft.original_text).toBe(source);
    expect(transposeChordSafe('A#m(G#)', -1)).toBe('Am(G)');
    expect(transposeChordSafe('Am(G)', 0)).toBe('Am(G)');
    expect(transposeChordSafe('C(add9)/E', 1)).toBe('C#(add9)/F');
    for (const text of ['(cresce marcando)', 'Am(cresce marcando)', 'Am(Dedilhado)',
      'Am(G)(C)', 'Am()', 'Baixo', 'Dedilhado', 'e|--0--2--|']) {
      expect(isMusicalChord(text)).toBe(false);
      expect(transposeChordSafe(text, 1)).toBe(text);
    }
  });

  describe('2. Transposition Safety Suite', () => {
    it('transposes valid chords correctly', () => {
      expect(transposeChordSafe('A', 2)).toBe('B');
      expect(transposeChordSafe('A9', 2)).toBe('B9');
      expect(transposeChordSafe('A7M/9', 2)).toBe('B7M/9');
      expect(transposeChordSafe('D/F#', 2)).toBe('E/G#');
      expect(transposeChordSafe('C#m7', 1)).toBe('Dm7');
    });

    it('transposes bracketed bar progressions safely preserving barlines and repeat markers', () => {
      expect(transposeChordSafe('||: A | A7M | D | % :||', 2)).toBe('||: B | B7M | E | % :||');
      expect(transposeChordSafe('| A9 | D9 |', 2)).toBe('| B9 | E9 |');
      expect(transposeChordSafe('| | | |', 2)).toBe('| | | |');
      expect(transposeChordSafe('||', 2)).toBe('||');
    });

    it('PREVENTS transposition bug on descriptive words and annotations', () => {
      // Must not transpose Baixo to Caixo
      expect(transposeChordSafe('Baixo', 1)).toBe('Baixo');
      // Must not transpose Corte to C#orte
      expect(transposeChordSafe('Corte', 1)).toBe('Corte');
      // Must not transpose Dedilhado to D#edilhado
      expect(transposeChordSafe('Dedilhado', 1)).toBe('Dedilhado');
      // Must not transpose Fim to F#im
      expect(transposeChordSafe('Fim', 1)).toBe('Fim');
      expect(transposeChordSafe('marca/corte', 2)).toBe('marca/corte');
      expect(transposeChordSafe('violão/pad', 2)).toBe('violão/pad');
    });
  });

  describe('3. Plain-Text Normalization (Chords over Lyrics)', () => {
    it('correctly projects chords above lyrics into inline bracket format', () => {
      const input = 'G            D/F#        Em\nGraças Te dou pelo Teu amor';
      const draft = normalizeChordText(input);

      expect(draft.source_type).toBe('text');
      expect(draft.content).toBe('[G]Graças Te [D/F#]dou pelo Teu a[Em]mor');
      expect(draft.original_key).toBe('G');
    });

    it('preserves already bracketed chord sheets', () => {
      const input = '[G]Graças Te dou [D/F#]pelo Teu amor\nE pela Tua [Em]paz que excede todo entendimento';
      const draft = normalizeChordText(input);

      expect(draft.content).toContain('[G]Graças Te dou [D/F#]pelo Teu amor');
      expect(draft.original_key).toBe('G');
    });

    it('preserves instrumental progressions and repeat markers', () => {
      const input = 'Intro:\n||: A9 | A7M/9 | D9 | % :||';
      const draft = normalizeChordText(input);

      expect(draft.content).toContain('[Intro]');
      expect(draft.content).toContain('[||: A9 | A7M/9 | D9 | % :||]');
    });

    it('keeps a bar progression separate from a following unrecognized chord line', () => {
      const input = [
        'Titulo: QA M20',
        'C        Am(G)    C(add9)/E',
        'Amanhece em luz de ensaio',
        '||: C | Am(G) | C(add9)/E :|| 2x',
        'B♭maj7        F♯m',
      ].join('\n');
      const draft = normalizeChordText(input);

      expect(draft.content).toContain('[||: C | Am(G) | C(add9)/E :|| 2x]');
      expect(draft.content).toContain('B♭maj7        F♯m');
      expect(draft.content).not.toContain('B♭ma[C]j7');
    });

    it('preserves notation, instructions and tablature next to chord lines', () => {
      const lines = ['B\u266dmaj7 F\u266fm E\u266e', '{{^Entrada: baixo}}', '{{Dinamica: suave}}', 'e|--0--2--|', 'B|--1--3--|', 'G|--0--2--|'];
      for (const line of lines) {
        expect(normalizeChordText('C G\n' + line).content.split('\n')).toContain(line);
      }
      const input = ['C        Am(G)    C(add9)/E', 'Amanhece em luz de ensaio', '||: C | Am(G) | C(add9)/E :|| 2x', 'A7M/9', ...lines].join('\n');
      const content = normalizeChordText(input).content;
      for (const token of ['Am(G)', 'C(add9)/E', 'A7M/9', ...lines]) expect(content).toContain(token);
      expect(content).toContain('[||: C | Am(G) | C(add9)/E :|| 2x]');
      expect(content).not.toContain('G|--0--2--|o');
    });

    it('preserves parenthetical performance annotations without bracket corruption', () => {
      const input = '(violão/pad)\nA9           A7M/9\nGraças Te dou';
      const draft = normalizeChordText(input);

      expect(draft.content).toContain('(violão/pad)');
      expect(draft.content).not.toContain('[(violão/pad)]');
      expect(draft.content).toContain('[A9]Graças Te dou[A7M/9]');
    });

    it('extracts metadata headers when present', () => {
      const input = 'Título: Certeza (Canção de Jó)\nArtista: Héber Bragança\nTom: A\n\nA9          D9\nNo meu coração';
      const draft = normalizeChordText(input);

      expect(draft.title).toBe('Certeza (Canção de Jó)');
      expect(draft.artist_name).toBe('Héber Bragança');
      expect(draft.original_key).toBe('A');
    });

    it('surfaces MISSING_ORIGINAL_KEY warning when no key or valid chords exist', () => {
      const input = 'Apenas texto de uma letra sem cifras aqui';
      const draft = normalizeChordText(input);

      expect(draft.warnings.some(w => w.code === 'MISSING_ORIGINAL_KEY')).toBe(true);
    });
  });

  describe('4. Annotation-Aware Chord Line Classification (M20-R4-02)', () => {
    it('classifies chord lines containing multi-word parenthesized annotations as chord lines', () => {
      expect(isChordLine('A9 (cresce marcando) D9')).toBe(true);
      expect(isChordLine('A9 (violão solo) D9')).toBe(true);
      expect(isChordLine('A9 (marca/corte) D9')).toBe(true);
      expect(isChordLine('A9 (parada geral) D9')).toBe(true);
      expect(isChordLine('A9 (cresce marcando) D9 (corte)')).toBe(true);
      expect(isChordLine('A9 (violão solo)')).toBe(true);
      expect(isChordLine('A7M/9 (cresce marcando) D/F#')).toBe(true);
      expect(isChordLine('Cm7(5-) (violão solo) F#m7(b5)')).toBe(true);
    });

    it('rejects ordinary lyric lines containing parenthesized phrases', () => {
      expect(isChordLine('Eu canto (com alegria) nesta manhã')).toBe(false);
      expect(isChordLine('(todos cantando)')).toBe(false);
      expect(isChordLine('A promessa (que espero) permanece')).toBe(false);
    });

    it('handles incomplete or malformed parentheses safely without silent crash', () => {
      expect(isChordLine('A9 (cresce marcando D9')).toBe(false);
    });

    it('keeps annotations at the start of the syllable under their column and chords past the lyric at their column', () => {
      for (const annotation of ['(cresce marcando)', '(viol\u00e3o solo)']) {
        const chordLine = 'A9          ' + annotation.padEnd(26) + 'D9';
        const lyric = 'Eu sei que tudo vais fazer';
        // Column 12 is inside "tudo" (starts at 11), so the annotation goes before the word.
        const expected = '[A9]' + lyric.slice(0, 11) + annotation + lyric.slice(11) + ' '.repeat(38 - lyric.length) + '[D9]';
        expect(normalizeChordText(chordLine + '\n' + lyric).content).toBe(expected);
      }
    });

    it('preserves multi-word annotations on chord-over-lyric lines during plain text import', () => {
      const input = 'A9          (cresce marcando)          D9\nEu sei que tudo vais fazer';
      const draft = normalizeChordText(input);
      expect(draft.content).toContain('[A9]');
      expect(draft.content).toContain('[D9]');
    });
  });

  describe('chords written like the reader accepts them', () => {
    it('recognises the symbols the web and Flutter readers already accept', () => {
      for (const chord of ['C°', 'Cø', 'Cm(maj7)', 'Cm(7M)', 'C7M(#11)', 'C7M/E', 'C7(4)', 'C7/4(9)', 'C7(b11)', 'Cmaj7(#13)', 'C7M(9)', 'Cm7M']) {
        expect(isMusicalChord(chord), chord).toBe(true);
      }
      for (const text of ['Baixo', 'Fim', 'C/2', 'C△']) {
        expect(isMusicalChord(text), text).toBe(false);
      }
    });

    it('brackets those chords when a chord line is projected onto the lyrics', () => {
      const draft = normalizeChordText('Cø    Cm(7M)   G7(4)\nAmor que me alcançou ainda hoje');
      expect(draft.content).toContain('[Cø]');
      expect(draft.content).toContain('[Cm(7M)]');
      expect(draft.warnings.filter(w => w.code === 'UNKNOWN_CHORD_TOKEN')).toEqual([]);
    });

    it('warns about an unknown symbol in a chord line instead of leaving it silently unbracketed', () => {
      const draft = normalizeChordText('C   C△   G\nLetra de teste para o aviso');
      const warning = draft.warnings.find(w => w.code === 'UNKNOWN_CHORD_TOKEN');
      expect(warning?.message).toContain('"C△"');
      expect(warning?.line).toBe(1);
      expect(draft.content).toContain('C△');
    });

    it('does not warn about repeat marks, silence, section names or annotations', () => {
      const draft = normalizeChordText('Intro: C   G   Am   (2x)   N.C.   x2\nLetra de teste');
      expect(draft.warnings.filter(w => w.code === 'UNKNOWN_CHORD_TOKEN')).toEqual([]);
    });
  });

  describe('hostile input', () => {
    it('does not hang on a very long token that looks like a chord', () => {
      const started = Date.now();
      expect(isMusicalChord('A' + '1'.repeat(40) + 'x')).toBe(false);
      expect(Date.now() - started).toBeLessThan(200);
    });

    it('does not warn about separators between chords', () => {
      const result = normalizeChordText('C - G - Am');
      expect(result.warnings.filter(w => w.code === 'UNKNOWN_CHORD_TOKEN')).toEqual([]);
    });
  });

  describe('Brazilian 7M and 7+', () => {
    it('recognises them and keeps the written form when transposing', () => {
      const written = ['C7M', 'C7M(9)', 'C7M/E', 'Cm7M', 'Cm(7M)', 'C7M(#11)', 'C7+', 'Cm7+'];
      const plusTwo = ['D7M', 'D7M(9)', 'D7M/F#', 'Dm7M', 'Dm(7M)', 'D7M(#11)', 'D7+', 'Dm7+'];
      written.forEach((chord, index) => {
        expect(isMusicalChord(chord), chord).toBe(true);
        expect(transposeChordSafe(chord, 2), chord).toBe(plusTwo[index]);
        expect(transposeChordSafe(chord, 0), chord).toBe(chord);
      });
    });
  });

  describe('enharmonic roots', () => {
    it('moves Cb, Fb, E# and B# instead of leaving them untouched', () => {
      expect(transposeChordSafe('Cb', 2)).toBe('C#');
      expect(transposeChordSafe('Fbmaj7', 1)).toBe('Fmaj7');
      expect(transposeChordSafe('E#m7', 2)).toBe('Gm7');
      expect(transposeChordSafe('B#/D', 1)).toBe('C#/D#');
    });
  });

  describe('chords above the lyric land on the start of their syllable', () => {
    it('moves a chord written over the middle of a syllable to the start of that syllable', () => {
      // "Santo Senhor" = San-to Se-nhor, syllables starting at 0, 3, 6 and 8.
      // Column 7 is inside "Se" and column 9 is inside "nhor".
      expect(normalizeChordText('G      D\nSanto Senhor').content).toBe('[G]Santo [D]Senhor');
      expect(normalizeChordText('G        D\nSanto Senhor').content).toBe('[G]Santo Se[D]nhor');
    });

    it('keeps two chords written over the same syllable in their original order', () => {
      expect(normalizeChordText('G D\nSanto Senhor').content).toBe('[G][D]Santo Senhor');
    });

    it('sends a chord written over a space to the next syllable', () => {
      // Column 4 is a space after "Amo"; "Jesus" starts at column 5.
      expect(normalizeChordText('C   G\nAmo  Jesus').content).toBe('[C]Amo  [G]Jesus');
    });

    it('keeps the column for chords past the end of the lyric', () => {
      const chordLine = 'C' + ' '.repeat(19) + 'G';
      expect(normalizeChordText(chordLine + '\nAmo').content).toBe('[C]Amo' + ' '.repeat(17) + '[G]');
    });

    it('keeps the column on a lyric line with no letters to syllabify', () => {
      expect(normalizeChordText('C   G\n1 2 3').content).toBe('[C]1 2 [G]3');
    });

    it('stays fast on a very long line (syllables are computed once per lyric line)', () => {
      // 12000 chords over a 50000-character lyric used to take about 90 s.
      const chordLine = 'C '.repeat(12000).trimEnd();
      const lyric = 'amor '.repeat(10000).trimEnd();
      const started = Date.now();
      const draft = normalizeChordText(chordLine + '\n' + lyric);
      expect(Date.now() - started).toBeLessThan(5000);
      expect((draft.content.match(/\[C\]/g) ?? []).length).toBe(12000);
    });

    it('does not split an already bracketed sheet', () => {
      const input = '[G]Santo Se[D]nhor\n[C]Digno [G]é';
      expect(normalizeChordText(input).content).toBe(input);
    });
  });
});
