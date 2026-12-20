import { useState, useEffect } from 'react';

export type Theme = 'light' | 'dark' | 'contrast';
const KEY = 'app-theme';
const VALID: Theme[] = ['light', 'dark', 'contrast'];

/** At start-up: a reload on any screen keeps the chosen theme (not only once the side menu has opened). */
export function applyStoredTheme() {
  try {
    const stored = localStorage.getItem(KEY) as Theme;
    if (VALID.includes(stored)) document.documentElement.setAttribute('data-theme', stored);
  } catch {
    /* storage unavailable: the default theme */
  }
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(() => {
    const stored = localStorage.getItem(KEY) as Theme;
    return VALID.includes(stored) ? stored : 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(KEY, theme);
  }, [theme]);

  const setTheme = (t: Theme) => setThemeState(t);
  const toggleTheme = () => setThemeState(t => (t === 'light' ? 'dark' : 'light'));

  return { theme, setTheme, toggleTheme };
}
