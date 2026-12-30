import type { Page } from '@playwright/test';

/** Lines with the cases that used to go wrong: a chord inside a word, long chords, a chord after the last syllable, chords on every syllable. */
export const OVERLAP_LINES = [
  'Tu és [G7M]sal[D]vador de [Em7]todo coração e [C9]Rei ![C7M]',
  'Ma[F#m7(b5)/A]ra[G#m7(b5)/B]vi[C#m7(b5)/E]lha[F#m7(b5)/A]',
  '[C]A[G]le[Am]lu[F]ia a[Dm7]le[G7(b13)]lu[C7M(9)]ia',
  'Senhor [Am7]Jesus[D/F#] [G7M]Rei[F#m7(b5)/A]',
  '[F#m7(b5)/A]Eu [G#m7(b5)/B]sou [C#m7(b5)/E]teu [F#m7(b5)/A]Rei [Bbm7(b5)/Ab]meu [Ebm7/Gb]Deus',
  'Santo é o [Bbm7(b5)/Ab]Se[Ebm7/Gb]nhor, [Abmaj7(#11)]Rei do [Dbm7(b5)/Fb]universo todo [Gb7M]',
];
export const OVERLAP_CONTENT = `[Verso]\n${OVERLAP_LINES.join('\n')}\n\n[Refrão]\n${OVERLAP_LINES.slice().reverse().join('\n')}`;

/**
 * Measures every chord line under `rootSelector`: two chords on a row never touch, a word is never split (its lyric
 * cells touch each other) and, when `edge` is set (a sheet that cannot scroll sideways), nothing is drawn past the root's
 * right edge and no chord is alone on a row without lyric.
 */
export async function measureChordOverlap(page: Page, rootSelector: string, edge: boolean) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(({ rootSelector, edge }) => {
    const root = document.querySelector<HTMLElement>(rootSelector)!;
    const rootRight = root.getBoundingClientRect().right;
    const problems: string[] = [];
    let chords = 0;
    root.querySelectorAll<HTMLElement>('[data-chord-line]').forEach((line, lineIndex) => {
      const tiers = [...line.querySelectorAll<HTMLElement>('[data-chord-tier]')]
        .map(el => ({ el, rect: el.getBoundingClientRect(), text: (el.textContent ?? '').trim() }))
        .filter(tier => tier.rect.width > 0);
      chords += tiers.length;
      // A chord and the next one on the same row of the line (wrapped rows have different tops).
      const rows = new Map<number, typeof tiers>();
      for (const tier of tiers) {
        const row = [...rows.keys()].find(top => Math.abs(top - tier.rect.top) < 3) ?? tier.rect.top;
        rows.set(row, [...(rows.get(row) ?? []), tier]);
      }
      for (const row of rows.values()) {
        row.sort((a, b) => a.rect.left - b.rect.left);
        for (let i = 1; i < row.length; i++) {
          const gap = row[i].rect.left - row[i - 1].rect.right;
          if (gap < 1) problems.push(`line ${lineIndex}: "${row[i - 1].text}" and "${row[i].text}" overlap or touch (gap ${gap.toFixed(1)}px)`);
        }
      }
      if (edge) {
        for (const tier of tiers) {
          if (tier.rect.right > rootRight + 0.5) problems.push(`line ${lineIndex}: "${tier.text}" is drawn ${(tier.rect.right - rootRight).toFixed(1)}px past the sheet`);
        }
        // A chord is never alone on a row: some lyric of the line sits on the same row (it wraps with its word).
        const lyricTops = [...line.querySelectorAll<HTMLElement>('[data-chord-text]')].filter(el => (el.textContent ?? '').replace(/\u200B/g, '').trim() !== '').map(el => el.getBoundingClientRect().top);
        for (const tier of tiers) {
          const cellTop = (tier.el.closest('[data-chord-cell]') as HTMLElement).getBoundingClientRect().top;
          if (!lyricTops.some(top => Math.abs(top - cellTop) < 3)) problems.push(`line ${lineIndex}: "${tier.text}" is alone on a row, without lyric`);
        }
      }
      // A word is never split: the lyric cells of one word touch each other.
      line.querySelectorAll<HTMLElement>('[data-chord-word]').forEach(word => {
        const cells = [...word.querySelectorAll<HTMLElement>('[data-chord-text]')];
        for (let i = 1; i < cells.length; i++) {
          const jump = cells[i].getBoundingClientRect().left - cells[i - 1].getBoundingClientRect().right;
          if (Math.abs(jump) > 0.6) problems.push(`line ${lineIndex}: a word is split by ${jump.toFixed(1)}px near "${cells[i].textContent}"`);
        }
      });
    });
    return { chords, problems };
  }, { rootSelector, edge });
}
