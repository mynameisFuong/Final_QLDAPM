import { NextResponse } from "next/server";
import { requestFacebookBackend } from "@/lib/facebook-backend";

function getAuthorizationUrl(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;

  const record = data as Record<string, unknown>;
  const nested =
    record.data && typeof record.data === "object"
      ? (record.data as Record<string, unknown>)
      : null;
  const value =
    record.authorizationUrl ??
    record.authorization_url ??
    nested?.authorizationUrl ??
    nested?.authorization_url;

  if (typeof value !== "string") return null;

  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

export async function POST() {
  const result = await requestFacebookBackend(
    "/api/v1/facebook/oauth/start",
    "POST",
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const authorizationUrl = getAuthorizationUrl(result.data);
  if (!authorizationUrl) {
    return NextResponse.json(
      {
        error: "INVALID_BACKEND_RESPONSE",
        message: "Backend không trả về đường dẫn xác thực Facebook hợp lệ.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { authorizationUrl },
    { headers: { "Cache-Control": "no-store" } },
  );
}
