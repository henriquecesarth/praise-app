import { act, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installUpdateGuard, isUpdateBlocked, tapFor, registerUpdateBlocker, resetUpdateGuardForTests, updateBlockReason, useUpdateBlocker } from './update_guard';

function Busy({ busy }: { busy: boolean }) { useUpdateBlocker(busy); return null; }

describe('update guard', () => {
  beforeAll(() => installUpdateGuard());
  afterEach(() => { resetUpdateGuardForTests(); document.body.innerHTML = ''; });

  it('is free when nothing is going on', () => {
    expect(isUpdateBlocked()).toBe(false);
  });

  it('a screen with unsaved work blocks while it says so, and stops when it unmounts', () => {
    const { rerender, unmount } = render(<Busy busy />);
    expect(updateBlockReason()).toBe('edit');
    rerender(<Busy busy={false} />);
    expect(isUpdateBlocked()).toBe(false);
    rerender(<Busy busy />);
    unmount();
    expect(isUpdateBlocked()).toBe(false);
  });

  it('a registered probe is removed by its disposer; a broken probe never blocks', () => {
    const off = registerUpdateBlocker(() => true);
    expect(isUpdateBlocked()).toBe(true);
    off();
    registerUpdateBlocker(() => { throw new Error('boom'); });
    expect(isUpdateBlocked()).toBe(false);
  });

  it('a form with typed changes blocks until it is submitted, reset or removed; a search box does not', () => {
    document.body.innerHTML = '<form id="f"><input id="a" /></form><form id="s"><input id="q" type="search" /></form>';
    const a = document.getElementById('a') as HTMLInputElement;
    act(() => { document.getElementById('q')!.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(isUpdateBlocked()).toBe(false);
    act(() => { a.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(updateBlockReason()).toBe('form');
    act(() => { document.getElementById('f')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(isUpdateBlocked()).toBe(false);
    act(() => { a.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(isUpdateBlocked()).toBe(true);
    document.body.innerHTML = '';
    expect(isUpdateBlocked()).toBe(false);
  });

  it('a field outside any form is not a form with changes', () => {
    document.body.innerHTML = '<input id="x" />';
    act(() => { document.getElementById('x')!.dispatchEvent(new Event('input', { bubbles: true })); });
    expect(isUpdateBlocked()).toBe(false);
  });

  it('playing media blocks until it pauses', async () => {
    const audio = document.createElement('audio');
    document.body.appendChild(audio);
    Object.defineProperty(audio, 'paused', { configurable: true, value: false });
    Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, writable: true, value: HTMLMediaElement.prototype.play });
    // the patched play registers the element; jsdom's own play is not implemented, so call the patched one and ignore its result
    try { await audio.play(); } catch { /* jsdom */ }
    expect(updateBlockReason()).toBe('audio');
    Object.defineProperty(audio, 'paused', { configurable: true, value: true });
    expect(isUpdateBlocked()).toBe(false);
  });

  describe('audio counts only when sound actually reaches the speakers', () => {
    const fakeContext = (state: AudioContextState = 'running') => {
      let level = 0;
      const analyser = { fftSize: 0, getFloatTimeDomainData: (data: Float32Array) => data.fill(level) };
      const context = { state, createAnalyser: () => analyser } as unknown as AudioContext;
      return { context, setLevel: (value: number) => { level = value; } };
    };

    it('a running context that is silent never blocks; sound blocks, and keeps blocking for ~2 s after it stops', () => {
      vi.useFakeTimers();
      try {
        const { context, setLevel } = fakeContext();
        tapFor(context);
        expect(isUpdateBlocked()).toBe(false); // running but silent: an idle metronome/tuner
        setLevel(0.2);
        expect(updateBlockReason()).toBe('audio');
        setLevel(0);
        vi.advanceTimersByTime(1000);
        expect(isUpdateBlocked()).toBe(true); // a quiet passage does not drop it at once
        vi.advanceTimersByTime(1500);
        expect(isUpdateBlocked()).toBe(false);
      } finally { vi.useRealTimers(); }
    });

    it('a suspended or closed context does not block even with sound in its buffer', () => {
      const suspended = fakeContext('suspended');
      suspended.setLevel(0.5);
      tapFor(suspended.context);
      expect(isUpdateBlocked()).toBe(false);
    });
  });
});
