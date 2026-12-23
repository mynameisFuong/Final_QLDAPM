"use client";

/**
 * Browser-side storage for the NestJS backend's JWT. The backend only
 * accepts `Authorization: Bearer <jwt>` (no cookie support), so the token
 * has to live somewhere client JS can read it to attach that header on
 * every direct-to-backend call.
 */

const TOKEN_KEY = "martech100:access_token";
const REFRESH_TOKEN_KEY = "martech100:refresh_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage unavailable (private mode, quota) — nothing we can do here.
  }
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setRefreshToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(REFRESH_TOKEN_KEY, token);
  } catch {
    // Storage unavailable (private mode, quota) — nothing we can do here.
  }
}

/** Replaces both tokens atomically from a login/refresh response. */
export function setTokens(accessToken: string, refreshToken: string): void {
  setToken(accessToken);
  setRefreshToken(refreshToken);
}

export function clearToken(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(REFRESH_TOKEN_KEY);
    window.sessionStorage.removeItem("martech:channel");
  } catch {
    // Ignore.
  }
}

/**
 * `<img>`/`<video src>` can't carry an `Authorization` header, so a media
 * URL served through one of this app's remaining Next.js routes gets the
 * token appended as `?access_token=` instead — the route reads it as a
 * fallback (see `backendRawFetch` in `src/lib/backend-api.ts`).
 */
export function appendAccessToken(url: string): string {
  const token = getToken();
  if (!token) return url;
  return `${url}${url.includes("?") ? "&" : "?"}access_token=${encodeURIComponent(token)}`;
}
