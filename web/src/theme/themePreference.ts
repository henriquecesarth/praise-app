import { useEffect, useState } from 'react';

export type ThemeChoice = 'light' | 'dark';

const CHOICE_KEY = 'praise_theme_choice';
/** Written on every load by older versions, so only 'light' proves a user choice. */
const LEGACY_KEY = 'praise_theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export function readThemeChoice(): ThemeChoice | null {
  const saved = localStorage.getItem(CHOICE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  return localStorage.getItem(LEGACY_KEY) === 'light' ? 'light' : null;
}

const darkQuery = () => window.matchMedia?.(DARK_QUERY);

/** The user's choice wins; otherwise follow the system, and light when it says nothing. */
export function useThemePreference() {
  const [choice, setChoice] = useState<ThemeChoice | null>(readThemeChoice);
  const [systemDark, setSystemDark] = useState(() => darkQuery()?.matches ?? false);

  useEffect(() => {
    const query = darkQuery();
    if (!query?.addEventListener) return;
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const darkMode = choice ? choice === 'dark' : systemDark;

  const toggleDarkMode = () => {
    const next: ThemeChoice = darkMode ? 'light' : 'dark';
    localStorage.setItem(CHOICE_KEY, next);
    setChoice(next);
  };

  return { darkMode, toggleDarkMode };
}
