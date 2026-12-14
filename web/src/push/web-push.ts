// Browser push. The only place in the web app that talks to Firebase; components call these functions.
import { api } from '../api';

/** Which account turned push on in this browser, and with which token. */
const STORAGE_KEY = 'louvaio_web_push';

export type WebPushState =
  | 'unavailable' // not configured or the browser has no Web Push
  | 'needs-install' // iPhone/iPad: only the installed app can receive
  | 'blocked'
  | 'off'
  | 'on';

export type EnableResult = 'on' | 'blocked' | 'dismissed' | 'update-needed' | 'failed';

function config() {
  const env = import.meta.env;
  const values = {
    apiKey: env.VITE_FIREBASE_API_KEY as string | undefined,
    projectId: env.VITE_FIREBASE_PROJECT_ID as string | undefined,
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
    appId: env.VITE_FIREBASE_APP_ID as string | undefined,
    vapidKey: env.VITE_FIREBASE_VAPID_KEY as string | undefined,
  };
  return Object.values(values).every(Boolean) ? (values as Record<keyof typeof values, string>) : null;
}

const supported = () =>
  typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' &&
  'PushManager' in window && 'Notification' in window;

const isAppleMobile = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isInstalled = () =>
  Boolean(window.matchMedia?.('(display-mode: standalone)').matches) ||
  (navigator as { standalone?: boolean }).standalone === true;

function stored(): { userId: string; token: string } | null {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return value && typeof value.userId === 'string' && typeof value.token === 'string' ? value : null;
  } catch {
    return null;
  }
}

export function webPushState(userId: string): WebPushState {
  if (!config()) return 'unavailable';
  // Safari on iPhone only exposes the push APIs inside the installed app.
  if (isAppleMobile() && !isInstalled()) return 'needs-install';
  if (!supported()) return 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && stored()?.userId === userId ? 'on' : 'off';
}

// Bumped on every disable, so a registration still in flight cannot revive itself after a logout.
let generation = 0;

async function dropSubscription(registration: ServiceWorkerRegistration | undefined) {
  try {
    await (await registration?.pushManager.getSubscription())?.unsubscribe();
  } catch {
    // Nothing else to undo locally.
  }
}

/** The session an operation started in. Another tab ending it changes the stored token. */
function currentSession() {
  const started = generation;
  const token = localStorage.getItem('praise_auth_token');
  return () => started === generation && token === localStorage.getItem('praise_auth_token');
}

async function register(
  userId: string,
  registration: ServiceWorkerRegistration,
  sameSession: () => boolean,
  retried = false,
): Promise<boolean> {
  // A logout while this runs must leave no subscription behind.
  const abandoned = async () => {
    if (sameSession()) return false;
    await dropSubscription(registration);
    return true;
  };
  if (await abandoned()) return false;
  const [{ initializeApp, getApps }, { getMessaging, getToken }] = await Promise.all([
    import('firebase/app'),
    import('firebase/messaging'),
  ]);
  const { vapidKey, ...options } = config()!;
  const app = getApps()[0] || initializeApp(options);
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: registration });
  if ((await abandoned()) || !token) return false;

  const previous = stored();
  try {
    await api.registerPushDevice(token);
  } catch (err) {
    // The token still belongs to an account that used this browser: take a new one.
    if (retried || (err as { statusCode?: number }).statusCode !== 409) throw err;
    await dropSubscription(registration);
    return register(userId, registration, sameSession, true);
  }
  if (await abandoned()) return false;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ userId, token }));
  if (previous && previous.userId === userId && previous.token !== token) {
    await api.unregisterPushDevice(previous.token).catch(() => {});
  }
  return true;
}

/** Must be called from a click: it asks the browser for permission. */
export async function enableWebPush(userId: string): Promise<EnableResult> {
  if (!config() || !supported()) return 'failed';
  const sameSession = currentSession();
  try {
    // First, with nothing awaited before it, or some browsers ignore the click.
    const permission = await Notification.requestPermission();
    if (permission === 'denied') return 'blocked';
    if (permission !== 'granted') return 'dismissed';
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return 'failed';
    // An older service worker still in charge would not know how to show the message.
    if (registration.waiting || (registration.installing && registration.active)) return 'update-needed';
    await navigator.serviceWorker.ready;
    return (await register(userId, registration, sameSession)) ? 'on' : 'failed';
  } catch {
    return 'failed';
  }
}

/**
 * Turns push off in this browser. Safe to call when it was never on. The local subscription is removed even
 * if the server cannot be reached; the server then drops the dead token on its next send.
 * Call it while the session token is still stored, so the server request is authenticated.
 */
export async function disableWebPush(): Promise<void> {
  const record = stored();
  generation++;
  localStorage.removeItem(STORAGE_KEY);
  // Started before the first await, so it carries the headers of the session that is ending.
  const request = record ? (async () => api.unregisterPushDevice(record.token))().catch(() => {}) : undefined;
  // Even without a record: the server may have saved a registration this browser never heard back about.
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    // Notifications carry comment text, so none stays for whoever uses the browser next.
    const shown = await registration?.getNotifications?.().catch(() => []);
    shown?.forEach((notification) => notification.close());
    await dropSubscription(registration);
  } catch {
    // No service worker to ask.
  }
  await request;
}

/** On each visit: keeps this account's token fresh, and drops one left by another account. */
export async function syncWebPush(userId: string): Promise<void> {
  const record = stored();
  if (!record) return;
  const sameSession = currentSession();
  if (record.userId !== userId) {
    await disableWebPush();
    return;
  }
  if (!config() || !supported() || Notification.permission !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration) await register(userId, registration, sameSession);
  } catch {
    // Offline or the provider is unavailable: the next visit tries again.
  }
}
