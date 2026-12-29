import { describe, expect, it, vi } from 'vitest';
import { afterEach } from 'vitest';
import { PWA_OFFLINE_READY_EVENT, PWA_UPDATED_ELSEWHERE_EVENT, PWA_UPDATE_EVENT, UPDATE_CHECK_INTERVAL_MS, UPDATE_REQUEST_WINDOW_MS, UPDATE_CHECK_MIN_GAP_MS, registerPraiseServiceWorker, startUpdateChecks } from './pwa';

describe('service worker registration lifecycle', () => {
  it('publishes update and offline-ready events without auto-reloading forms', async () => {
    const updateSW = vi.fn().mockResolvedValue(undefined);
    let callbacks: { onNeedRefresh?: () => void; onOfflineReady?: () => void } = {};
    const registerSW = vi.fn((options) => {
      callbacks = options;
      return updateSW;
    });
    const updateListener = vi.fn();
    const offlineListener = vi.fn();
    window.addEventListener(PWA_UPDATE_EVENT, updateListener);
    window.addEventListener(PWA_OFFLINE_READY_EVENT, offlineListener);

    const returnedUpdate = registerPraiseServiceWorker(registerSW);
    callbacks.onNeedRefresh?.();
    callbacks.onOfflineReady?.();

    expect(registerSW).toHaveBeenCalledWith(expect.objectContaining({ immediate: true }));
    expect(updateListener).toHaveBeenCalledOnce();
    expect(offlineListener).toHaveBeenCalledOnce();
    expect(updateSW).not.toHaveBeenCalled();
    await returnedUpdate(true);
    expect(updateSW).toHaveBeenCalledWith(true);

    window.removeEventListener(PWA_UPDATE_EVENT, updateListener);
    window.removeEventListener(PWA_OFFLINE_READY_EVENT, offlineListener);
  });

  it('reloads only the tab where Atualizar was tapped; another tab is told, not reloaded', async () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    let callbacks: { onNeedReload?: () => void } = {};
    const registerSW = vi.fn((options) => { callbacks = options; return vi.fn().mockResolvedValue(undefined); });
    const elsewhere = vi.fn();
    window.addEventListener(PWA_UPDATED_ELSEWHERE_EVENT, elsewhere);
    const updateSW = registerPraiseServiceWorker(registerSW);
    callbacks.onNeedReload?.(); // another tab activated the new worker
    expect(reload).not.toHaveBeenCalled();
    expect(elsewhere).toHaveBeenCalledOnce();
    await updateSW(true); // the user taps here
    callbacks.onNeedReload?.();
    expect(reload).toHaveBeenCalledOnce();
    window.removeEventListener(PWA_UPDATED_ELSEWHERE_EVENT, elsewhere);
  });
});

describe('looking for a new version', () => {
  const stops: Array<() => void> = [];
  afterEach(() => { while (stops.length) stops.pop()!(); });
  const setup = (overrides: { online?: () => boolean; update?: () => Promise<void> } = {}) => {
    let clock = 1_000_000;
    let tick: () => void = () => undefined;
    const update = vi.fn(overrides.update ?? (async () => undefined));
    const checker = startUpdateChecks({ update }, { now: () => clock, isOnline: overrides.online ?? (() => true), setInterval: (handler) => { tick = handler; return 0; } });
    stops.push(checker.stop);
    return { update, advance: (ms: number) => { clock += ms; }, tick: () => tick() };
  };

  it('checks when the app opens, when it returns to the foreground, when it is back online and every 30 minutes, never closer than the minimum gap', async () => {
    const t = setup();
    expect(t.update).toHaveBeenCalledTimes(1); // on opening
    document.dispatchEvent(new Event('visibilitychange'));
    expect(t.update).toHaveBeenCalledTimes(1); // too soon
    t.advance(UPDATE_CHECK_MIN_GAP_MS);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(t.update).toHaveBeenCalledTimes(2);
    t.advance(UPDATE_CHECK_MIN_GAP_MS - 1);
    window.dispatchEvent(new Event('online'));
    expect(t.update).toHaveBeenCalledTimes(2);
    t.advance(UPDATE_CHECK_INTERVAL_MS);
    t.tick(); // the 30-minute timer
    expect(t.update).toHaveBeenCalledTimes(3);
  });

  it('does not look while the page is hidden or the device is offline, and never shows an error', async () => {
    const offline = setup({ online: () => false, update: async () => { throw new Error('no network'); } });
    expect(offline.update).not.toHaveBeenCalled();
    const failing = setup({ update: async () => { throw new TypeError('Failed to fetch'); } });
    failing.advance(UPDATE_CHECK_MIN_GAP_MS);
    await expect(Promise.resolve().then(() => failing.tick())).resolves.toBeUndefined();
    const hidden = setup();
    hidden.advance(UPDATE_CHECK_MIN_GAP_MS);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    expect(hidden.update).toHaveBeenCalledTimes(1);
  });

  it('a tap on Atualizar that does not complete is forgotten, so a later update elsewhere does not reload this tab', async () => {
    vi.useFakeTimers();
    try {
      const reload = vi.fn();
      Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
      let callbacks: { onNeedReload?: () => void } = {};
      const registerSW = vi.fn((options) => { callbacks = options; return vi.fn().mockResolvedValue(undefined); });
      const updateSW = registerPraiseServiceWorker(registerSW);
      await updateSW(true); // tapped, but the new worker never took over
      vi.advanceTimersByTime(UPDATE_REQUEST_WINDOW_MS + 1);
      callbacks.onNeedReload?.(); // much later another tab updates
      expect(reload).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('a failed request is forgotten at once', async () => {
    const reload = vi.fn();
    Object.defineProperty(window, 'location', { configurable: true, value: { ...window.location, reload } });
    let callbacks: { onNeedReload?: () => void } = {};
    const registerSW = vi.fn((options) => { callbacks = options; return vi.fn().mockRejectedValue(new Error('no worker')); });
    const updateSW = registerPraiseServiceWorker(registerSW);
    await expect(updateSW(true)).rejects.toThrow('no worker');
    callbacks.onNeedReload?.();
    expect(reload).not.toHaveBeenCalled();
  });
});
