import { useCallback, useEffect, useState } from 'react';

/** Auto-scroll speed as a multiplier: 1x is the old "Média" (30 px/s on a 17px lyric). */
export const SPEED_MIN = 0.25;
export const SPEED_MAX = 3;
export const SPEED_STEP = 0.05;
export const SPEED_DEFAULT = 1;
export const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** 1x at the reference lyric size (100% = 17px). The speed scales with the lyric, so a bigger font never reads slower. */
const BASE_PX_PER_SEC = 30;
const REFERENCE_LYRIC_PX = 17;

/** Hundredths keep every step exact (0.05 * 3 is not 0.15 in floating point). */
export function clampSpeed(value: number): number {
  if (!Number.isFinite(value)) return SPEED_DEFAULT;
  const hundredths = Math.round(value * 100 / 5) * 5;
  return Math.min(SPEED_MAX, Math.max(SPEED_MIN, hundredths / 100));
}

export function stepSpeed(value: number, direction: 1 | -1): number {
  return clampSpeed(clampSpeed(value) + direction * SPEED_STEP);
}

/** "1x", "0,75x", "1,5x": a comma, no useless zeros. */
export function formatSpeed(value: number): string {
  const text = String(clampSpeed(value));
  return `${text.replace('.', ',')}x`;
}

export function speedToPxPerSec(speed: number, lyricPx: number): number {
  return BASE_PX_PER_SEC * clampSpeed(speed) * (lyricPx / REFERENCE_LYRIC_PX);
}

const LAST_KEY = 'louvaio_chord_scroll_speed_last';
const sheetKey = (id: string) => `louvaio_chord_scroll_speed_chord_${id}`;
function scoped(key: string): string {
  try {
    const user = localStorage.getItem('louvaio_last_auth_user_id');
    return user ? `${key}_user_${user}` : key;
  } catch { return key; }
}
function read(key: string): number | null {
  try {
    const raw = localStorage.getItem(scoped(key));
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampSpeed(parsed) : null;
  } catch { return null; }
}

/** The speed of one sheet on this device; a sheet without its own value starts at the last speed used. */
export function loadSpeed(sheetId: string | undefined): number {
  return (sheetId ? read(sheetKey(sheetId)) : null) ?? read(LAST_KEY) ?? SPEED_DEFAULT;
}

function saveSpeed(sheetId: string | undefined, speed: number) {
  try {
    if (sheetId) localStorage.setItem(scoped(sheetKey(sheetId)), String(speed));
    localStorage.setItem(scoped(LAST_KEY), String(speed));
  } catch { /* private mode or full storage: the speed just is not remembered */ }
}

export function useAutoScrollSpeed(sheetId: string | undefined) {
  const [speed, setSpeedState] = useState(() => loadSpeed(sheetId));
  // Another sheet in the same reader: its own speed (or the last one).
  useEffect(() => { setSpeedState(loadSpeed(sheetId)); }, [sheetId]);
  const setSpeed = useCallback((next: number) => {
    const value = clampSpeed(next);
    setSpeedState(value);
    saveSpeed(sheetId, value);
  }, [sheetId]);
  return [speed, setSpeed] as const;
}
