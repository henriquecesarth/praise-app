// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useThemePreference } from './themePreference';

function mockSystem(dark: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  vi.stubGlobal('matchMedia', () => ({
    matches: dark,
    addEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: (event: { matches: boolean }) => void) => listeners.delete(fn),
  }));
  return (matches: boolean) => listeners.forEach((fn) => fn({ matches }));
}

describe('useThemePreference', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is light without a saved choice or system preference', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(renderHook(useThemePreference).result.current.darkMode).toBe(false);
  });

  it('follows the system, including later changes', () => {
    const change = mockSystem(true);
    const { result } = renderHook(useThemePreference);
    expect(result.current.darkMode).toBe(true);
    act(() => change(false));
    expect(result.current.darkMode).toBe(false);
    expect(localStorage.getItem('praise_theme_choice')).toBeNull();
  });

  it('keeps the choice made with the toggle', () => {
    const change = mockSystem(false);
    const { result } = renderHook(useThemePreference);
    act(() => result.current.toggleDarkMode());
    act(() => change(false));
    expect(result.current.darkMode).toBe(true);
    expect(localStorage.getItem('praise_theme_choice')).toBe('dark');
  });

  it('ignores the old automatic dark value but keeps an old light one', () => {
    mockSystem(false);
    localStorage.setItem('praise_theme', 'dark');
    expect(renderHook(useThemePreference).result.current.darkMode).toBe(false);
    cleanup();
    mockSystem(true);
    localStorage.setItem('praise_theme', 'light');
    expect(renderHook(useThemePreference).result.current.darkMode).toBe(false);
  });
});
