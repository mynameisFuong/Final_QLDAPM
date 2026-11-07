import { apiFetch } from "@/lib/api-client";
import type { ThemeMode } from "@/app/theme";

export type FacebookLinkStatus = {
  connected: boolean;
  fbUserId: string | null;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
  expiresAt: string | null;
  isValid: boolean;
  isExpired: boolean;
  daysUntilExpiry: number | null;
  connectedAt: string | null;
};

export type UserPreferences = {
  theme: ThemeMode;
  language: "vi" | "en";
  timezone: string;
  notifyTokenExpiry: boolean;
};

export function getFacebookStatus() {
  return apiFetch<FacebookLinkStatus>("settings/facebook");
}

export function disconnectFacebook() {
  return apiFetch<{ disconnected: boolean }>(
    "settings/facebook/disconnect",
    { method: "DELETE" },
  );
}

/** Returns the Facebook OAuth dialog URL to navigate the browser to. */
export function getFacebookAuthorizeUrl() {
  return apiFetch<{ url: string; state: string }>(
    "settings/facebook/authorize-url",
  );
}

/**
 * Connect or replace the Facebook token by pasting it in. Upserts, so it
 * doubles as "update my token" for an already-linked account.
 */
export function connectFacebookToken(userAccessToken: string) {
  return apiFetch<FacebookLinkStatus>("settings/facebook/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userAccessToken }),
  });
}

export function getPreferences() {
  return apiFetch<UserPreferences>("settings/preferences");
}

export function updatePreferences(patch: Partial<UserPreferences>) {
  return apiFetch<UserPreferences>("settings/preferences", {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}
