// Imported FIRST by main.tsx, before any other module (and so before any dynamic import can run): a lazy screen whose
// file the deploy replaced fails with `vite:preloadError`; remember it and tell the update notice, which offers the update.
export const PWA_STALE_EVENT = 'praise:pwa-stale';

let stale = false;
export function isStale(): boolean { return stale; }

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    stale = true;
    window.dispatchEvent(new CustomEvent(PWA_STALE_EVENT));
  });
}
