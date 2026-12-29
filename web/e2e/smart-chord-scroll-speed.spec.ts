import { expect, test, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import { openAa } from './chord-screens';

// Auto-scroll speed like the video players': the Aa panel and a small panel from the bar share one control. Synthetic data and a mocked API.
const verse = (n: number) => `[Verso ${n}]\nTu és [G7M]sal[D]vador de [Em7]todo coração e [C9]Rei ![C7M]\nSanto [Am7]Santo é o [D]Senhor, Rei do universo todo [C7M]`;
const chord = { id: 'ss-1', title: 'Cantai Que O Salvador Chegou', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16', content: Array.from({ length: 40 }, (_, i) => verse(i + 1)).join('\n\n') };
const SIZES = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];

async function open(page: Page, info: { project: { use: { colorScheme?: string | null } } }, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) }));
  await page.goto('/cifras');
  await page.getByText(chord.title).first().click();
  await expect(page.getByTestId('dedicated-chord-reader')).toBeVisible();
}
/** Auto-scroll tucks the bar away; a real mouse move brings it back. */
const showBar = async (page: Page, size: { width: number; height: number }) => { await page.mouse.move(size.width / 2, size.height / 2); await page.mouse.move(size.width / 2 + 5, size.height / 2 + 5); await expect(page.getByTestId('reader-floating-bar')).toHaveAttribute('data-bar-hidden', 'false'); };
const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

