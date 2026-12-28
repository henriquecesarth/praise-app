import { fireEvent, screen } from '@testing-library/react';

/** Test-only helpers for the popovers of the chord screens (kept out of the production bundle: only tests import this). */
function openPopover(name: string | RegExp) {
  const trigger = screen.getByRole('button', { name });
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  return trigger;
}

export const openMoreActions = () => openPopover('Mais ações');
export const openAa = () => openPopover('Aa: aparência e leitura');

/** Opens ⋯ (when needed) and picks one entry. */
export function clickMenuItem(name: string | RegExp) {
  openMoreActions();
  fireEvent.click(screen.getByRole('menuitem', { name }));
}

/** "+ Nova" → one of its entries ("Criar cifra" | "Importar cifra"). */
export function clickNew(entry: 'Criar cifra' | 'Importar cifra' = 'Criar cifra') {
  openPopover('+ Nova cifra');
  fireEvent.click(screen.getByRole('menuitem', { name: entry }));
}

/** Closes the "Aa" panel again (e.g. before asserting that no dialog is open). */
export function closeAa() {
  const trigger = screen.getByRole('button', { name: 'Aa: aparência e leitura' });
  if (trigger.getAttribute('aria-expanded') === 'true') fireEvent.click(trigger);
}

/** The reading font as stored (the Aa panel offers "Padrão" = monospace and "Monoespaçada" = Courier New). */
export function readingFont() {
  openAa();
  return screen.getByTestId('reader-font-chips').getAttribute('data-value');
}

export function chooseReadingFont(label: 'Padrão' | 'Monoespaçada') {
  openAa();
  fireEvent.click(screen.getByRole('button', { name: label }));
}
