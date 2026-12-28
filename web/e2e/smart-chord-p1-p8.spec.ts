import { expect, test } from '@playwright/test';
import { clickMoreAction } from './chord-screens';
import { installMockApi, seedAuthenticatedSession } from './mock-api';

const source = '{{Só violão}}\n{{^Entrada: baixo}}\n[C(add9)/E]Luz  [G]vem\n| C7(b9) (Am) | % N.C. 2x |\n| 4/4 [1. B♭ F♯ | 𝄐 𝄽 :||\ne|--0h2--3--0--|\n  Texto   com espaços\n' + Array.from({ length: 45 }, (_, i) => `[C]Linha ${i + 1} de paginação [G]A4`).join('\n') + '\n';

test('the reader never edits: a bar chord opens its piano, the source stays byte for byte, and the text editor saves it untouched', async ({ page }) => {
  await seedAuthenticatedSession(page, 'light');
  await installMockApi(page);
  const original = 'Antes\r\n| C{{nota}}7 | Am |\r\nDepois  \r\n';
  let stored = { id: 'inline-preserve-local', title: 'Compassos preservados', original_key: 'C', content: original };
  let writes = 0;
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, async route => {
    if (route.request().method() === 'PUT') { writes += 1; stored = { ...stored, ...route.request().postDataJSON() }; }
    const detail = new URL(route.request().url()).pathname.endsWith('/inline-preserve-local');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(detail ? stored : { data: [stored] }) });
  });
  await page.addInitScript(() => window.localStorage.setItem('louvaio_chord_editor_mode', 'text'));
  await page.goto('/cifras');
  await page.getByText(stored.title, { exact: true }).click();

  // Tapping a chord shows its piano; no field, no keyboard, nothing to save.
  await page.getByRole('button', { name: /^Ver diagrama do acorde C$/ }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Salvar', exact: true })).toHaveCount(0);
  expect(writes).toBe(0);

  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  const editor = page.locator('textarea').first();
  await expect(editor).toHaveValue(original.replace(/\r\n/g, '\n'));
  expect(stored.content).toBe(original);
});

test('isolated save/reopen preserves source and real PDF renders advanced notation', async ({ page }, info) => {
  await seedAuthenticatedSession(page, 'light');
  await installMockApi(page);
  // Stateful isolated API: writes never reach a provider or production.
  let stored = { id: 'notation-local', title: 'Notação P1–P8', original_key: 'C', content: source, created_at: '2026-11-09', updated_at: '2026-11-09' };
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, async route => {
    if (route.request().method() === 'PUT') stored = { ...stored, ...route.request().postDataJSON() };
    const detail = new URL(route.request().url()).pathname.endsWith('/notation-local');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(detail ? stored : { data: [stored] }) });
  });
  await page.addInitScript(() => window.localStorage.setItem('louvaio_chord_editor_mode', 'text'));
  await page.goto('/cifras');
  await page.getByText(stored.title, { exact: true }).click();
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  const editor = page.getByRole('textbox', { name: 'Conteúdo bracket da cifra' });
  await expect(editor).toHaveValue(source);
  const edited = source + '[D]Final\n{{^Entrada: baixo final}}\n[C]\n';
  await editor.fill(edited);
  const saved = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/smart-chords/notation-local'));
  await page.getByRole('button', { name: 'Concluir', exact: true }).click();
  await saved;
  expect(stored.content).toBe(edited);
  await page.reload();
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  await expect(editor).toHaveValue(stored.content);
  await page.getByRole('button', { name: 'Concluir', exact: true }).click();
  await expect(editor).not.toBeVisible();
  const reader = page.getByTestId('reading-sheet-scroll');
  await expect(reader).toContainText('Só violão');
  await expect(reader).not.toContainText('{{');
  await expect(reader).toContainText('C7(b9)');
  const keyUp = page.getByRole('button', { name: 'Transpor um semitom acima', exact: true });
  await keyUp.click();
  await keyUp.click();
  await expect(reader).toContainText('D7(b9)');
  await expect(reader).toContainText('D(add9)/F#');
  const chordBoxes = await reader.locator('.print-chord-span').evaluateAll(nodes => nodes.slice(0, 2).map(node => {
    const box = node.getBoundingClientRect(); return { left: box.left, right: box.right };
  }));
  expect(chordBoxes).toHaveLength(2);
  expect(chordBoxes[0].right).toBeLessThanOrEqual(chordBoxes[1].left + 1);
  const anchor = reader.locator('[data-notation-anchor]').first();
  await expect(anchor).toHaveText('baixo');
  await expect(reader.locator('[data-notation-anchor]').filter({ hasText: 'baixo final' })).toHaveCount(1);
  const placement = await anchor.evaluate(node => ({ anchorBottom: node.getBoundingClientRect().bottom, chordTop: node.parentElement!.getBoundingClientRect().top }));
  expect(placement.anchorBottom).toBeLessThanOrEqual(placement.chordTop + 1);
  expect(stored.content).toBe(edited);
  await reader.screenshot({ path: info.outputPath('reader.png') });
  await clickMoreAction(page, 'Exportar PDF');
  await page.getByRole('button', { name: 'Gerar e visualizar PDF' }).click();
  const pdfBoxes = await page.locator('#printable-sheet-pdf .print-chord-span').evaluateAll(nodes => nodes.slice(0, 2).map(node => {
    const box = node.getBoundingClientRect(); return { left: box.left, right: box.right };
  }));
  expect(pdfBoxes).toHaveLength(2);
  expect(pdfBoxes[0].right).toBeLessThanOrEqual(pdfBoxes[1].left + 1);
  const preview = page.getByTestId('pdf-preview-dialog');
  await expect(preview.getByRole('button', { name: 'Baixar PDF' })).toBeEnabled({ timeout: 60000 });
  expect(Number((await page.getByTestId('pdf-page-count').innerText()).match(/\d+/)?.[0])).toBeGreaterThan(1);
  await preview.screenshot({ path: info.outputPath('pdf-preview.png') });
  const download = page.waitForEvent('download');
  await preview.getByRole('button', { name: 'Baixar PDF' }).click();
  await (await download).saveAs(info.outputPath('notation.pdf'));
  expect(stored.content).toBe(edited);
});

test('metadata save preserves CRLF, tabs and trailing source bytes', async ({ page }) => {
  await seedAuthenticatedSession(page, 'light');
  await installMockApi(page);
  const original = source.replace(/\n/g, '\r\n') + '\t  \r\n';
  let stored = { id: 'raw-local', title: 'Fonte exata', original_key: 'C', content: original };
  await page.route(/\/api\/v1\/smart-chords(?:\?|\/|$)/, async route => {
    if (route.request().method() === 'PUT') stored = { ...stored, ...route.request().postDataJSON() };
    const detail = route.request().method() === 'PUT' || new URL(route.request().url()).pathname.endsWith('/raw-local');
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(detail ? stored : { data: [stored] }) });
  });
  await page.addInitScript(() => window.localStorage.setItem('louvaio_chord_editor_mode', 'text'));
  await page.goto('/cifras');
  await page.getByText(stored.title, { exact: true }).click();
  await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
  await page.getByTestId('chord-details-summary').click();
  await page.getByLabel('Título *', { exact: true }).fill('Fonte exata revisada');
  const response = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/smart-chords/'));
  await page.getByRole('button', { name: 'Concluir', exact: true }).click();
  await response;
  expect(stored.content).toBe(original);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Editar cifra', exact: true })).toBeVisible();
  expect(stored.content).toBe(original);
});
