import { NextResponse } from "next/server";
import { requestFacebookBackend } from "@/lib/facebook-backend";

function getRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeConnected(data: unknown): boolean {
  const root = getRecord(data);
  const nested = getRecord(root?.data);
  const source = nested ?? root;
  if (!source) return false;

  const booleanValue =
    source.connected ??
    source.isConnected ??
    source.is_connected ??
    source.hasToken ??
    source.has_token ??
    source.hasAccessToken ??
    source.has_access_token ??
    source.tokenExists ??
    source.token_exists ??
    source.isValid ??
    source.is_valid ??
    source.valid;
  if (typeof booleanValue === "boolean") return booleanValue;

  const status = source.status;
  return (
    typeof status === "string" &&
    ["connected", "active", "valid"].includes(status.toLowerCase())
  );
}

export async function GET() {
  const result = await requestFacebookBackend(
    "/api/v1/facebook/connection/status",
    "GET",
  );

  if (!result.ok) {
    // 404 ở đây nghĩa là user chưa từng kết nối Facebook (backend chưa có
    // bản ghi token) — đây là trạng thái bình thường, không phải lỗi.
    if (result.status === 404) {
      return NextResponse.json(
        { connected: false },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { connected: normalizeConnected(result.data) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
