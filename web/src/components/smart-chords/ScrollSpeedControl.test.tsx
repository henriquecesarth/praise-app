import { render, screen, fireEvent, act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SmartChordReader } from './SmartChordReader';
import { openAa } from './chord-screens.test-helpers';

function pageScroll(documentHeight: number, windowHeight: number) {
  let y = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: windowHeight });
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: documentHeight });
  vi.spyOn(window, 'scrollTo').mockImplementation(((arg: ScrollToOptions | number, top?: number) => {
    y = typeof arg === 'object' ? (arg.top ?? 0) : (top ?? 0);
  }) as typeof window.scrollTo);
  return { get: () => y };
}

function reader(extra: { printFontSize?: number; speedKey?: string } = {}) {
  return render(
    <SmartChordReader
      title="Bondade" selectedArtistName="Isaías" originalKey="G" currentKeyTransposed="G"
      content={'[G]Te amo Deus, Tua [C]graça nunca falha\n'.repeat(60)} semitones={0} sheetFontFamily="monospace"
      printFontSize={extra.printFontSize ?? 13} pdfFontSize={12} chordLineSpacingPx={0}
      setSemitones={vi.fn()} setPrintFontSize={vi.fn()} handleChordLineSpacingChange={vi.fn().mockResolvedValue(undefined)}
      handleFontFamilyChange={vi.fn()} isActive speedKey={extra.speedKey}
    />,
  );
}

