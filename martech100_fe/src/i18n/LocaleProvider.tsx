"use client";

import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { NextIntlClientProvider } from "next-intl";
import { DEFAULT_LOCALE, isLocale, LOCALE_STORAGE_KEY, type Locale } from "./locale-init";
import { getMessages } from "./messages";

type LocaleContextValue = {
  locale: Locale;
  /** Sets the locale and persists it locally. Does NOT write to the server. */
  setLocale: (locale: Locale) => void;
  /**
   * Applies a locale WITHOUT persisting to localStorage — used to adopt the
   * value stored server-side without overwriting it on the way in.
   */
  applyLocale: (locale: Locale) => void;
};

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function useLocale() {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error("useLocale phải được dùng bên trong LocaleProvider.");
  }
  return context;
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);

  useEffect(() => {
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    } catch {}

    // eslint-disable-next-line react-hooks/set-state-in-effect -- adopt what the init script already applied
    setLocaleState(isLocale(stored) ? stored : DEFAULT_LOCALE);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("lang", locale);
  }, [locale]);

  const applyLocale = useCallback((next: Locale) => {
    setLocaleState(next);
  }, []);

  const setLocale = useCallback(
    (next: Locale) => {
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {}
      applyLocale(next);
    },
    [applyLocale],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({ locale, setLocale, applyLocale }),
    [locale, setLocale, applyLocale],
  );

  const messages = useMemo(() => getMessages(locale), [locale]);

  return (
    <LocaleContext.Provider value={value}>
      <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Ho_Chi_Minh">
        {children}
      </NextIntlClientProvider>
    </LocaleContext.Provider>
  );
}
