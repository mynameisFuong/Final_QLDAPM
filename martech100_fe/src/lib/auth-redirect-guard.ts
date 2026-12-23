"use client";
import { channelRequest } from "./channel-context";

/**
 * Many dashboards call `fetch(...)` directly instead of going through
 * `apiFetch`, so a 401 can't be caught in one wrapper. Patch `window.fetch`
 * itself, once, so any 401 from either this app's own remaining `/api/...`
 * routes OR the NestJS backend called directly is first retried against a
 * silently refreshed access token, and only sends the user to /login when
 * that refresh itself fails (expired/already-used refresh token) — except
 * the auth endpoints themselves (a logged-out visitor's own-user check is
 * expected, not a session that just expired) and the Facebook-token-expired
 * case (that's "reconnect Facebook", not "log in again" — see
 * FACEBOOK_TOKEN_EXPIRED_CODE in ./api-client).
 */

import { refreshSessionOnce } from "@/services/authService";
import { FACEBOOK_TOKEN_EXPIRED_CODE } from "./api-client";
import { clearToken, getToken } from "./auth-token-store";

const AUTH_EXEMPT_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/register",
  "/api/v1/auth/refresh",
  "/api/v1/auth/logout",
  "/api/v1/users/me",
]);

let installed = false;

// Module-scoped (not a local inside installAuthRedirectOn401) so the retry
// in handleUnauthorized can call the real fetch directly — going through
// the patched window.fetch again would re-enter handleUnauthorized on a
// second 401 and could loop refresh attempts forever.
let originalFetch: typeof fetch;

export function installAuthRedirectOn401() {
  if (installed || typeof window === "undefined") return;
  installed = true;

  originalFetch = window.fetch.bind(window);

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    // A Request body can only be read once; clone it up front so a retry
    // after a silent refresh still has an unread copy to send.
    const url = resolveUrl(input);
    if (url && (url.origin === window.location.origin || url.origin === backendOrigin())) {
      const context = channelRequest(url);
      if (context) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        headers.set("x-channel-context", context);
        init = { ...init, headers };
      }
    }
    const retryInput = input instanceof Request ? input.clone() : input;
    const response = await originalFetch(input, init);
    if (response.status !== 401) return response;
    return handleUnauthorized(retryInput, init, response);
  };
}

async function handleUnauthorized(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  response: Response,
): Promise<Response> {
  const url = resolveUrl(input);
  if (!url) return response;

  const isOwnApi = url.origin === window.location.origin && url.pathname.startsWith("/api/");
  const isBackendApi = url.origin === backendOrigin();
  if ((!isOwnApi && !isBackendApi) || AUTH_EXEMPT_PATHS.has(url.pathname)) return response;
  if (window.location.pathname.startsWith("/login")) return response;

  const code = await readErrorCode(response);
  if (code === FACEBOOK_TOKEN_EXPIRED_CODE) return response;

  const failedToken = extractBearerToken(input, init);
  const refresh = await refreshSessionOnce(failedToken);
  if (refresh instanceof Response) return refresh.clone();
  if (refresh) {
    const [retryInput, retryInit] = withFreshAuthorization(input, init);
    // originalFetch, not window.fetch — a 401 here must fall through to the
    // logout-and-redirect below, not re-enter this handler and refresh again.
    const retried = await originalFetch(retryInput, retryInit);
    if (retried.status !== 401 || (isOwnApi && url.pathname === "/api/zalo/bulk-campaigns/accounts")) return retried;
  }

  // Session expiry needs a full reload to discard authenticated client state.
  clearToken();
  window.location.assign(new URL("/login", window.location.origin).href);
  return response;
}

function extractBearerToken(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): string | null {
  const header =
    input instanceof Request
      ? input.headers.get("Authorization")
      : new Headers(init?.headers).get("Authorization");
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length) || null;
}

/** Swaps in the just-refreshed access token wherever the original call already carried an Authorization header — a call made without one (none of this app's own code does, but a third party might) stays as-is. */
function withFreshAuthorization(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
): [RequestInfo | URL, RequestInit | undefined] {
  const token = getToken();
  if (!token) return [input, init];

  if (input instanceof Request) {
    if (!input.headers.has("Authorization")) return [input, init];
    const headers = new Headers(init?.headers ?? input.headers);
    headers.set("Authorization", `Bearer ${token}`);
    return [input, { ...init, headers }];
  }

  const headers = new Headers(init?.headers);
  if (!headers.has("Authorization")) return [input, init];
  headers.set("Authorization", `Bearer ${token}`);
  return [input, { ...init, headers }];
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
