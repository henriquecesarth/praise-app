import { expect, test, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import { clickMoreAction } from './chord-screens';

// The PDF sheet (the box html2pdf turns into the PDF): progression lines (Intro:, Inter:, Solo:, Final:) are text rows like the rest of
// the sheet: chords like the chords over the lyric, label and bars at the font size, normal spacing between wrapped rows and between
// lines, a measure such as "G7M (D)" never cut. The real PDF is also downloaded; with PDF_SHOT_DIR set it is kept there for rendering.
const PROG = 'Intro: [| G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 |]';
const verse = (n: number) => `[Verso ${n}]\nTu és [G7M]sal[D]vador de [Em7]todo coração e [C9]Rei ![C7M]\nSanto [Am7]Santo é o [D]Senhor, Rei do universo todo [C7M]`;
const TAIL = 'Inter: [| Am7 | D | G7M (D) | Em7 |]\nSolo: [| C9 | G7M (D) | Am7 | D |]\nFinal: [| G7M (D) |]';
const MEASURES = '| G7M (D) | D | Em7 | C9 ';
const ANCHORED = { id: 'pdf-anchored', title: 'Cifra com anotação na progressão', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16', content: `[Intro]\n${MEASURES.repeat(2)}{{^2x}} ${MEASURES.repeat(2)}|\n\n${verse(1)}` };
const SHORT = { id: 'pdf-short', title: 'Cifra curta com Intro', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16', content: `[Intro]\n${PROG}\n\n${verse(1)}\n\n${TAIL}` };
const LONG = { id: 'pdf-long', title: 'Cifra longa com Intro', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16', content: `[Intro]\n${PROG}\n\n${Array.from({ length: 22 }, (_, i) => `${verse(i + 1)}\n\n${i % 6 === 5 ? `${TAIL}\n` : ''}`).join('\n')}\n${TAIL}` };

async function openPdf(page: Page, info: { project: { use: { colorScheme?: string | null } } }, chord: typeof SHORT) {
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) }));
  await page.goto('/cifras');
  await page.getByText(chord.title).first().click();
  await expect(page.getByTestId('dedicated-chord-reader')).toBeVisible();
  await clickMoreAction(page, 'Exportar PDF');
  await page.waitForFunction(() => typeof (window as unknown as { html2pdf?: unknown }).html2pdf === 'function');
  await page.getByRole('button', { name: 'Gerar e visualizar PDF' }).click();
  await expect(page.getByRole('button', { name: 'Baixar PDF' })).toBeEnabled({ timeout: 90_000 });
}

test('PDF sheet: a progression with an anchored annotation keeps the room it needs on every wrapped row', async ({ page }, info) => {
  test.setTimeout(180_000);
  await openPdf(page, info, ANCHORED);
  const m = await page.evaluate(() => {
    const line = [...document.querySelectorAll('#printable-sheet-pdf [data-musical-progression][aria-label]')].find(el => el.querySelector('[data-notation-anchor]') && el.querySelector('.cs-meas'))!;
    const cs = getComputedStyle(line);
    const anchor = line.querySelector('[data-notation-anchor]')!.getBoundingClientRect();
    const tops = [...new Set([...line.querySelectorAll('.cs-meas')].map(meas => Math.round(meas.getBoundingClientRect().top)))].sort((a, b) => a - b);
    const rowBefore = tops.filter(top => top < anchor.top).pop();
    return { font: parseFloat(cs.fontSize), paddingTop: parseFloat(cs.paddingTop), rowGap: parseFloat(cs.rowGap), rows: tops.length, anchorTop: anchor.top, previousRowBottom: rowBefore === undefined ? null : rowBefore + parseFloat(cs.fontSize) * 1.4 };
  });
  expect(m.rows, 'the annotated Intro wraps').toBeGreaterThan(1);
  expect(m.paddingTop).toBeGreaterThan(4);
  expect(m.rowGap, 'anchored lines keep the room for the annotation').toBeGreaterThanOrEqual(m.font);
  if (m.previousRowBottom !== null) expect(m.anchorTop, 'the annotation does not draw over the row above').toBeGreaterThanOrEqual(m.previousRowBottom - 1);
});

