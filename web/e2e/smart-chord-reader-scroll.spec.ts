import { expect, test, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import { openAa } from './chord-screens';

// The reader scrolls with the page: no box of its own, nothing wider than the screen (tablature scrolls in its own
// block), the page ends right after the last line, auto-scroll and full screen move the page, and the bottom bar steps
// aside while scrolling down. Synthetic data and a mocked API: nothing is written anywhere.
const verse = (n: number) => `[Verso ${n}]\nTu és [G7M]sal[D]vador de [Em7]todo coração e [C9]Rei ![C7M]\nSanto [Am7]Santo é o [D]Senhor, Rei do universo todo [C7M]`;
const TAB = 'e|-----0-----2-----3-----|-----0-----2-----3-----|-----0-----2-----3-----|-----0-----2-----3-----|\nB|-----1-----3-----0-----|-----1-----3-----0-----|-----1-----3-----0-----|-----1-----3-----0-----|';
const LONG = {
  id: 'rs-long', title: 'Cantai Que O Salvador Chegou', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16',
  content: `[Intro]\nIntro: [| G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 |]\n\n${TAB}\n\n${Array.from({ length: 14 }, (_, i) => verse(i + 1)).join('\n\n')}`,
};
const SHORT = { id: 'rs-short', title: 'Cifra curta', original_key: 'C', created_at: '2026-12-16', updated_at: '2026-12-16', content: '[Verso]\nSanto [C]Santo é o [G]Senhor' };
const SIZES = [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1280, height: 800 }, { width: 1440, height: 900 }];

async function open(page: Page, info: { project: { use: { colorScheme?: string | null } } }, chord: typeof LONG, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) }));
  await page.goto('/cifras');
  await page.getByText(chord.title).first().click();
  await expect(page.getByTestId('dedicated-chord-reader')).toBeVisible();
}

/** Boxes inside the reader (and above it) that scroll on their own or have a fixed or maximum height. Tablature and the bar's own popovers are exempt. */
const scrollingBoxes = (page: Page) => page.evaluate(() => {
  const reader = document.querySelector('[data-testid="dedicated-chord-reader"]')!;
  const found: string[] = [];
  const check = (el: Element) => {
    if (el.closest('[data-musical-tablature]') || el.closest('.sc-float')) return;
    const cs = getComputedStyle(el);
    const name = `${el.tagName}.${String((el as HTMLElement).className).slice(0, 40)}`;
    if (/(auto|scroll)/.test(cs.overflowX) || /(auto|scroll)/.test(cs.overflowY)) found.push(`${name} overflow ${cs.overflowX}/${cs.overflowY}`);
    if (cs.maxHeight !== 'none') found.push(`${name} max-height ${cs.maxHeight}`);
    const inline = (el as HTMLElement).style?.height;
    if (inline && !inline.endsWith('%') && inline !== 'auto') found.push(`${name} height ${inline}`);
  };
  reader.querySelectorAll('*').forEach(check);
  for (let el: Element | null = reader; el && el !== document.documentElement; el = el.parentElement) check(el);
  return found;
});
const horizontalOverflow = (page: Page) => page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth, body: document.body.scrollWidth }));
const lastLineBottomInPage = (page: Page) => page.evaluate(() => {
  const lines = [...document.querySelectorAll('[data-testid="reading-lines"] .cs-ln')];
  const last = lines[lines.length - 1];
  return Math.round(last.getBoundingClientRect().bottom + window.scrollY);
});
const pageHeight = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight);
async function setFontToMax(page: Page) {
  await openAa(page);
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Aumentar tamanho da fonte' }).click();
  await page.keyboard.press('Escape');
}

