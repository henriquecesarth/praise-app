import { beforeEach, describe, expect, it } from 'vitest';
import { clampSpeed, formatSpeed, loadSpeed, speedToPxPerSec, stepSpeed } from './autoScrollSpeed';

describe('auto-scroll speed', () => {
  beforeEach(() => localStorage.clear());

  it('stays between 0,25x and 3x in exact steps of 0,05', () => {
    expect(clampSpeed(0)).toBe(0.25);
    expect(clampSpeed(9)).toBe(3);
    expect(clampSpeed(1.07)).toBe(1.05);
    expect(clampSpeed(Number.NaN)).toBe(1);
    let value = 0.25;
    for (let i = 0; i < 200; i++) value = stepSpeed(value, 1);
    expect(value).toBe(3);
    for (let i = 0; i < 200; i++) value = stepSpeed(value, -1);
    expect(value).toBe(0.25);
    expect(stepSpeed(1, 1)).toBe(1.05);
    expect(stepSpeed(0.7, 1)).toBe(0.75);
  });

  it('is written with a comma and no useless zeros', () => {
    expect(formatSpeed(1)).toBe('1x');
    expect(formatSpeed(0.75)).toBe('0,75x');
    expect(formatSpeed(1.5)).toBe('1,5x');
    expect(formatSpeed(1.05)).toBe('1,05x');
    expect(formatSpeed(3)).toBe('3x');
  });

  it('1x is the former "Média" at 100% and follows the lyric size, so a bigger font never reads slower', () => {
    expect(speedToPxPerSec(1, 17)).toBe(30);
    expect(speedToPxPerSec(2, 17)).toBe(60);
    // twice the lyric, twice the pixels per second: the same lines per second
    expect(speedToPxPerSec(1, 34) / 34).toBeCloseTo(speedToPxPerSec(1, 17) / 17, 10);
    expect(speedToPxPerSec(1, 32)).toBeGreaterThan(speedToPxPerSec(1, 17));
  });

  it('remembers one speed per sheet, and a new sheet starts at the last speed used', () => {
    expect(loadSpeed('a')).toBe(1);
    localStorage.setItem('louvaio_chord_scroll_speed_chord_a', '1.25');
    localStorage.setItem('louvaio_chord_scroll_speed_last', '0.75');
    expect(loadSpeed('a')).toBe(1.25);
    expect(loadSpeed('b')).toBe(0.75);
    localStorage.setItem('louvaio_chord_scroll_speed_chord_b', 'lixo');
    expect(loadSpeed('b')).toBe(0.75);
  });

  it('keeps the speed of each account apart on a shared device', () => {
    localStorage.setItem('louvaio_last_auth_user_id', 'u1');
    localStorage.setItem('louvaio_chord_scroll_speed_chord_a_user_u1', '2');
    expect(loadSpeed('a')).toBe(2);
    localStorage.setItem('louvaio_last_auth_user_id', 'u2');
    expect(loadSpeed('a')).toBe(1);
  });
});
