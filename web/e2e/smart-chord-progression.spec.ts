import { expect, test, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import { openAa } from './chord-screens';

// Progression lines (Intro:, Inter:, Solo:, Final:) are as large as the rest of the sheet: the label and the bars like the
// lyric, the chords like the chords over the lyric, all following A− / A+; on a phone they break before a bar line, never
// inside a measure such as "G7M (D)", and never need a horizontal scroll. Synthetic data and a mocked API.
const chord = {
  id: 'pg-1', title: 'Progressões', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16',
  content: '[Intro]\nIntro: [| G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 |]\n\n[Verso]\nTu és [G7M]sal[D]vador de [Em7]todo coração\n\nInter: [| Am7 | D | G7M (D) | Em7 |]\nSolo: [| C9 | G7M (D) | Am7 | D |]\nFinal: [| G7M (D) |]',
};

async function open(page: Page, info: { project: { use: { colorScheme?: string | null } } }, size: { width: number; height: number }, editor = false) {
  await page.setViewportSize(size);
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) }));
  await page.goto('/cifras');
  await page.getByText(chord.title).first().click();
  if (editor) await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
}
async function fontToMax(page: Page) {
  await openAa(page);
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Aumentar tamanho da fonte' }).click();
  await page.keyboard.press('Escape');
}

const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
for (const size of SIZES) {
  test(`reader ${size.width}: progression label/bars like the lyric, chords like the chords over it, at 100% and max, no cut measures, no horizontal scroll`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await open(page, info, size);
    for (const level of ['100%', 'máximo']) {
      if (level === 'máximo') await fontToMax(page);
      const m = await page.evaluate(() => {
        const px = (el: Element, prop: 'fontSize' | 'fontWeight' | 'color') => getComputedStyle(el)[prop];
        const lyric = document.querySelector('[data-testid="reading-lines"] .cs-lyric')!;
        const overLyric = document.querySelector('[data-testid="reading-lines"] .cs-tier .cs-chord')!;
        const lines = [...document.querySelectorAll('[data-testid="reading-lines"] [data-musical-progression]')].filter(el => el.querySelector('.cs-meas'));
        const rows = lines.map(line => {
          const chordEl = line.querySelector('[data-bar-chord-idx]')!;
          const bar = [...line.querySelectorAll('.cs-meas > span')].find(s => s.textContent === '|')!;
          const label = line.querySelector('.cs-meas')!.firstElementChild!;
          const measures = [...line.querySelectorAll('.cs-meas')].map(meas => {
            const mids = [...meas.children].filter(c => c.getBoundingClientRect().width > 0).map(c => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; });
            return mids.every(mid => Math.abs(mid - mids[0]) < 9) ? 1 : 2;
          });
          const buttons = [...line.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().top));
          const distinct = [...new Set(buttons)].sort((a, b) => a - b);
          return {
            labelSize: px(label, 'fontSize'), barSize: px(bar, 'fontSize'), barColor: px(bar, 'color'), barWeight: Number(px(bar, 'fontWeight')),
            chordSize: px(chordEl.querySelector('[data-chord-display]') ?? chordEl, 'fontSize'), chordWeight: px(chordEl.querySelector('[data-chord-display]') ?? chordEl, 'fontWeight'), chordColor: px(chordEl.querySelector('[data-chord-display]') ?? chordEl, 'color'),
            rowsOfMeasure: measures, step: distinct.length > 1 ? distinct[1] - distinct[0] : 0,
          };
        });
        return {
          lyricSize: px(lyric, 'fontSize'), chordOverSize: px(overLyric, 'fontSize'), chordOverWeight: px(overLyric, 'fontWeight'), chordOverColor: px(overLyric, 'color'),
          rows, wide: { scroll: document.documentElement.scrollWidth, inner: window.innerWidth },
        };
      });
      expect(m.rows.length, `progression lines at ${level}`).toBeGreaterThanOrEqual(4);
      for (const row of m.rows) {
        expect(row.labelSize, `label size at ${level}`).toBe(m.lyricSize);
        expect(row.barSize, `bar size at ${level}`).toBe(m.lyricSize);
        expect(row.chordSize, `chord size at ${level}`).toBe(m.chordOverSize);
        expect(row.chordWeight).toBe(m.chordOverWeight);
        expect(row.chordColor).toBe(m.chordOverColor);
        expect(row.barColor).not.toBe(m.chordOverColor);
        expect(row.barWeight).toBeLessThanOrEqual(500);
        for (const rowsOfMeasure of row.rowsOfMeasure) expect(rowsOfMeasure, 'a measure never breaks across rows').toBe(1);
        if (row.step) expect(row.step, 'normal spacing between wrapped rows').toBeLessThanOrEqual(Math.round(parseFloat(m.lyricSize) * 1.8) + 8);
      }
      expect(m.wide.scroll).toBeLessThanOrEqual(m.wide.inner);
    }
    // Full screen is the same sheet: same sizes.
    await page.getByTestId('reader-fullscreen-toggle').click();
    await expect(page.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-reader-fullscreen', 'true');
    const fs = await page.evaluate(() => {
      const lyric = getComputedStyle(document.querySelector('[data-testid="reading-lines"] .cs-lyric')!).fontSize;
      const chordOver = getComputedStyle(document.querySelector('[data-testid="reading-lines"] .cs-tier .cs-chord')!).fontSize;
      const chord = document.querySelector('[data-testid="reading-lines"] [data-musical-progression] [data-bar-chord-idx]')!;
      const label = document.querySelector('[data-testid="reading-lines"] [data-musical-progression] .cs-meas')!.firstElementChild!;
      return { lyric, chordOver, chord: getComputedStyle(chord).fontSize, label: getComputedStyle(label).fontSize };
    });
    expect(fs.label).toBe(fs.lyric);
    expect(fs.chord).toBe(fs.chordOver);
  });

  test(`editor ${size.width}: progression sized like the sheet, measures never cut, no horizontal scroll`, async ({ page }, info) => {
    await open(page, info, size, true);
    const m = await page.evaluate(() => {
      const editor = document.querySelector('[data-testid="visual-editor"]')!;
      const size = (el: Element) => getComputedStyle(el).fontSize;
      const lyric = editor.querySelector('.sc-ve-line .cs-lyric, .sc-ve-line [data-chord-text]')!;
      const over = editor.querySelector('.sc-ve-line .cs-tier .cs-chord')!;
      const groups = [...editor.querySelectorAll('.sc-ve-bars')];
      return {
        lyric: size(lyric), over: size(over),
        bars: groups.map(group => ({
          text: size(group), chord: size(group.querySelector('.sc-ve-bars__chord')!),
          cut: [...group.querySelectorAll('.sc-ve-bars__meas')].map(meas => { const mids = [...meas.children].map(c => { const r = c.getBoundingClientRect(); return r.top + r.height / 2; }); return mids.every(mid => Math.abs(mid - mids[0]) < 9) ? 1 : 2; }),
        })),
        wide: { scroll: document.documentElement.scrollWidth, inner: window.innerWidth },
      };
    });
    expect(m.bars.length).toBeGreaterThanOrEqual(4);
    for (const bars of m.bars) {
      expect(bars.text).toBe(m.lyric);
      expect(bars.chord).toBe(m.over);
      for (const rows of bars.cut) expect(rows).toBe(1);
    }
    expect(m.wide.scroll).toBeLessThanOrEqual(m.wide.inner);
  });
}
