import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { clickMoreAction, openAa } from './chord-screens';
import { installMockApi, mockUser, seedAuthenticatedSession } from './mock-api';

const directory = resolve(process.env.SMART_CHORD_GATE2_EVIDENCE_DIR || 'test-results/evidence/m20-c14-gate2');
const sizes = [[1920, 1080], [1366, 768], [768, 1024], [390, 844]];
for (const theme of ['light', 'dark'] as const) for (const [width, height] of sizes) {
  test(`Gate 2 ${width} ${theme}`, async ({ page }) => {
    page.on('pageerror', error => console.log('PAGE_ERROR', error.message));
    await page.setViewportSize({ width, height });
    await seedAuthenticatedSession(page, theme);
    await installMockApi(page);
    const chord = { id: 'gate2', title: 'Caminho de luz', artist_name: 'Equipe LouvAIO', original_key: 'C', content: '[Intro]\n[| C | G | Am | F |]\n\n[C]Hoje eu quero [G]cantar\n[Am]Uma nova [F]melodia\n\n[C]Com alegria e [G]esperanca\ne|--0h2--3--0--|', created_at: '2026-11-04', updated_at: '2026-11-04' };
    await page.route(/\/smart-chords(?:\?|\/|$)/, route => new URL(route.request().url()).pathname.startsWith('/src/') ? route.fallback() : route.fulfill({ contentType: 'application/json', body: JSON.stringify(route.request().method() === 'PUT' ? { ...chord, ...route.request().postDataJSON() } : { data: [chord] }) }));
    // Echo the preferences so the reader's optimistic spacing/font changes are confirmed (and not rolled back).
    let preferences: Record<string, unknown> = {};
    await page.route(/\/auth\/me(?:\/preferences)?$/, async route => {
      if (route.request().method() === 'PATCH') preferences = { ...preferences, ...route.request().postDataJSON() };
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify(route.request().url().endsWith('/preferences') ? { preferences } : { ...mockUser, preferences }) });
    });
    mkdirSync(directory, { recursive: true });
    await page.addInitScript(() => window.localStorage.setItem('louvaio_chord_editor_mode', 'text'));
    await page.goto('/cifras');
    if (!process.env.SMART_CHORD_SKIP_SCREENSHOTS) await page.screenshot({ path: resolve(directory, `${width}-${theme}-initial.png`) });
    await expect(page.getByText(chord.title, { exact: true })).toBeVisible();
    if (!process.env.SMART_CHORD_SKIP_SCREENSHOTS) await page.screenshot({ path: resolve(directory, `${width}-${theme}-library.png`) });
    await page.getByText(chord.title, { exact: true }).click();
    // Desde o redesenho a cifra abre em leitura; o editor é aberto pelo botão "Editar".
    await expect(page.getByTestId('reading-lines')).toBeVisible();
    await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
    const editor =page.getByRole('textbox', { name: 'Conteúdo bracket da cifra' });
    await expect(editor).toBeVisible();
    await expect(page.getByRole('button', { name: 'Concluir', exact: true })).toBeInViewport();
    await expect(page.getByTestId('pdf-settings-panel')).not.toBeVisible();
    expect(await editor.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(width > 1000 ? 600 : 250);
    if (!process.env.SMART_CHORD_SKIP_SCREENSHOTS) await page.screenshot({ path: resolve(directory, `${width}-${theme}-editor.png`) });
    await page.getByRole('button', { name: 'Concluir', exact: true }).click();
    await expect(editor).not.toBeVisible();
    await expect(page.getByTestId('reading-lines')).toBeVisible();
    await page.getByRole('button', { name: 'Transpor um semitom acima', exact: true }).click();
    if (!process.env.SMART_CHORD_SKIP_SCREENSHOTS) await page.screenshot({ path: resolve(directory, `${width}-${theme}-reader.png`) });
    await page.waitForLoadState('networkidle');
    await openAa(page);
    // Two faces and no spacing control in the Aa sheet.
    await expect(page.getByTestId('font-family-select')).toHaveCount(0);
    await expect(page.getByTestId('reading-line-spacing')).toHaveCount(0);
    await page.getByRole('button', { name: 'Monoespaçada', exact: true }).click();
    await expect(page.getByTestId('reader-font-chips')).toHaveAttribute('data-value', 'Courier New');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.getByLabel('Mais ações').click();
    await page.getByTestId('toggle-pdf-settings').click();
    await expect(page.getByTestId('pdf-settings-panel')).toBeVisible();
    await page.getByTestId('modal-pdf-marker-input').fill('Ensaio');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(page.getByTestId('pdf-settings-panel')).not.toBeVisible();
    await page.getByRole('button', { name: 'Editar cifra', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(editor).toBeVisible();
    await expect(editor).toHaveValue(chord.content);
    await editor.evaluate(element => element.scrollIntoView({ block: 'end' }));
    await expect(page.getByRole('button', { name: 'Concluir', exact: true })).toBeInViewport();
    if (width === 1366 && theme === 'light') {
      await page.getByRole('button', { name: 'Concluir', exact: true }).click();
      // C +1 lands on Db, a flat key, so the reader spells the chord with a flat.
      await page.getByRole('button', { name: 'Editar acorde Db', exact: true }).focus();
      await page.keyboard.press('Enter');
      const inlineEditor = page.locator('.smart-chords-reading-sheet input');
      await expect(inlineEditor).toBeVisible();
      await inlineEditor.fill('D');
      await inlineEditor.press('Enter');
      await expect(inlineEditor).toHaveCount(0);
      // The pending inline change is offered as "Salvar" (in place of "Editar") while it is not persisted.
      await expect(page.getByRole('button', { name: 'Salvar', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Salvar', exact: true }).click();
      await page.getByRole('button', { name: 'Editar cifra', exact: true }).click();
      await expect(editor).toContainText('');
      expect(await editor.inputValue()).toContain('D');
    }
  });
}
