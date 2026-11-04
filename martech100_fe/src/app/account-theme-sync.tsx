"use client";

import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { getPreferences } from "@/services/settingsService";
import { useTheme } from "./theme";

/**
 * Keeps the locally cached theme aligned with the authenticated account.
 *
 * localStorage is still used for the first paint and for signed-out users,
 * while the account preference becomes authoritative as soon as the current
 * session has been resolved. Keeping this bridge at the root makes the same
 * theme available on every route, not only after visiting Settings.
 */
export function AccountThemeSync() {
  const { user, isLoading } = useAuth();
  const { setMode } = useTheme();

  useEffect(() => {
    if (isLoading || !user) return;

    let cancelled = false;

    getPreferences()
      .then((preferences) => {
        if (!cancelled) setMode(preferences.theme);
      })
      .catch(() => {
        // Keep the locally cached theme when the preferences API is
        // temporarily unavailable. A later reload can synchronize again.
      });

    return () => {
      cancelled = true;
    };
  }, [isLoading, setMode, user]);

  return null;
}