describe('auto-scroll speed control', () => {
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('replaces the three buttons: value, slider 0,25x–3x in 0,05 steps, − and +, and the usual speeds', () => {
    reader();
    openAa();
    expect(screen.queryByTestId('auto-scroll-speed-slow')).toBeNull();
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('1x');
    const range = screen.getByTestId('auto-scroll-speed-range') as HTMLInputElement;
    expect([range.min, range.max, range.step]).toEqual(['0.25', '3', '0.05']);
    fireEvent.click(screen.getByTestId('auto-scroll-speed-plus'));
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('1,05x');
    fireEvent.click(screen.getByTestId('auto-scroll-speed-minus'));
    fireEvent.click(screen.getByTestId('auto-scroll-speed-minus'));
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('0,95x');
    fireEvent.change(range, { target: { value: '1.25' } });
    expect(screen.getByTestId('auto-scroll-speed-preset-1-25')).toHaveAttribute('aria-pressed', 'true');
    for (const [id, text] of [['0-5', '0,5x'], ['0-75', '0,75x'], ['1', '1x'], ['1-25', '1,25x'], ['1-5', '1,5x'], ['2', '2x']]) {
      fireEvent.click(screen.getByTestId(`auto-scroll-speed-preset-${id}`));
      expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent(text);
    }
    fireEvent.change(range, { target: { value: '99' } });
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('3x');
    expect(screen.getByTestId('auto-scroll-speed-plus')).toBeDisabled();
  });

  it('announces "Velocidade 1,25x" to a screen reader', () => {
    reader();
    openAa();
    fireEvent.click(screen.getByTestId('auto-scroll-speed-preset-1-25'));
    expect(screen.getByRole('slider', { name: 'Velocidade da rolagem' })).toHaveAttribute('aria-valuetext', 'Velocidade 1,25x');
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('Velocidade 1,25x');
    // buttons and presets keep the focus, so they speak through the live region; the slider drag does not flood it
    expect(screen.getByTestId('auto-scroll-speed-spoken')).toHaveTextContent('Velocidade 1,25x');
    fireEvent.change(screen.getByRole('slider'), { target: { value: '1.5' } });
    expect(screen.getByTestId('auto-scroll-speed-spoken')).toHaveTextContent('Velocidade 1,25x');
  });

  it('the bar stays while the speed panel is open during auto-scroll, and Escape on its button closes the panel without stopping the scroll', () => {
    pageScroll(5000, 800);
    reader();
    fireEvent.click(screen.getByTestId('auto-scroll-start'));
    act(() => { vi.advanceTimersByTime(100); });
    const bar = screen.getByTestId('reader-floating-bar');
    // hidden while it scrolls by itself
    expect(bar).toHaveAttribute('data-bar-hidden', 'true');
    fireEvent.pointerMove(window, { pointerType: 'mouse', movementX: 5, movementY: 5 });
    fireEvent.click(screen.getByTestId('reader-speed'));
    expect(screen.getByTestId('reader-speed-panel')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(6000); });
    expect(bar).toHaveAttribute('data-bar-hidden', 'false');
    fireEvent.keyDown(screen.getByTestId('reader-speed'), { key: 'Escape' });
    expect(screen.queryByTestId('reader-speed-panel')).toBeNull();
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'playing');
  });

  it('shows the speed button in the bar only while scrolling or paused, and it opens the same control', () => {
    pageScroll(5000, 800);
    reader();
    expect(screen.queryByTestId('reader-speed')).toBeNull();
    fireEvent.click(screen.getByTestId('auto-scroll-start'));
    expect(screen.getByTestId('reader-speed')).toHaveTextContent('1x');
    expect(screen.getByTestId('reader-speed')).toHaveAccessibleName('Velocidade 1x');
    fireEvent.click(screen.getByTestId('auto-scroll-pause'));
    expect(screen.getByTestId('reader-speed')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('reader-speed'));
    fireEvent.click(screen.getByTestId('reader-speed-control-preset-1-5'));
    expect(screen.getByTestId('reader-speed')).toHaveTextContent('1,5x');
    // the panel is open and the bar stays
    expect(screen.getByTestId('reader-floating-bar')).toHaveAttribute('data-bar-hidden', 'false');
  });

  it('changes the speed on the fly without stopping, and moves smoothly even at 0,25x', () => {
    const page = pageScroll(5000, 800);
    reader();
    fireEvent.click(screen.getByTestId('auto-scroll-start'));
    act(() => { vi.advanceTimersByTime(2000); });
    const at1x = page.get();
    expect(at1x).toBeGreaterThan(50); // ~60px in 2s at 30px/s
    fireEvent.click(screen.getByTestId('reader-speed'));
    fireEvent.click(screen.getByTestId('reader-speed-control-preset-2'));
    expect(screen.getByTestId('dedicated-chord-reader')).toHaveAttribute('data-autoscroll-state', 'playing');
    const before = page.get();
    act(() => { vi.advanceTimersByTime(2000); });
    expect(page.get() - before).toBeGreaterThan((at1x) * 1.8);
    // 0,25x: 7,5px/s, so the page advances in sub-pixel frames and still arrives
    fireEvent.change(screen.getByTestId('reader-speed-control-range'), { target: { value: '0.25' } });
    const slowStart = page.get();
    act(() => { vi.advanceTimersByTime(4000); });
    expect(page.get() - slowStart).toBeGreaterThan(25);
    expect(page.get() - slowStart).toBeLessThan(35);
  });

  it('covers the same distance whatever the screen refresh rate', () => {
    const run = (frameMs: number) => {
      const page = pageScroll(5000, 800);
      let now = 0;
      const callbacks: Array<() => void> = [];
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      vi.spyOn(window, 'requestAnimationFrame').mockImplementation(((cb: FrameRequestCallback) => { callbacks.push(() => cb(now)); return callbacks.length; }) as typeof window.requestAnimationFrame);
      vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
      const { unmount } = reader();
      fireEvent.click(screen.getByTestId('auto-scroll-start'));
      for (let t = 0; t < 3000; t += frameMs) { now += frameMs; callbacks.splice(0).forEach(fn => act(() => fn())); }
      const distance = page.get();
      unmount();
      vi.restoreAllMocks();
      return distance;
    };
    const at60 = run(1000 / 60);
    const at120 = run(1000 / 120);
    expect(Math.abs(at60 - at120)).toBeLessThan(1.5);
    expect(at60).toBeGreaterThan(80); // 3s at 30px/s
  });

  it('a bigger font never makes the song pass slower: the page moves in proportion to the lyric', () => {
    const distance = (fontSize: number) => {
      const page = pageScroll(9000, 800);
      const { unmount } = reader({ printFontSize: fontSize });
      fireEvent.click(screen.getByTestId('auto-scroll-start'));
      act(() => { vi.advanceTimersByTime(3000); });
      const value = page.get();
      unmount();
      return value;
    };
    const small = distance(13);
    const big = distance(24);
    expect(big).toBeGreaterThan(small * 1.5);
  });

  it('remembers the speed per sheet on this device and a new sheet starts at the last one', () => {
    const first = reader({ speedKey: 'cifra-a' });
    openAa();
    fireEvent.click(screen.getByTestId('auto-scroll-speed-preset-0-75'));
    first.unmount();
    const same = reader({ speedKey: 'cifra-a' });
    openAa();
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('0,75x');
    same.unmount();
    reader({ speedKey: 'cifra-b' });
    openAa();
    expect(screen.getByTestId('auto-scroll-speed-value')).toHaveTextContent('0,75x');
    fireEvent.click(screen.getByTestId('auto-scroll-speed-preset-2'));
    expect(localStorage.getItem('louvaio_chord_scroll_speed_chord_cifra-a')).toBe('0.75');
    expect(localStorage.getItem('louvaio_chord_scroll_speed_chord_cifra-b')).toBe('2');
  });
});