for (const size of SIZES) {
  test(`reader ${size.width}x${size.height}: only the page scrolls, nothing wider than the screen, the page ends after the last line`, async ({ page }, info) => {
    test.setTimeout(150_000);
    await open(page, info, LONG, size);
    for (const fontLabel of ['100%', 'máximo']) {
      if (fontLabel === 'máximo') await setFontToMax(page);
      expect(await scrollingBoxes(page), `scroll boxes at ${fontLabel}`).toEqual([]);
      const wide = await horizontalOverflow(page);
      expect(wide.scroll, `page wider than the screen at ${fontLabel}`).toBeLessThanOrEqual(wide.inner);
      expect(wide.body).toBeLessThanOrEqual(wide.inner);
      // The header is part of the page: it leaves the screen when the page scrolls.
      const barTop = () => page.locator('.sc-bar').evaluate(el => el.getBoundingClientRect().top);
      expect(await barTop()).toBeGreaterThanOrEqual(0);
      await page.evaluate(() => window.scrollTo(0, 500));
      expect(await barTop()).toBeLessThan(0);
      // Top, middle and end: the page scrolls and the sheet never moves inside a box.
      const total = await pageHeight(page);
      expect(total).toBeGreaterThan(size.height * 2);
      for (const at of [0, 0.5, 1]) {
        await page.evaluate((y) => window.scrollTo(0, y), Math.round((total - size.height) * at));
        expect(await page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThanOrEqual(at === 0 ? 0 : 1);
      }
      // End: just enough room under the last line for the bar, and the last line sits above the bar.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const room = (await pageHeight(page)) - (await lastLineBottomInPage(page));
      expect(room).toBeLessThanOrEqual(150);
      const gap = await page.evaluate(() => {
        const lines = [...document.querySelectorAll('[data-testid="reading-lines"] .cs-ln')];
        const last = lines[lines.length - 1].getBoundingClientRect();
        const bar = document.querySelector('[data-testid="reader-floating-bar"]')!.getBoundingClientRect();
        return Math.round(bar.top - last.bottom);
      });
      expect(gap).toBeGreaterThanOrEqual(0);
      await page.evaluate(() => window.scrollTo(0, 0));
    }
  });
}

test('tablature is the one block that scrolls, on its own, and never widens the page', async ({ page }, info) => {
  await open(page, info, LONG, SIZES[0]);
  const tab = page.locator('[data-musical-tablature]').first();
  await expect(tab).toBeVisible();
  const own = await tab.evaluate(el => ({ over: el.scrollWidth - el.clientWidth, overflowX: getComputedStyle(el).overflowX, right: el.getBoundingClientRect().right }));
  expect(own.over).toBeGreaterThan(0);
  expect(own.overflowX).toBe('auto');
  expect(own.right).toBeLessThanOrEqual(390);
  const wide = await horizontalOverflow(page);
  expect(wide.scroll).toBeLessThanOrEqual(wide.inner);
});

test('a short cifra: the page is not much taller than the screen and nothing scrolls inside', async ({ page }, info) => {
  await open(page, info, SHORT, SIZES[2]);
  expect(await scrollingBoxes(page)).toEqual([]);
  expect(await pageHeight(page)).toBeLessThanOrEqual(800 + 4);
});

for (const mode of ['normal', 'tela cheia']) {
  test(`auto-scroll runs the page to the end of the cifra (${mode})`, async ({ page }, info) => {
    test.setTimeout(90_000);
    await page.clock.install();
    await open(page, info, LONG, SIZES[2]);
    if (mode === 'tela cheia') {
      await page.getByTestId('reader-fullscreen-toggle').click();
      await expect(page.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-reader-fullscreen', 'true');
      expect(await page.evaluate(() => document.documentElement.dataset.readerFullscreen)).toBe('true');
      await expect(page.locator('.sc-bar')).toBeHidden();
      expect(await scrollingBoxes(page)).toEqual([]);
    }
    await page.getByTestId('auto-scroll-start').click();
    await page.clock.runFor(8000);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100); // the page itself moved
    await expect(page.getByTestId('reader-floating-bar')).toHaveAttribute('data-bar-hidden', 'true'); // and the bar stepped aside
    await page.clock.runFor(300_000);
    await expect(page.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'stopped');
    const atEnd = await page.evaluate(() => Math.round(document.documentElement.scrollHeight - window.innerHeight - window.scrollY));
    expect(atEnd).toBeLessThanOrEqual(2);
    expect(await lastLineBottomInPage(page)).toBeLessThanOrEqual(await pageHeight(page));
    if (mode === 'tela cheia') {
      await page.getByTestId('reader-floating-bar').hover();
      await page.getByTestId('reader-fullscreen-toggle').click();
      await expect(page.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-reader-fullscreen', 'false');
      await expect(page.locator('.sc-bar')).toBeVisible();
    }
  });
}

test('the bar hides scrolling down and returns scrolling up, tapping the lyric, moving the mouse; never with keyboard focus in it', async ({ page }, info) => {
  await open(page, info, LONG, SIZES[2]);
  const bar = page.getByTestId('reader-floating-bar');
  await expect(bar).toHaveAttribute('data-bar-hidden', 'false');
  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, 600);
  await expect(bar).toHaveAttribute('data-bar-hidden', 'true');
  await page.mouse.wheel(0, -200);
  await expect(bar).toHaveAttribute('data-bar-hidden', 'false');
  await page.mouse.wheel(0, 600);
  await expect(bar).toHaveAttribute('data-bar-hidden', 'true');
  await page.mouse.click(700, 120); // a tap on the lyric area
  await expect(bar).toHaveAttribute('data-bar-hidden', 'false');
  await page.mouse.wheel(0, 600);
  await expect(bar).toHaveAttribute('data-bar-hidden', 'true');
  await page.mouse.move(640, 500);
  await page.mouse.move(660, 520);
  await expect(bar).toHaveAttribute('data-bar-hidden', 'false');
  // keyboard focus in the bar keeps it there
  await page.evaluate(() => (document.querySelector('.sc-bar button') as HTMLElement).focus());
  await page.keyboard.press('Tab');
  for (let i = 0; i < 80 && !(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="reader-floating-bar"]'))); i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="reader-floating-bar"]')), await page.evaluate(() => `${document.activeElement?.tagName} ${document.activeElement?.getAttribute('aria-label')}`)).toBe(true);
  await page.mouse.wheel(0, 800);
  await page.waitForTimeout(300);
  await expect(bar).toHaveAttribute('data-bar-hidden', 'false');
});

