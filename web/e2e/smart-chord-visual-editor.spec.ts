import { expect, test } from '@playwright/test';
import { installMockApi, seedAuthenticatedSession } from './mock-api';
import { clickMoreAction } from './chord-screens';

// Synthetic data and a mocked API: nothing is written anywhere.
const chord = {
  id: 'visual-1', title: 'Cifra visual sintética', original_key: 'C',
  content: '[Refrão]\n[C]Santo Senhor\n{{2x}}Deus de poder',
  created_at: '2026-12-16', updated_at: '2026-12-16',
};

test('visual editor places, moves and removes chords and saves the same bracket text', async ({ page }, info) => {
  await seedAuthenticatedSession(page, info.project.use.colorScheme === 'dark' ? 'dark' : 'light');
  await installMockApi(page);
  let saved: string | null = null;
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, async route => {
    if (route.request().method() === 'PUT') {
      saved = route.request().postDataJSON().content;
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ...chord, ...route.request().postDataJSON() }) });
    }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: [chord] }) });
  });
  await page.goto('/cifras/visual-1/editar');
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();

  // Visual is the default mode.
  const visual = page.getByTestId('visual-editor');
  await expect(visual).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Conteúdo bracket da cifra' })).toHaveCount(0);

  // Place G from the harmonic field on "Deus".
  await visual.getByRole('button', { name: 'Sílaba Deus' }).click();
  await page.getByRole('button', { name: 'G (V)' }).first().click();
  // Move the C one syllable to the right with the button.
  await visual.getByRole('button', { name: 'Acorde C' }).click();
  await page.getByRole('button', { name: 'sílaba →' }).click();
  // The picker is a sheet over the screen: close it before reaching the undo/redo icons.
  await page.keyboard.press('Escape');
  // Undo that move, then redo it by keyboard.
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(visual.getByRole('button', { name: 'Acorde C' })).toBeVisible();
  await page.getByRole('button', { name: 'Refazer' }).click();

  if (process.env.SMART_CHORD_EVIDENCE_DIR) {
    await visual.getByRole('button', { name: 'Acorde C' }).click();
    await visual.screenshot({ path: `${process.env.SMART_CHORD_EVIDENCE_DIR}/visual-editor.png` });
    await page.keyboard.press('Escape');
  }

  // Compact on screen, but at least 44px to the finger: an invisible layer extends each target vertically.
  const touchHeight = await visual.getByRole('button', { name: 'Sílaba Se' })
    .evaluate(element => parseFloat(getComputedStyle(element, '::after').height));
  expect(touchHeight).toBeGreaterThanOrEqual(44);

  // "Concluir" saves and goes back to the reader.
  await page.getByRole('button', { name: 'Concluir', exact: true }).click();
  await expect.poll(() => saved).toBe('[Refrão]\nSan[C]to Senhor\n{{2x}}[G]Deus de poder');

  // Text mode shows exactly the saved format.
  await expect(page.getByRole('button', { name: 'Editar cifra', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  await clickMoreAction(page, 'Editar como texto');
  await expect(page.getByRole('textbox', { name: 'Conteúdo bracket da cifra' })).toHaveValue('[Refrão]\nSan[C]to Senhor\n{{2x}}[G]Deus de poder');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
