"use client";

import { getToken } from "@/lib/auth-token-store";

/**
 * Browser-side fetch wrapper. Two calling conventions, both supported while
 * the Next.js BFF routes are migrated away gradually:
 *  - a path starting with "/api/..." still hits this app's own (remaining)
 *    Next.js route handlers, same-origin;
 *  - a bare backend-relative path (e.g. "facebook/available-pages") calls
 *    the NestJS backend directly at `NEXT_PUBLIC_API_BASE_URL`.
 * Either way, the stored backend JWT is attached as `Authorization: Bearer`
 * — the remaining Next.js routes now read it off that header too (see
 * `getApiToken()` in `src/lib/api-server.ts`), not off a cookie.
 *
 * Its other job beyond plain fetch: when the backend reports the user's
 * Facebook token as expired/missing (401 + code FACEBOOK_TOKEN_EXPIRED), it
 * emits a window event so a single global banner can prompt a reconnect,
 * instead of every dashboard inventing its own error UI for the same
 * condition.
 */

function resolveUrl(input: string): string {
  if (input.startsWith("/") || /^https?:\/\//i.test(input)) return input;
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
  return `${base}/api/v1/${input}`;
}

export const FACEBOOK_TOKEN_EXPIRED_EVENT = "martech100:facebook-token-expired";
export const FACEBOOK_TOKEN_EXPIRED_CODE = "FACEBOOK_TOKEN_EXPIRED";

export type FacebookTokenExpiredDetail = {
  reason?: "NOT_CONNECTED" | "EXPIRED" | "INVALIDATED";
  message: string;
};

/** The error-shaped fields this client reads off any JSON body it receives. */
type ApiResponseBody =
  | ({
      message?: string;
      error?: string;
      code?: string;
      reason?: FacebookTokenExpiredDetail["reason"];
      details?: string;
    } & Record<string, unknown>)
  | null;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    /** Raw upstream detail, surfaced next to the friendly message. */
    readonly details?: string,
    /** The full parsed error body, for callers that need a field beyond the common ones above. */
    readonly body?: Record<string, unknown> | null,
    readonly retryAfter?: string | null,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /** True when the fix is "reconnect Facebook", not "log in again". */
  get isFacebookTokenExpired() {
    return this.code === FACEBOOK_TOKEN_EXPIRED_CODE;
  }
}

/** Zalo endpoints — the ones whose 503s may just be a nick mid-relogin. */
const ZALO_ENDPOINT = /^\/api\/(zalo|v1\/integrations\/zalo-personal)/;
/**
 * Backend codes raised while a nick logs back in. `ZALO_SESSION_OFFLINE` is
 * one of them: the backend waits the relogin out and only then reports the
 * session as offline, so the code alone cannot tell a nick that is
 * mid-relogin from one that is really gone.
 */
const ZALO_RECONNECT_CODES = ["ZALO_RECONNECTING", "ZALO_SESSION_OFFLINE"];
/** How long a Zalo action waits out a relogin before surfacing the error. */
export const ZALO_RECONNECT_WAIT_MS = 10_000;
const ZALO_RECONNECT_RETRY_MS = 2_000;

/**
 * Every Zalo call waits out a relogin instead of failing on the first 503:
 * a nick in `RECONNECTING` is back within seconds, so sending, reacting,
 * recalling, searching a contact and the group tools all keep working
 * through it rather than making the user redo the action. The retry lives
 * here so every Zalo surface inherits it — see `withZaloReconnectWait`.
 */
export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  if (!ZALO_ENDPOINT.test(input)) return apiFetchOnce<T>(input, init);

  const deadline = Date.now() + ZALO_RECONNECT_WAIT_MS;
  for (;;) {
    try {
      return await apiFetchOnce<T>(input, init);
    } catch (error) {
      const left = deadline - Date.now();
      const retryable =
        error instanceof ApiError && ZALO_RECONNECT_CODES.includes(error.code ?? "");
      if (!retryable || left <= 0) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(ZALO_RECONNECT_RETRY_MS, left)),
      );
    }
  }
}

async function apiFetchOnce<T>(
  input: string,
  init?: RequestInit,
): Promise<T> {
  const token = getToken();
  const isDirectBackendCall = !input.startsWith("/") && !/^https?:\/\//i.test(input);
  const isFormData = init?.body instanceof FormData;
  const response = await fetch(resolveUrl(input), {
    cache: "no-store",
    ...init,
    headers: {
      ...(isDirectBackendCall && !isFormData ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const raw = await response.text();

  // Only 204/205 legitimately carry no body. Anything else that comes back
  // empty, unparseable, or as a bare `null` is a broken response rather than a
  // successful `T`; letting it through would surface much later as "cannot
  // read properties of null" at the first property a caller reads.
  const bodyExpected = response.status !== 204 && response.status !== 205;
  let json: ApiResponseBody = null;
  let unreadable = bodyExpected && raw.trim().length === 0;
  if (raw.trim().length > 0) {
    try {
      json = JSON.parse(raw) as ApiResponseBody;
      if (bodyExpected && json === null) unreadable = true;
    } catch {
      unreadable = true;
    }
  }

  if (!response.ok) {
    const code: string | undefined = json?.code ?? json?.error;
    const message: string =
      input.startsWith("tiktok/") && typeof json?.message === "string"
        ? json.message
        : json?.error && typeof json.error === "string" && !json.code
        ? json.error
        : (json?.message ?? json?.error ?? "Đã có lỗi xảy ra.");

    if (response.status === 403 && input.startsWith("tiktok/") && /^Forbidden(?: resource)?$/i.test(message)) {
      throw new ApiError("Bạn không có quyền thực hiện thao tác này trên TikTok.", response.status, code, json?.details, json);
    }

    if (code === FACEBOOK_TOKEN_EXPIRED_CODE) {
      window.dispatchEvent(
        new CustomEvent<FacebookTokenExpiredDetail>(
          FACEBOOK_TOKEN_EXPIRED_EVENT,
          { detail: { reason: json?.reason, message } },
        ),
      );
    }

    throw new ApiError(message, response.status, code, json?.details, json, response.headers.get("retry-after"));
  }

  if (unreadable) {
    throw new ApiError(
      "Máy chủ trả về phản hồi không đọc được. Hãy thử lại.",
      502,
      "BAD_RESPONSE",
    );
  }

  return json as T;
}