test('a chord after the last syllable sits on the chord row, above the lyric; a wrapped progression keeps normal row spacing', async ({ page }, info) => {
  const chord = { ...LONG, id: 'rs-end', content: 'Tu és salvador de todo coração e Rei ![C7M]\nTu és salvador de todo coração e Rei ! [C7M]\nUma linha bem comprida para quebrar em duas linhas no celular, Rei do universo [C7M]\nIntro: [| G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 |]' };
  await open(page, info, chord, SIZES[0]);
  const rows = await page.evaluate(() => [...document.querySelectorAll('[data-testid="reading-lines"] .cs-ln')].slice(0, 3).map(line => {
    const tiers = [...line.querySelectorAll('.cs-tier')].map(t => t.getBoundingClientRect());
    const lyrics = [...line.querySelectorAll('.cs-lyric')].map(t => t.getBoundingClientRect());
    const lastTier = tiers[tiers.length - 1];
    return { chordBottom: lastTier.bottom, lyricTopOfThatRow: Math.min(...lyrics.filter(l => l.top >= lastTier.top - 1).map(l => l.top)) };
  }));
  for (const row of rows) expect(row.chordBottom).toBeLessThanOrEqual(row.lyricTopOfThatRow + 3);
  const bars = page.locator('[data-musical-progression]').filter({ hasText: 'G7M' }).first();
  const spacing = await bars.evaluate(el => {
    const tops = [...el.querySelectorAll('button')].map(b => Math.round(b.getBoundingClientRect().top));
    const distinct = [...new Set(tops)].sort((a, b) => a - b);
    return { rows: distinct.length, step: distinct.length > 1 ? distinct[1] - distinct[0] : 0 };
  });
  expect(spacing.rows).toBeGreaterThan(1);
  expect(spacing.step).toBeLessThanOrEqual(36);
});

test('editor on desktop: the header never covers the selected line', async ({ page }, info) => {
  await open(page, info, LONG, SIZES[2]);
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  const editor = page.getByTestId('visual-editor');
  await expect(editor).toBeVisible();
  const header = page.locator('.sc-bar');
  const position = await header.evaluate(el => getComputedStyle(el).position);
  const line = editor.locator('.sc-ve-line').nth(12);
  await line.scrollIntoViewIfNeeded();
  await line.locator('.sc-ve-syl, .sc-ve-char, button').first().click().catch(() => undefined);
  const covered = await page.evaluate((pos) => {
    const bar = document.querySelector('.sc-bar')!.getBoundingClientRect();
    const sel = (document.querySelector('.sc-ve-line [aria-pressed="true"], .sc-ve-line.is-selected, .sc-ve-line:focus-within') ?? document.querySelectorAll('.sc-ve-line')[12]) as HTMLElement;
    const r = sel.getBoundingClientRect();
    return pos === 'static' || pos === 'relative' ? false : r.top < bar.bottom && r.bottom > bar.top;
  }, position);
  expect(covered).toBe(false);
});

for (const size of SIZES) {
  test(`header at ${size.width}: back, edit and ⋯ are fully inside the screen`, async ({ page }, info) => {
    await open(page, info, LONG, size);
    for (const name of ['Voltar para a biblioteca', 'Editar cifra', 'Mais ações']) {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      expect(box.x, name).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, name).toBeLessThanOrEqual(size.width - 4);
      expect(box.width).toBeGreaterThanOrEqual(40);
    }
    // the ⋯ icon itself (its svg) is not clipped by an ancestor
    const clipped = await page.getByRole('button', { name: 'Mais ações', exact: true }).evaluate(el => {
      const icon = el.querySelector('svg')!.getBoundingClientRect();
      for (let node: Element | null = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const cs = getComputedStyle(node);
        if (/(hidden|clip|auto|scroll)/.test(cs.overflowX)) { const r = node.getBoundingClientRect(); if (icon.right > r.right + 0.5 || icon.left < r.left - 0.5) return true; }
      }
      return icon.right > window.innerWidth;
    });
    expect(clipped).toBe(false);
  });
}
