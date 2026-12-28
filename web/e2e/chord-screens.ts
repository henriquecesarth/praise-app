import { expect, type Page } from '@playwright/test';

/** Helpers for the popovers of the chord screens (⋯ menu, "Aa" panel, "+ Nova"). */
export async function clickMoreAction(page: Page, name: string | RegExp) {
  const trigger = page.getByRole('button', { name: 'Mais ações', exact: true });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  await page.getByRole('menuitem', { name }).click();
}

export async function openAa(page: Page) {
  const trigger = page.getByRole('button', { name: 'Aa: aparência e leitura', exact: true });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
  await expect(page.getByTestId('reader-aa-panel')).toBeVisible();
}

export async function clickNew(page: Page, entry: 'Criar cifra' | 'Importar cifra' = 'Criar cifra') {
  await page.getByRole('button', { name: '+ Nova cifra', exact: true }).click();
  await page.getByRole('menuitem', { name: entry }).click();
}
