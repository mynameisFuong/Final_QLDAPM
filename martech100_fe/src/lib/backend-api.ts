import "server-only";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getClientIp, channelHeaders } from "./client-ip";

export class BackendError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

export function isBackendConfigured() {
  return Boolean(process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL);
}

async function getBearerToken(): Promise<string | undefined> {
  const authHeader = (await headers()).get("authorization");
  return authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : undefined;
}

export async function backendFetch<T>(path: string, init: RequestInit = {}, options: { public?: boolean; token?: string } = {}): Promise<T> {
  const baseUrl = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) throw new BackendError("Chưa cấu hình BACKEND_API_URL để đọc dữ liệu từ database.", 503);
  const token = options.token || (!options.public ? await getBearerToken() : undefined);
  if (!options.public && !token) throw new BackendError("Vui lòng đăng nhập bằng tài khoản backend để đọc dữ liệu đã lưu.", 401);
  const prefix = (process.env.BACKEND_API_PREFIX || "api/v1").replace(/^\/+|\/+$/g, "");
  const url = `${baseUrl.replace(/\/$/, "")}/${prefix}/${path.replace(/^\//, "")}`;
  // Forwarded so the backend's activity log (ApiActivityLogInterceptor, with
  // `trust proxy` enabled) attributes the request to the actual browser that
  // made it, not to this Next.js server.
  const incomingHeaders = await headers();
  const clientIp = getClientIp(incomingHeaders);
  const clientUserAgent = incomingHeaders.get("user-agent");
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store", signal: init.signal || AbortSignal.timeout(60_000), headers: { "Content-Type": "application/json", ...(clientIp ? { "X-Forwarded-For": clientIp } : {}), ...(clientUserAgent ? { "User-Agent": clientUserAgent } : {}), ...init.headers, ...channelHeaders(incomingHeaders), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  } catch { throw new BackendError("Không kết nối được backend. Vui lòng kiểm tra dịch vụ và database.", 503); }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof payload?.message === "string" ? payload.message : typeof payload?.error === "string" ? payload.error : "Không thể đọc dữ liệu từ backend.";
    throw new BackendError(message, response.status);
  }
  return payload as T;
}

export async function backendRawFetch(
  path: string,
  init: RequestInit = {},
  options: { token?: string } = {},
): Promise<Response> {
  const baseUrl = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!baseUrl) throw new BackendError("Chưa cấu hình BACKEND_API_URL để đọc dữ liệu từ database.", 503);
  // <img>/<video src> can't carry an Authorization header, so routes that
  // serve a media element read the token off a `?access_token=` query param
  // instead and forward it here through `options.token`.
  const token = options.token || (await getBearerToken());
  if (!token) throw new BackendError("Vui lòng đăng nhập bằng tài khoản backend để đọc dữ liệu đã lưu.", 401);
  const prefix = (process.env.BACKEND_API_PREFIX || "api/v1").replace(/^\/+|\/+$/g, "");
  const url = `${baseUrl.replace(/\/$/, "")}/${prefix}/${path.replace(/^\//, "")}`;
  const incomingHeaders = await headers();
  const clientIp = getClientIp(incomingHeaders);
  const clientUserAgent = incomingHeaders.get("user-agent");
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      signal: init.signal || AbortSignal.timeout(300_000),
      headers: {
        ...(clientIp ? { "X-Forwarded-For": clientIp } : {}),
        ...(clientUserAgent ? { "User-Agent": clientUserAgent } : {}),
        ...init.headers, ...channelHeaders(incomingHeaders),
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    throw new BackendError("Không kết nối được backend để phát nội dung TikTok.", 503);
  }
}

export async function backendRoute(action: () => Promise<unknown>) {
  try { return NextResponse.json(await action(), { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return NextResponse.json({ error: error instanceof BackendError ? error.message : "Không thể xử lý dữ liệu đã lưu." }, { status: error instanceof BackendError ? error.status : 500 }); }
}
