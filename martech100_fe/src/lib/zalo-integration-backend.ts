import { headers } from "next/headers";
import { getClientAttributionHeaders } from "@/lib/client-ip";
import { NextResponse } from "next/server";
import { getApiToken } from "@/lib/api-server";

function getBackendBaseUrl() {
  return (process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL)?.trim().replace(/\/$/, "");
}

/**
 * Proxies one Zalo integration call to the backend as the signed-in user.
 *
 * Shared by both integration methods — the official Social API (OAuth) and
 * the unofficial zca-js connector — because both can be switched off per
 * deployment and both answer 501 when they are, which this turns into a
 * message the card can show.
 *
 * `path` is relative to the backend's `/api/v1` prefix.
 */
export async function forwardZaloIntegrationRequest(
  path: string,
  method: "GET" | "POST" | "DELETE",
  body?: unknown,
) {
  const baseUrl = getBackendBaseUrl();
  if (!baseUrl) {
    return NextResponse.json(
      { message: "Backend MARTECH chưa được cấu hình." },
      { status: 503 },
    );
  }

  const accessToken = await getApiToken();

  if (!accessToken) {
    return NextResponse.json(
      { message: "Phiên đăng nhập backend không hợp lệ." },
      { status: 401 },
    );
  }

  let backendResponse: Response;
  try {
    backendResponse = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      cache: "no-store",
      headers: {
        ...getClientAttributionHeaders(await headers()),
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body ?? {}) } : {}),
    });
  } catch {
    return NextResponse.json(
      { message: "Không thể kết nối tới backend MARTECH." },
      { status: 502 },
    );
  }

  if (backendResponse.status === 501) {
    return NextResponse.json(
      { message: "Cách tích hợp Zalo này chưa được cấu hình trên máy chủ." },
      { status: 501 },
    );
  }

  const responseBody = await backendResponse.text();
  return new Response(responseBody, {
    status: backendResponse.status,
    headers: {
      "Content-Type":
        backendResponse.headers.get("content-type") ?? "application/json",
      "Cache-Control": "no-store",
    },
  });
}