for (const [name, chord] of [['short', SHORT], ['long', LONG]] as const) {
  test(`PDF sheet (${name}): progression lines have normal spacing, sizes like the sheet, and measures are not cut`, async ({ page }, info) => {
    test.setTimeout(180_000);
    await openPdf(page, info, chord);
    await page.evaluate(() => document.fonts.ready);
    const m = await page.evaluate(() => {
      const sheet = document.getElementById('printable-sheet-pdf')!;
      const font = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
      const lines = [...sheet.querySelectorAll('[data-musical-progression][aria-label]')].filter(el => el.querySelector('.cs-meas'));
      const mid = (el: Element) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
      return {
        width: sheet.getBoundingClientRect().width, scrollWidth: sheet.scrollWidth,
        count: lines.length,
        lines: lines.map(line => {
          const pdfFont = font(line);
          const chord = line.querySelector('[data-chord-display]') as Element | null;
          const label = line.querySelector('.cs-meas')!.firstElementChild!;
          const tops = [...new Set([...line.querySelectorAll('.cs-meas')].map(meas => Math.round(meas.getBoundingClientRect().top)))].sort((a, b) => a - b);
          const cut = [...line.querySelectorAll('.cs-meas')].some(meas => { const mids = [...meas.children].filter(c => c.getBoundingClientRect().width > 0).map(mid); return !mids.every(v => Math.abs(v - mids[0]) < pdfFont * 0.6); });
          const rect = line.getBoundingClientRect();
          return { pdfFont, label: font(label), chord: chord ? font(chord) : 0, wrappedRows: tops.length, rowStep: tops.length > 1 ? tops[1] - tops[0] : 0, cut, top: rect.top, bottom: rect.bottom, height: rect.height, paddingTop: parseFloat(getComputedStyle(line).paddingTop) };
        }),
      };
    });
    expect(m.count).toBeGreaterThanOrEqual(4);
    expect(m.scrollWidth).toBeLessThanOrEqual(Math.ceil(m.width) + 1);
    expect(m.lines.some(l => l.wrappedRows > 1), 'the Intro wraps onto more rows').toBe(true);
    let comparedPairs = 0;
    m.lines.forEach((line, i) => {
      expect(line.label, 'label at the sheet font size').toBe(line.pdfFont);
      expect(line.chord, 'chords like the chords over the lyric (0.9 of the font)').toBe(Math.round(line.pdfFont * 0.9));
      expect(line.cut, 'no measure cut across rows').toBe(false);
      expect(line.paddingTop, 'no chord-row gap above a progression line').toBeLessThanOrEqual(4);
      if (line.rowStep) expect(line.rowStep, 'wrapped rows are as close as paragraph lines').toBeLessThanOrEqual(line.pdfFont * 1.4 + line.pdfFont * 0.3);
      const next = m.lines[i + 1];
      // consecutive progression lines (Inter / Solo / Final) sit one line apart, not a chord row plus a gap
      if (next && next.top - line.bottom < 2 * line.pdfFont && next.top > line.bottom - 1) { comparedPairs++; expect(next.top - line.bottom, 'gap between progression lines').toBeLessThanOrEqual(line.pdfFont * 0.5); }
    });
    expect(comparedPairs, 'consecutive progression lines were compared').toBeGreaterThanOrEqual(2);
    // The real PDF comes out of the same sheet.
    await expect(page.getByTestId('pdf-page-count')).toContainText(/\d/);
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 90_000 }), page.getByRole('button', { name: 'Baixar PDF' }).click()]);
    const dir = process.env.PDF_SHOT_DIR;
    if (dir) await download.saveAs(`${dir}/${name}-${info.project.use.colorScheme ?? 'light'}.pdf`);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    if (dir) await page.getByTestId('pdf-preview-dialog').screenshot({ path: `${dir}/${name}-previa.png` });
  });
}
