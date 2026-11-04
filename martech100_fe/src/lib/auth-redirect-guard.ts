"use client";

/**
 * Many dashboards call `fetch(...)` directly instead of going through
 * `apiFetch`, so a 401 can't be caught in one wrapper. Patch `window.fetch`
 * itself, once, so any 401 from either this app's own remaining `/api/...`
 * routes OR the NestJS backend called directly redirects to /login — except
 * the auth endpoints themselves (a logged-out visitor's own-user check is
 * expected, not a session that just expired) and the Facebook-token-expired
 * case (that's "reconnect Facebook", not "log in again" — see
 * FACEBOOK_TOKEN_EXPIRED_CODE in ./api-client).
 */

import { FACEBOOK_TOKEN_EXPIRED_CODE } from "./api-client";
import { clearToken } from "./auth-token-store";

const AUTH_EXEMPT_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/users/me",
]);

let installed = false;

export function installAuthRedirectOn401() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (...args: Parameters<typeof fetch>) => {
    const response = await originalFetch(...args);
    if (response.status === 401) void handleUnauthorized(args[0], response);
    return response;
  };
}

async function handleUnauthorized(input: RequestInfo | URL, response: Response) {
  const url = resolveUrl(input);
  if (!url) return;

  const isOwnApi = url.origin === window.location.origin && url.pathname.startsWith("/api/");
  const isBackendApi = url.origin === backendOrigin();
  if ((!isOwnApi && !isBackendApi) || AUTH_EXEMPT_PATHS.has(url.pathname)) return;
  if (window.location.pathname.startsWith("/login")) return;

  const code = await readErrorCode(response);
  if (code === FACEBOOK_TOKEN_EXPIRED_CODE) return;

  // Session expiry needs a full reload to discard authenticated client state.
  clearToken();
  window.location.assign(new URL("/login", window.location.origin).href);
}

function backendOrigin(): string | null {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL;
  try {
    return base ? new URL(base).origin : null;
  } catch {
    return null;
  }
}

function resolveUrl(input: RequestInfo | URL): URL | null {
  try {
    const url = input instanceof Request ? input.url : input.toString();
    return new URL(url, window.location.origin);
  } catch {
    return null;
  }
}

async function readErrorCode(response: Response): Promise<string | undefined> {
  try {
    const json = await response.clone().json();
    return json?.code ?? json?.error;
  } catch {
    return undefined;
  }
}
