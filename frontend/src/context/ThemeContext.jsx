import { createContext, useCallback, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext(null);

function getStorageKey(userKey) {
  return `medifind-theme:${userKey || 'guest'}`;
}

function getInitialTheme(userKey) {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(getStorageKey(userKey));
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
  return 'light';
}

export function ThemeProvider({ children, initialUserKey = 'guest' }) {
  const [userKey, setUserKey] = useState(initialUserKey);
  const [theme, setThemeState] = useState(() => getInitialTheme(initialUserKey));

  useEffect(() => {
    setThemeState(getInitialTheme(userKey));
  }, [userKey]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      window.localStorage.setItem(getStorageKey(userKey), theme);
      window.localStorage.setItem('medifind-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme, userKey]);

  const setTheme = useCallback((nextTheme) => {
    setThemeState(nextTheme === 'dark' ? 'dark' : 'light');
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        isDark: theme === 'dark',
        setTheme,
        toggleTheme,
        userKey,
        setUserKey,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
