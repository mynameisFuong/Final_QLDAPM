"use client";

import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { getPreferences } from "@/services/settingsService";
import { useLocale } from "@/i18n/LocaleProvider";

/**
 * Keeps the locally cached language aligned with the authenticated account.
 * Mirrors account-theme-sync.tsx: localStorage drives the first paint and
 * signed-out users, while the account preference takes over once the
 * current session has been resolved.
 */
export function AccountLocaleSync() {
  const { user, isLoading } = useAuth();
  const { applyLocale } = useLocale();

  useEffect(() => {
    if (isLoading || !user) return;

    let cancelled = false;

    getPreferences()
      .then((preferences) => {
        if (!cancelled) applyLocale(preferences.language);
      })
      .catch(() => {
        // Keep the locally cached locale when the preferences API is
        // temporarily unavailable. A later reload can synchronize again.
      });

    return () => {
      cancelled = true;
    };
  }, [isLoading, applyLocale, user]);

  return null;
}