for (const size of SIZES) for (const fullscreen of [false, true]) {
  test(`speed control at ${size.width}${fullscreen ? ' in full screen' : ''}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await open(page, info, size);
    if (fullscreen) {
      await page.getByTestId('reader-fullscreen-toggle').click();
      await expect(page.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-reader-fullscreen', 'true');
    }

    // Aa: the three buttons are gone; the control is there, 1x, with 44px targets.
    await openAa(page);
    await expect(page.getByTestId('auto-scroll-speed-slow')).toHaveCount(0);
    await expect(page.getByTestId('auto-scroll-speed-value')).toContainText('1x');
    for (const id of ['auto-scroll-speed-minus', 'auto-scroll-speed-plus', 'auto-scroll-speed-range', 'auto-scroll-speed-preset-0-5', 'auto-scroll-speed-preset-2']) {
      const b = await box(page, id);
      expect(b.height, id).toBeGreaterThanOrEqual(43.5);
      expect(b.width, id).toBeGreaterThanOrEqual(43.5);
      expect(b.x + b.width, id).toBeLessThanOrEqual(size.width);
    }
    // Keyboard on the slider: a step of 0,05 per arrow.
    await page.getByTestId('auto-scroll-speed-range').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('auto-scroll-speed-value')).toContainText('1,1x');
    await page.keyboard.press('Home');
    await expect(page.getByTestId('auto-scroll-speed-value')).toContainText('0,25x');
    await page.keyboard.press('End');
    await expect(page.getByTestId('auto-scroll-speed-value')).toContainText('3x');
    await page.getByTestId('auto-scroll-speed-preset-1').click();

    // Dragging the slider moves the value, never the page, and the Aa panel stays open.
    const scrollBefore = await page.evaluate(() => window.scrollY);
    const range = await box(page, 'auto-scroll-speed-range');
    const y = range.y + range.height / 2;
    await page.mouse.move(range.x + range.width * 0.5, y);
    await page.mouse.down();
    await page.mouse.move(range.x + range.width * 0.8, y + 60, { steps: 8 });
    await page.mouse.move(range.x + range.width * 0.9, y + 160, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByTestId('reader-aa-panel')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
    const value = await page.getByTestId('auto-scroll-speed-value').innerText();
    expect(parseFloat(value.replace(',', '.'))).toBeGreaterThan(2);
    await page.getByTestId('auto-scroll-speed-preset-1-25').click();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reader-aa-panel')).toHaveCount(0);

    // The bar: no speed button until the scroll starts; then it shows the speed.
    await expect(page.getByTestId('reader-speed')).toHaveCount(0);
    await page.getByTestId('auto-scroll-start').click();
    await expect(page.getByTestId('reader-speed')).toContainText('1,25x');
    // In fullscreen the bar steps aside while scrolling; bring it back, as a mouse move or a tap does.
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.move(size.width / 2 + 5, size.height / 2 + 5);
    await expect(page.getByTestId('reader-floating-bar')).toHaveAttribute('data-bar-hidden', 'false');

    // The bar holds all its buttons inside the screen, without overlapping, at the phone width too.
    const ids = ['reader-key-chip', 'auto-scroll-pause', 'reader-speed', 'reader-aa', 'reader-fullscreen-toggle'];
    const boxes = [] as { id: string; x: number; right: number; width: number }[];
    for (const id of ids) { const b = await box(page, id); boxes.push({ id, x: b.x, right: b.x + b.width, width: b.width }); }
    for (const b of boxes) { expect(b.x, b.id).toBeGreaterThanOrEqual(0); expect(b.right, b.id).toBeLessThanOrEqual(size.width); }
    const sorted = [...boxes].sort((a, b) => a.x - b.x);
    for (let i = 1; i < sorted.length; i++) expect(sorted[i].x, `${sorted[i - 1].id} / ${sorted[i].id}`).toBeGreaterThanOrEqual(sorted[i - 1].right - 0.5);
    expect((await box(page, 'reader-speed')).width).toBeGreaterThanOrEqual(43.5);
    expect((await box(page, 'reader-speed')).height).toBeGreaterThanOrEqual(43.5);

    // The small panel: opens over the bar, not over the whole cifra, same control, and the bar does not hide meanwhile.
    await showBar(page, size); // the bar tucks itself away again after a few idle seconds
    await page.getByTestId('reader-speed').click();
    await expect(page.getByTestId('reader-speed-panel')).toBeVisible();
    const panel = await box(page, 'reader-speed-panel');
    expect(panel.height).toBeLessThan(size.height * 0.4);
    expect(panel.x).toBeGreaterThanOrEqual(0);
    expect(panel.x + panel.width).toBeLessThanOrEqual(size.width);
    expect(panel.y + panel.height).toBeLessThanOrEqual((await box(page, 'reader-floating-bar')).y + 1);
    const scrolled = page.evaluate(() => window.scrollY);
    await page.getByTestId('reader-speed-control-preset-2').click();
    await expect(page.getByTestId('reader-speed')).toContainText('2x');
    await expect(page.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'playing');
    await page.waitForTimeout(3300); // longer than the idle time that hides the bar
    await expect(page.getByTestId('reader-floating-bar')).toHaveAttribute('data-bar-hidden', 'false');
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(await scrolled);
    // Changing it did not stop it, and the dragging in this panel does not scroll the page either.
    const r2 = await box(page, 'reader-speed-control-range');
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.move(r2.x + r2.width * 0.3, r2.y + r2.height / 2);
    await page.mouse.down();
    await page.mouse.move(r2.x + r2.width * 0.2, r2.y + r2.height / 2 + 200, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByTestId('reader-speed-panel')).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(before);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('reader-speed-panel')).toHaveCount(0);
    expect((await page.evaluate(() => window.innerWidth))).toBe(size.width);
  });
}

test('the speed button fits at 360px without squeezing the other buttons, and the speed is remembered for the sheet', async ({ page }, info) => {
  await open(page, info, { width: 360, height: 740 });
  await page.getByTestId('auto-scroll-start').click();
  await showBar(page, { width: 360, height: 740 });
  await page.getByTestId('auto-scroll-pause').click();
  const ids = ['reader-key-chip', 'auto-scroll-resume', 'reader-speed', 'reader-aa', 'reader-fullscreen-toggle'];
  let previousRight = 0;
  for (const id of ids) {
    const b = await box(page, id);
    expect(b.width, id).toBeGreaterThanOrEqual(39.5);
    expect(b.x, id).toBeGreaterThanOrEqual(previousRight - 0.5);
    expect(b.x + b.width, id).toBeLessThanOrEqual(360);
    previousRight = b.x + b.width;
  }
  for (const label of ['Transpor um semitom abaixo', 'Transpor um semitom acima']) expect((await page.getByRole('button', { name: label }).boundingBox())!.width).toBeGreaterThanOrEqual(43.5);
  await page.getByTestId('reader-speed').click();
  await page.getByTestId('reader-speed-control-preset-0-75').click();
  await page.keyboard.press('Escape');
  // Remembered on this device for the sheet and as the last speed used (reading it back after a reload is covered by the unit test).
  const stored = await page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key.startsWith('louvaio_chord_scroll_speed'))));
  expect(Object.values(stored)).toEqual(['0.75', '0.75']);
  expect(Object.keys(stored).some(key => key.includes('chord_ss-1'))).toBe(true);
});
