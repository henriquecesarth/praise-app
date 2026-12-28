import { expect, test, type Page } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';

// Defects seen on a real phone: held chord in the reader, progression as a label line, a space splitting a word, side margins.
// Synthetic data and a mocked API: nothing is written anywhere.
test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

const chord = {
  id: 'fix-1', title: 'Cifra de aparelho', original_key: 'G', created_at: '2026-12-16', updated_at: '2026-12-16',
  content: '[Intro]\nIntro: [| G7M (D) | D | Em7 | C9 | G7M (D) | D | Em7 | C9 |]\n\n[Verso]\nTu és [G7M]sal[D]vador de [Em7]todo coração\n\n\n\n[C9]Santo Santo é o Senhor',
};

async function open(page: Page, info: { project: { use: { colorScheme?: string | null } } }, path: string) {
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, route => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) }));
  await page.goto('/cifras');
  await page.getByText(chord.title).first().click();
  if (path === 'editor') await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
}

test('reader: a held chord opens the piano, never the old quick editor; bar has back left and actions right; blank lines collapse', async ({ page }, info) => {
  await open(page, info, 'reader');
  const cdp = await page.context().newCDPSession(page);
  const target = page.getByRole('button', { name: /^Ver diagrama do acorde G7M/ }).first();
  const box = (await target.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await page.waitForTimeout(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByTestId('inline-chord-input')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.keyboard.press('Escape');

  const bar = await page.locator('.sc-bar').evaluate(el => {
    const kids = [...el.children].filter(child => child.getBoundingClientRect().width > 0 && !(child as HTMLElement).classList.contains('is-quiet'));
    const rects = kids.map(child => child.getBoundingClientRect());
    return { first: rects[0].left, last: rects[rects.length - 1].right, width: window.innerWidth };
  });
  expect(bar.first).toBeLessThan(40);
  expect(bar.width - bar.last).toBeLessThan(40);
  expect(await page.locator('.sc-bar__status').evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(100);
  // One gap after the intro and one for the three blank lines before the last line.
  await expect(page.locator('.cs-blank')).toHaveCount(2);

  const left = await page.locator('.cs-lines .cs-ln').first().evaluate(el => el.getBoundingClientRect().left);
  expect(left).toBeGreaterThanOrEqual(22);
  expect(left).toBeLessThanOrEqual(26);
});

test('editor: progression flows inline after its label, a chord never splits a word, margins are 24px', async ({ page }, info) => {
  await open(page, info, 'editor');
  const editor = page.getByTestId('visual-editor');
  const bars = editor.locator('.sc-ve-bars');
  await expect(bars).toHaveCount(1);
  const fits = await bars.evaluate(el => ({ right: el.getBoundingClientRect().right, inner: window.innerWidth, over: el.scrollWidth - el.clientWidth }));
  expect(fits.right).toBeLessThanOrEqual(fits.inner - 20);
  expect(fits.over).toBeLessThanOrEqual(0);
  // Label and bars share the first row.
  const label = await editor.getByRole('button', { name: 'Rótulo Intro:' }).boundingBox();
  const barsBox = await bars.boundingBox();
  expect(label!.y).toBeGreaterThanOrEqual(barsBox!.y - 2);
  expect(label!.y + label!.height).toBeLessThanOrEqual(barsBox!.y + barsBox!.height + 2);
  expect(label!.x + label!.width).toBeLessThanOrEqual(barsBox!.x + 8);

  // "salvador": the syllables touch each other, whatever the chords over them need.
  const sal = await editor.getByRole('button', { name: 'Sílaba sal', exact: true }).boundingBox();
  const va = await editor.getByRole('button', { name: /^Sílaba va/ }).first().boundingBox();
  expect(va!.x - (sal!.x + sal!.width)).toBeLessThanOrEqual(1);

  const left = await editor.locator('.sc-ve-linerow').first().evaluate(el => el.getBoundingClientRect().left);
  expect(left).toBeGreaterThanOrEqual(22);
  expect(left).toBeLessThanOrEqual(26);
});
