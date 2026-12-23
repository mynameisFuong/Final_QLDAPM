import "server-only";

import { headers } from "next/headers";
import { getClientIp, channelHeaders } from "@/lib/client-ip";

/**
 * Server-side client for the NestJS backend.
 *
 * The browser holds the backend JWT (see `src/lib/auth-token-store.ts`) and
 * attaches it as `Authorization: Bearer` on every call, including calls to
 * this app's own remaining route handlers — so a route handler just reads
 * that header straight off the incoming request and forwards it.
 * `server-only` prevents importing this module from a client component.
 */

/** The error-shaped fields this client reads off any backend JSON body. */
type ApiResponseBody =
  | ({
      message?: string | string[];
      error?: string;
      reason?: string;
      details?: string;
    } & Record<string, unknown>)
  | null;

export class ApiAuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable code from the backend, e.g. FACEBOOK_TOKEN_EXPIRED. */
    readonly code?: string,
    readonly reason?: string,
    /** Raw upstream detail, e.g. Facebook's "Malformed access token". */
    readonly details?: string,
    readonly retryAfter?: string,
  ) {
    super(message);
    this.name = "ApiAuthError";
  }
}

export function getApiBaseUrl(): string {
  const baseUrl = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) {
    throw new Error(
      "Thiếu biến môi trường BACKEND_API_URL — không thể gọi backend.",
    );
  }
  return baseUrl.replace(/\/$/, "");
}

/** Reads the backend JWT the browser attached on this request's `Authorization` header. */
export async function getApiToken(): Promise<string | null> {
  const authHeader = (await headers()).get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  return authHeader.slice("Bearer ".length);
}

/**
 * Calls the backend as the signed-in user. Throws ApiAuthError (preserving
 * the backend's `error` code) on 401/403 so callers can tell "your login
 * expired" apart from "your Facebook token expired".
 */
export async function fetchFromApi<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const apiToken = await getApiToken();
  if (!apiToken) {
    throw new ApiAuthError("Phiên đăng nhập đã hết hạn.", 401, "SESSION_EXPIRED");
  }

  // FormData must set its own Content-Type: the multipart boundary is
  // generated per request, so forcing application/json here would make the
  // backend unable to parse the upload.
  const isFormData = init.body instanceof FormData;

  // Forwarded so the backend's activity log (ApiActivityLogInterceptor, with
  // `trust proxy` enabled) attributes the request to the actual browser that
  // made it, not to this Next.js server.
  const incomingHeaders = await headers();
  const clientIp = getClientIp(incomingHeaders);
  const clientUserAgent = incomingHeaders.get("user-agent");

  // fetch() rejects only when the request never completed at all: the backend
  // is down, the socket dropped mid-flight, DNS or the port is wrong. That is
  // not an ApiAuthError, so without this it escapes `apiErrorResponse` and
  // every route handler falls back to its own generic "could not load X" —
  // which tells nobody that the backend was unreachable. Reading the body can
  // fail the same way once a response has started, so both are wrapped.
  let res: Response;
  let raw: string;
  try {
    res = await fetch(`${getApiBaseUrl()}/api/v1${path}`, {
      ...init,
      headers: {
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...(clientIp ? { "X-Forwarded-For": clientIp } : {}),
        ...(clientUserAgent ? { "User-Agent": clientUserAgent } : {}),
        ...init.headers, ...channelHeaders(incomingHeaders),
        Authorization: `Bearer ${apiToken}`,
      },
      cache: "no-store",
    });
    raw = await res.text();
  } catch (error) {
    // `fetch failed` on its own says nothing; the actionable part is the
    // underlying socket code (ECONNREFUSED, ECONNRESET, UND_ERR_SOCKET ...).
    const code =
      error instanceof Error &&
      typeof error.cause === "object" &&
      error.cause !== null &&
      "code" in error.cause
        ? ` (${String((error.cause as { code: unknown }).code)})`
        : "";
    const cause = `${error instanceof Error ? error.message : String(error)}${code}`;
    // Intermittent by nature, so leave a trace in the server log: without it
    // the next occurrence is just as undiagnosable as the last.
    console.error(`[api] ${init.method ?? "GET"} ${path} không kết nối được: ${cause}`);
    throw new ApiAuthError(
      "Không kết nối được tới máy chủ API. Máy chủ có thể đang khởi động lại — hãy thử lại.",
      503,
      "BACKEND_UNREACHABLE",
      undefined,
      cause,
    );
  }

  // 204/205 are the only statuses that legitimately carry no body. Any other
  // response arriving empty or unparseable is broken — a truncated payload, a
  // proxy error page, a backend restarted mid-request. Handing that back as a
  // successful `T` would give callers a null that only explodes later, at
  // whatever property they happen to read first, far from the real cause.
  const bodyExpected = res.status !== 204 && res.status !== 205;
  let json: ApiResponseBody = null;
  let unreadable = bodyExpected && raw.trim().length === 0;
  if (raw.trim().length > 0) {
    try {
      json = JSON.parse(raw) as ApiResponseBody;
    } catch {
      unreadable = true;
    }
  }

  if (!res.ok) {
    const message =
      (Array.isArray(json?.message) ? json.message.join(" ") : json?.message) ??
      "Yêu cầu tới backend thất bại.";
    throw new ApiAuthError(
      message,
      res.status,
      json?.error,
      json?.reason,
      json?.details,
      res.headers.get("retry-after") ?? undefined,
    );
  }

  if (unreadable) {
    throw new ApiAuthError(
      "Backend trả về phản hồi không đọc được. Backend có thể vừa khởi động lại hoặc kết nối bị ngắt giữa chừng — hãy thử lại.",
      502,
      "BACKEND_BAD_RESPONSE",
    );
  }

  return json as T;
}

/**
 * True when the backend has no such route at all.
 *
 * Distinct from a route that answers 404 for a missing record: use this only
 * on endpoints whose own contract never 404s (a listing that returns an empty
 * array), where the status can only mean the backend predates the feature and
 * has not been rebuilt. Lets a route handler degrade to an empty payload
 * instead of surfacing a dead end the user cannot act on.
 */
export function isBackendRouteMissing(error: unknown): boolean {
  return error instanceof ApiAuthError && error.status === 404;
}

/**
 * Maps a thrown ApiAuthError onto a JSON response for a route handler,
 * preserving the backend's machine-readable code so the browser can tell a
 * Facebook-token problem from a login-session problem. Returns null for
 * anything else, letting the caller handle its own domain errors.
 */
export function apiErrorResponse(error: unknown): Response | null {
  if (!(error instanceof ApiAuthError)) {
    // Returning null hands the caller its own generic message, which replaces
    // whatever actually went wrong. Log it so an unexpected failure is still
    // traceable instead of vanishing behind "không tải được ...".
    console.error("[api] lỗi ngoài dự kiến:", error);
    return null;
  }

  return Response.json(
    {
      error: error.message,
      code: error.code,
      reason: error.reason,
      details: error.details,
    },
    { status: error.status, headers: error.retryAfter ? { "Retry-After": error.retryAfter } : undefined },
  );
}
