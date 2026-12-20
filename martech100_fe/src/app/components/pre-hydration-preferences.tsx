"use client";

import { THEME_INIT_SCRIPT } from "../theme-init";
import { LOCALE_INIT_SCRIPT } from "@/i18n/locale-init";

export function PreHydrationPreferences() {
  return (
    <script
      id="pre-hydration-preferences"
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT + LOCALE_INIT_SCRIPT }}
    />
  );
}
