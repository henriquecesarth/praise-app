/**
 * One layout rule for every surface that draws chords over a lyric (visual editor, reader, fullscreen reader,
 * rehearsal sheet, PDF): the chord sits over its syllable and never widens the lyric; space is opened before a
 * cell only where two chords would touch (`chordLeadPads`, tied to the Dart port by `chordSpacing` in
 * `shared/fixtures/chord-editing-v1.json`). This module measures the rendered cells and applies that function.
 *
 * Markup contract, per line: an element with `data-chord-line`; inside it, in reading order, elements with
 * `data-chord-cell` and a unique `data-chord-key`. A cell holds (or is) an element with `data-chord-text`
 * (the lyric it covers) and optionally an element with `data-chord-tier` (the chord and notes drawn above it).
 * The pad is applied by the caller as `margin-left` from the returned map.
 */
import { flushSync } from 'react-dom';
import { createElement, useLayoutEffect, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import { chordPlacement } from './smart_chord_editing';

/** Space kept between two chords in the reader, in CSS px: half the lyric font size. */
export function readerChordGap(fontSizePx: number): number {
  return Math.max(2, fontSizePx * 0.5);
}

/** Splits `items` into words: a word ends after the item for which `endsWord` is true (the rest form the last word). */
export function groupWords<T>(items: readonly T[], endsWord: (item: T) => boolean): T[][] {
  const words: T[][] = [];
  let current: T[] = [];
  for (const item of items) {
    current.push(item);
    if (endsWord(item)) { words.push(current); current = []; }
  }
  if (current.length > 0) words.push(current);
  return words;
}

function within(cell: HTMLElement, selector: string): HTMLElement | null {
  return cell.matches(selector) ? cell : cell.querySelector<HTMLElement>(selector);
}

/**
 * Measures every `[data-chord-line]` under `root` and returns, per `data-chord-key` that needs it, the space (px) opened
 * before the cell (positive) or, inside a word, the distance (negative, `-px`) the chord alone moves to the right.
 */
export function measureChordPads(root: HTMLElement, gap: number): Record<string, number> {
  const next: Record<string, number> = {};
  root.querySelectorAll<HTMLElement>('[data-chord-line]').forEach(lineEl => {
    // A line that is not laid out (jsdom, display:none) has no widths to go by.
    if (lineEl.offsetWidth === 0) return;
    const cells = [...lineEl.querySelectorAll<HTMLElement>('[data-chord-cell]')];
    const slots = cells.map(cell => {
      const tier = within(cell, '[data-chord-tier]');
      const inWord = cell.previousElementSibling?.hasAttribute('data-chord-cell') === true && cell.parentElement?.hasAttribute('data-chord-word') === true;
      return { width: within(cell, '[data-chord-text]')?.offsetWidth ?? 0, tier: tier ? tier.offsetWidth : null, inWord };
    });
    const { pads, shifts } = chordPlacement(slots, gap);
    cells.forEach((cell, index) => {
      const key = cell.dataset.chordKey;
      if (!key) return;
      if (pads[index] > 0) next[key] = Math.ceil(pads[index] * 2) / 2;
      else if (shifts[index] > 0) next[key] = -Math.ceil(shifts[index] * 2) / 2;
    });
  });
  return next;
}

/**
 * Pads per cell key for the lines under `rootRef`, re-measured after every render and once the web fonts are ready
 * (the widths depend on them).
 */
export function useChordLeadPads(rootRef: RefObject<HTMLElement>, gap: number): Record<string, number> {
  const [pads, setPads] = useState<Record<string, number>>({});
  const apply = (next: Record<string, number>) => setPads(previous => {
    const keys = Object.keys(next);
    return keys.length === Object.keys(previous).length && keys.every(key => previous[key] === next[key]) ? previous : next;
  });
  useLayoutEffect(() => {
    if (rootRef.current) apply(measureChordPads(rootRef.current, gap));
  });
  useLayoutEffect(() => {
    let cancelled = false;
    // Fonts can arrive after the first render (a font picked in the settings, a slow load): measure again, and flush
    // right away so that a PDF capture started afterwards sees the final spacing.
    const remeasure = () => {
      if (cancelled || !rootRef.current) return;
      const next = measureChordPads(rootRef.current, gap);
      flushSync(() => apply(next));
    };
    const fonts = (document as Document & { fonts?: { ready?: Promise<unknown>; addEventListener?: (type: string, listener: () => void) => void; removeEventListener?: (type: string, listener: () => void) => void } }).fonts;
    fonts?.ready?.then(remeasure, () => undefined);
    fonts?.addEventListener?.('loadingdone', remeasure);
    return () => { cancelled = true; fonts?.removeEventListener?.('loadingdone', remeasure); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gap]);
  return pads;
}

/** Wraps consecutive cell nodes into whole-word boxes that never break inside; `endsWord[i]` says node i closes its word. */
export function chordWords(nodes: readonly ReactNode[], endsWord: readonly boolean[], keyPrefix = 'word'): ReactElement[] {
  return groupWords(nodes.map((node, index) => ({ node, ends: endsWord[index] })), item => item.ends).map((word, index) =>
    createElement('span', { key: `${keyPrefix}-${index}`, 'data-chord-word': '', style: { display: 'inline-flex', whiteSpace: 'nowrap' } },
      ...word.map(item => item.node)));
}
