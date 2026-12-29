export const PWA_UPDATE_EVENT = 'praise:pwa-update';
export const PWA_OFFLINE_READY_EVENT = 'praise:pwa-offline-ready';
/** A lazy screen asked for a file the new deploy removed: the open app is an older version. */
export { PWA_STALE_EVENT } from './utils/preload_error';
import { isStale } from './utils/preload_error';
/** Another tab or window of the app took the new version: this one still runs the old files. */
export const PWA_UPDATED_ELSEWHERE_EVENT = 'praise:pwa-updated-elsewhere';

/** A new version is looked for when the app opens, when it returns to the foreground and every 30 minutes. */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
/** How long a tap on "Atualizar" stays valid for reloading this tab. */
export const UPDATE_REQUEST_WINDOW_MS = 10_000;
/** Never look more often than this, whatever triggers it. */
export const UPDATE_CHECK_MIN_GAP_MS = 5 * 60 * 1000;

interface RegisterSWOptions {
  immediate?: boolean;
  onNeedRefresh?: () => void;
  onNeedReload?: () => void;
  onOfflineReady?: () => void;
  onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
}

export type RegisterSW = (options: RegisterSWOptions) => (reloadPage?: boolean) => Promise<void>;

interface CheckerDeps {
  now?: () => number;
  isOnline?: () => boolean;
  setInterval?: (handler: () => void, ms: number) => number;
}

/**
 * Asks the browser to look for a new service worker. Throttled, silent offline, never throws. Returns a `check`
 * function (also used by the tests) and a `stop` that removes every listener.
 */
export function startUpdateChecks(registration: { update: () => Promise<unknown> }, deps: CheckerDeps = {}) {
  const now = deps.now ?? (() => Date.now());
  const isOnline = deps.isOnline ?? (() => navigator.onLine !== false);
  const schedule = deps.setInterval ?? ((handler, ms) => window.setInterval(handler, ms));
  let last = Number.NEGATIVE_INFINITY;
  const check = (force = false): Promise<void> => {
    if (!isOnline()) return Promise.resolve();
    if (!force && now() - last < UPDATE_CHECK_MIN_GAP_MS) return Promise.resolve();
    last = now();
    return Promise.resolve(registration.update()).then(() => undefined, () => undefined);
  };
  const onVisible = () => { if (document.visibilityState === 'visible') void check(); };
  const onOnline = () => { void check(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onOnline);
  const timer = schedule(() => { void check(); }, UPDATE_CHECK_INTERVAL_MS);
  void check(true); // on opening
  return {
    check,
    stop: () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    },
  };
}

type UpdateFn = (reloadPage?: boolean) => Promise<void>;
let pendingUpdate: UpdateFn | null = null;
let updatedElsewhere = false;
/** The update that is waiting, if the notice mounted after it was announced. */
export function getPendingUpdate(): { updateSW: UpdateFn | null; stale: boolean } | null {
  const stale = isStale();
  return pendingUpdate || stale || updatedElsewhere ? { updateSW: pendingUpdate, stale } : null;
}

export function registerPraiseServiceWorker(registerSW: RegisterSW) {
  let updateSW: UpdateFn = async () => undefined;
  // vite-plugin-pwa reloads EVERY tab that was told about the update as soon as any tab activates the new worker
  // ("controlling"), which would throw away an edit in a tab the user did not touch. Only the tab where "Atualizar"
  // was tapped reloads; the others keep running and are offered the update through the notice (which waits for them).
  let requestedHere = false;
  const register = registerSW({
    immediate: true,
    onNeedReload: () => {
      if (requestedHere) { window.location.reload(); return; }
      pendingUpdate = null;
      updatedElsewhere = true;
      window.dispatchEvent(new CustomEvent(PWA_UPDATED_ELSEWHERE_EVENT));
    },
    onNeedRefresh: () => {
      pendingUpdate = updateSW;
      window.dispatchEvent(new CustomEvent(PWA_UPDATE_EVENT, { detail: { updateSW } }));
    },
    onOfflineReady: () => {
      window.dispatchEvent(new CustomEvent(PWA_OFFLINE_READY_EVENT));
    },
    onRegisteredSW: (_url, registration) => {
      if (registration) startUpdateChecks(registration);
    },
  });
  // The request only counts while it can still complete: if the update fails or does not finish, this tab must not be
  // reloaded later, by some other tab's update, without the user asking again.
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  updateSW = async (reloadPage?: boolean) => {
    requestedHere = true;
    clearTimeout(giveUp);
    giveUp = setTimeout(() => { requestedHere = false; }, UPDATE_REQUEST_WINDOW_MS);
    try {
      await register(reloadPage);
    } catch (error) {
      requestedHere = false;
      clearTimeout(giveUp);
      throw error;
    }
  };
  return updateSW;
}

export async function initializePWA() {
  if (!('serviceWorker' in navigator)) return;
  const { registerSW } = await import('virtual:pwa-register');
  registerPraiseServiceWorker(registerSW);
}
