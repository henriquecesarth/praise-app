import { describe, expect, it, vi } from 'vitest';

describe('preload_error (loaded before anything else)', () => {
  it('remembers a failed lazy import and announces it, without importing anything dynamically', async () => {
    const heard = vi.fn();
    window.addEventListener('praise:pwa-stale', heard);
    const { isStale } = await import('./preload_error');
    expect(isStale()).toBe(false);
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(isStale()).toBe(true);
    expect(heard).toHaveBeenCalledOnce();
    window.removeEventListener('praise:pwa-stale', heard);
  });
});
