import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';

// A finger (hasTouch) moves a chord in the visual editor: hold ~300ms to pick it up, drag over a syllable, release.
// Synthetic data and a mocked API: nothing is written anywhere.
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

const chord = { id: 'touch-1', title: 'Cifra de toque', original_key: 'C', content: '[C]Santo Senhor Deus', created_at: '2026-12-16', updated_at: '2026-12-16' };

async function open(page: Page, info: { project: { use: { colorScheme?: string | null } } }) {
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) }));
  await page.goto('/cifras/touch-1/editar');
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  await expect(page.getByTestId('visual-editor')).toBeVisible();
}

const centre = async (page: Page, name: string) => {
  const box = await page.getByRole('button', { name, exact: true }).boundingBox();
  if (!box) throw new Error(`no box for ${name}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const touch = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number; y: number }) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point.x, y: point.y }] : [] });

test('a finger holding the chord for 300ms picks it up and moves it onto another syllable', async ({ page }, info) => {
  await open(page, info);
  const cdp = await page.context().newCDPSession(page);
  const before = await centre(page, 'Acorde C');
  const target = await centre(page, 'Sílaba nhor');

  await touch(cdp, 'touchStart', before);
  await page.waitForTimeout(450);
  await expect(page.locator('.sc-ve-ghost')).toHaveCount(1);
  for (let step = 1; step <= 6; step += 1) {
    await touch(cdp, 'touchMove', { x: before.x + ((target.x - before.x) * step) / 6, y: target.y });
    await page.waitForTimeout(30);
  }
  await expect(page.locator('.sc-ve-cell.is-drop')).toHaveCount(1);
  await touch(cdp, 'touchEnd');

  await expect(page.locator('.sc-ve-ghost')).toHaveCount(0);
  const after = await centre(page, 'Acorde C');
  expect(after.x).toBeGreaterThan(before.x + 30);
  // The release did not open the chord picker.
  await expect(page.getByRole('group', { name: /Editar acorde/ })).toHaveCount(0);
});

test('a quick swipe that starts on the chord does not move it', async ({ page }, info) => {
  await open(page, info);
  const cdp = await page.context().newCDPSession(page);
  const before = await centre(page, 'Acorde C');
  const target = await centre(page, 'Sílaba nhor');
  await touch(cdp, 'touchStart', before);
  await touch(cdp, 'touchMove', { x: (before.x + target.x) / 2, y: before.y + 40 });
  await page.waitForTimeout(450);
  await touch(cdp, 'touchMove', target);
  await touch(cdp, 'touchEnd');
  const after = await centre(page, 'Acorde C');
  expect(Math.abs(after.x - before.x)).toBeLessThan(2);
  await expect(page.locator('.sc-ve-ghost')).toHaveCount(0);
});

test('a mouse drag moves the chord as soon as it moves, and keeps the focus on the sheet', async ({ page }, info) => {
  await open(page, info);
  const before = await centre(page, 'Acorde C');
  const target = await centre(page, 'Sílaba nhor');
  await page.mouse.move(before.x, before.y);
  await page.mouse.down();
  await page.mouse.move(before.x + 20, before.y, { steps: 3 });
  await page.mouse.move(target.x, target.y, { steps: 8 });
  await expect(page.locator('.sc-ve-cell.is-drop')).toHaveCount(1);
  await page.mouse.up();
  const after = await centre(page, 'Acorde C');
  expect(after.x).toBeGreaterThan(before.x + 30);
  await expect(page.getByRole('group', { name: /Editar acorde/ })).toHaveCount(0);
});
