import { getToken, getRefreshToken, setTokens, clearToken } from "@/lib/auth-token-store";

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface RegisterCredentials {
  username: string;
  email: string;
  password: string;
  otp: string;
}

export interface RequestRegisterOtpInput {
  username: string;
  email: string;
  password: string;
}

export interface OtpRequestResult {
  sent: boolean;
  expiresInSeconds: number;
  retryAfterSeconds: number;
  message?: string;
}

export interface ResetPasswordInput {
  email: string;
  otp: string;
  newPassword: string;
}

export interface AuthUser {
  id: string;
  username: string;
  role: string;
  name: string;
}

export interface AuthResponse {
  user: AuthUser;
}

type BackendUser = { id: string; username: string; email: string; role: string };

function apiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_BASE_URL ?? "").trim().replace(/\/$/, "");
}

// Backend doesn't have a display-name field — the rest of the app has
// always used the username for it (see the old backend-session.ts).
function toAuthUser(user: BackendUser): AuthUser {
  return { id: user.id, username: user.username, role: user.role, name: user.username };
}

async function parseJsonSafely(response: Response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function authenticate(
  path: "auth/login" | "auth/register/verify",
  credentials: LoginCredentials | RegisterCredentials,
): Promise<AuthResponse> {
  const signal = path === "auth/login" ? AbortSignal.timeout(15_000) : undefined;
  const response = await fetch(`${apiBaseUrl()}/api/v1/${path}`, {
    signal,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });
  const json = await parseJsonSafely(response);
  signal?.throwIfAborted();
  if (!response.ok) {
    const message = Array.isArray(json?.message) ? json.message.join(" ") : json?.message;
    // Empty message (no backend-provided text) lets the caller fall back to
    // its own translated string instead of a hardcoded one here.
    throw new Error(message || "");
  }
  setTokens(json.access_token, json.refresh_token);
  return { user: toAuthUser(json.user) };
}

export function login(credentials: LoginCredentials): Promise<AuthResponse> {
  return authenticate("auth/login", credentials);
}

async function postAuthJson<T>(path: string, payload: unknown): Promise<T> {
  const response = await fetch(`${apiBaseUrl()}/api/v1/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = await parseJsonSafely(response);
  if (!response.ok) {
    const message = Array.isArray(json?.message) ? json.message.join(" ") : json?.message;
    throw new Error(message || "");
  }
  return json as T;
}

export function requestRegisterOtp(
  input: RequestRegisterOtpInput,
): Promise<OtpRequestResult> {
  return postAuthJson<OtpRequestResult>("auth/register/request-otp", input);
}

export function register(credentials: RegisterCredentials): Promise<AuthResponse> {
  return authenticate("auth/register/verify", credentials);
}

export function requestPasswordResetOtp(email: string): Promise<OtpRequestResult> {
  return postAuthJson<OtpRequestResult>("auth/forgot-password/request-otp", {
    email,
  });
}

export function resetPassword(input: ResetPasswordInput): Promise<{ reset: boolean }> {
  return postAuthJson<{ reset: boolean }>("auth/forgot-password/reset", input);
}

export async function logout(): Promise<void> {
  const refreshToken = getRefreshToken();
  if (refreshToken) {
    // Best-effort: revoke the refresh token server-side so it can't be
    // replayed after this device logs out. A network failure here must not
    // block logout — the local tokens are cleared either way below.
    try {
      await fetch(`${apiBaseUrl()}/api/v1/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
    } catch {
      // Ignore — backend unreachable is not this call's problem.
    }
  }
  clearToken();
}

/**
 * Exchanges the stored refresh token for a new access + refresh token pair.
 * Used by `auth-redirect-guard.ts` to silently recover from an expired
 * access token instead of bouncing the user to /login. Returns false (and
 * clears local tokens) when the refresh token itself is missing, expired, or
 * already used — the caller should then redirect to /login for real.
 */
export async function refreshSession(): Promise<boolean | Response> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return false;

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl()}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
  } catch {
    // Backend unreachable: don't clear tokens on a transient network blip —
    // let the caller fail this one request and try again later.
    return new Response(null, { status: 503 });
  }

  if (!response.ok) {
    if (response.status !== 401 && response.status !== 403) return response;
    clearToken();
    return false;
  }

  const json = await parseJsonSafely(response);
  if (!json?.access_token || !json?.refresh_token) {
    return new Response(null, { status: 502 });
  }

  setTokens(json.access_token, json.refresh_token);
  return true;
}

const REFRESH_LOCK_NAME = "martech100:auth-refresh";

function hasNewerToken(failedAccessToken?: string | null): boolean {
  if (!failedAccessToken) return false;
  const current = getToken();
  return Boolean(current && current !== failedAccessToken);
}

async function withCrossTabRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    return locks.request(REFRESH_LOCK_NAME, fn);
  }
  return fn();
}

/**
 * Dedupes concurrent refreshes both within this tab (in-memory promise) and
 * across browser tabs (Web Locks API), and skips calling `/auth/refresh` if
 * `localStorage` already holds a fresher access token than the one that 401'd.
 */
let inFlightRefresh: Promise<boolean | Response> | null = null;
export async function refreshSessionOnce(
  failedAccessToken?: string | null,
): Promise<boolean | Response> {
  if (hasNewerToken(failedAccessToken)) return true;

  if (!inFlightRefresh) {
    inFlightRefresh = withCrossTabRefreshLock(async () => {
      if (hasNewerToken(failedAccessToken)) return true;
      return refreshSession();
    }).finally(() => {
      inFlightRefresh = null;
    });
  }

  const result = await inFlightRefresh;
  if (result === false && hasNewerToken(failedAccessToken)) return true;
  return result;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  let token = getToken();
  if (!token) {
    if (!getRefreshToken()) return null;
    const refreshed = await refreshSessionOnce();
    if (refreshed !== true) return null;
    token = getToken();
    if (!token) return null;
  }

  const fetchMe = (accessToken: string) =>
    fetch(`${apiBaseUrl()}/api/v1/users/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });

  let response: Response;
  try {
    response = await fetchMe(token);
  } catch {
    return null;
  }

  if (response.status === 401) {
    const refreshed = await refreshSessionOnce(token);
    if (refreshed !== true) {
      if (refreshed === false) clearToken();
      return null;
    }
    const freshToken = getToken();
    if (!freshToken) return null;
    try {
      response = await fetchMe(freshToken);
    } catch {
      return null;
    }
    if (response.status === 401) {
      clearToken();
      return null;
    }
  }

  if (!response.ok) return null;
  const json = await parseJsonSafely(response);
  return json ? toAuthUser(json) : null;
}
