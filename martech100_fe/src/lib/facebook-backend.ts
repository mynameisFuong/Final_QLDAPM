import { getClientAttributionHeaders } from "@/lib/client-ip";
import "server-only";

import { headers } from "next/headers";

function getFacebookBackendBaseUrl(): string {
  const baseUrl =
    process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
  return (baseUrl ?? "http://127.0.0.1:4000").trim().replace(/\/$/, "");
}

export type FacebookBackendFailure = {
  ok: false;
  status: number;
  error: string;
  message: string;
};

export type FacebookBackendSuccess = {
  ok: true;
  status: number;
  data: unknown;
};

export type FacebookBackendResult =
  | FacebookBackendSuccess
  | FacebookBackendFailure;

function backendError(status: number): FacebookBackendFailure {
  if (status === 401) {
    return {
      ok: false,
      status: 401,
      error: "AUTH_REQUIRED",
      message: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    };
  }

  if (status >= 400 && status < 500) {
    return {
      ok: false,
      status,
      error: "FACEBOOK_REQUEST_REJECTED",
      message: "Backend không thể xử lý yêu cầu Facebook. Vui lòng thử lại.",
    };
  }

  return {
    ok: false,
    status: status >= 500 && status <= 599 ? status : 502,
    error: "FACEBOOK_BACKEND_ERROR",
    message: "Dịch vụ Facebook đang tạm thời gặp sự cố. Vui lòng thử lại sau.",
  };
}

export async function requestFacebookBackend(
  path:
    | "/api/v1/facebook/oauth/start"
    | "/api/v1/facebook/connection/status"
    | "/api/v1/facebook/connections"
    | "/api/v1/facebook/available-pages"
    | "/api/v1/me/pages",
  method: "GET" | "POST",
): Promise<FacebookBackendResult> {
  const authHeader = (await headers()).get("authorization");
  const accessToken = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : undefined;

  if (!accessToken) {
    return {
      ok: false,
      status: 401,
      error: "AUTH_REQUIRED",
      message: "Không tìm thấy phiên đăng nhập backend. Vui lòng đăng nhập lại.",
    };
  }

  let response: Response;
  try {
    response = await fetch(`${getFacebookBackendBaseUrl()}${path}`, {
      method,
      cache: "no-store",
      headers: {
        ...getClientAttributionHeaders(await headers()),
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: "{}" } : {}),
    });
  } catch {
    return {
      ok: false,
      status: 502,
      error: "BACKEND_UNAVAILABLE",
      message: "Không thể kết nối tới backend MARTECH. Vui lòng kiểm tra kết nối mạng.",
    };
  }

  if (!response.ok) {
    return backendError(response.status);
  }

  try {
    return {
      ok: true,
      status: response.status,
      data: (await response.json()) as unknown,
    };
  } catch {
    return {
      ok: false,
      status: 502,
      error: "INVALID_BACKEND_RESPONSE",
      message: "Backend trả về dữ liệu không hợp lệ.",
    };
  }
}
