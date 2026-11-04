"use client";

import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { THEME_STORAGE_KEY } from "./theme-init";

/** What the user picked. `system` defers to the OS preference. */
export type ThemeMode = "light" | "dark" | "system";
/** What is actually painted — `system` is always resolved to one of these. */
export type Theme = "light" | "dark";

export function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark" || value === "system";
}

type ThemeContextValue = {
  /** The resolved theme currently painted. */
  theme: Theme;
  /** The user's choice, which may be `system`. */
  mode: ThemeMode;
  /** Sets the mode and persists it locally. Does NOT write to the server. */
  setMode: (mode: ThemeMode) => void;
  /**
   * Applies a mode WITHOUT persisting to localStorage — used to adopt the
   * value stored server-side without overwriting it on the way in.
   */
  applyMode: (mode: ThemeMode) => void;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme phải được dùng bên trong ThemeProvider.");
  }
  return context;
}

function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>("system");
  const [theme, setThemeState] = useState<Theme>("dark");

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(THEME_STORAGE_KEY);
    } catch {}

    const initialMode: ThemeMode = isThemeMode(stored) ? stored : "system";
    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt what the init script already applied
    setModeState(initialMode);
    setThemeState(initialMode === "system" ? systemTheme() : initialMode);
  }, []);

  // Only `system` mode tracks the OS; an explicit choice must stay put.
  useEffect(() => {
    if (mode !== "system") return;

    const media = window.matchMedia("(prefers-color-scheme: light)");
    const followSystem = (event: MediaQueryListEvent) =>
      setThemeState(event.matches ? "light" : "dark");

    media.addEventListener("change", followSystem);
    return () => media.removeEventListener("change", followSystem);
  }, [mode]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const applyMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    setThemeState(next === "system" ? systemTheme() : next);
  }, []);

  const setMode = useCallback(
    (next: ThemeMode) => {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      applyMode(next);
    },
    [applyMode],
  );

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      mode,
      setMode,
      applyMode,
      setTheme: (next: Theme) => setMode(next),
      // The header toggle is a two-state control: flip to the opposite of
      // what is on screen, which also pins the choice away from `system`.
      toggleTheme: () => setMode(theme === "dark" ? "light" : "dark"),
    }),
    [theme, mode, setMode, applyMode],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}
