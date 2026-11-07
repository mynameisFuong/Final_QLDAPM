export const LOCALE_STORAGE_KEY = "app-locale";

export const SUPPORTED_LOCALES = ["vi", "en"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

export function isLocale(value: unknown): value is Locale {
  return value === "vi" || value === "en";
}

export const DEFAULT_LOCALE: Locale = "vi";

// Runs before hydration so the first painted frame already has the right
// `lang` attribute — mirrors theme-init.ts's approach for dark mode.
export const LOCALE_INIT_SCRIPT = `
try {
  var stored = localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)});
  var locale = (stored === "vi" || stored === "en") ? stored : ${JSON.stringify(DEFAULT_LOCALE)};
  document.documentElement.setAttribute("lang", locale);
} catch (e) {}
`;
