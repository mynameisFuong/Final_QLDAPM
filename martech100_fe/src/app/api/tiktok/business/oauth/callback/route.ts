import { NextResponse, type NextRequest } from "next/server";
import { backendFetch } from "@/lib/backend-api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const state = request.nextUrl.searchParams.get("state");
  const authCode = request.nextUrl.searchParams.get("auth_code") || request.nextUrl.searchParams.get("code");
  let target = new URL("/workspace/tiktok/accounts", request.url);
  if (request.nextUrl.searchParams.has("error") || !state || !authCode) {
    target.searchParams.set("oauth_error", "business");
  } else {
    try {
      const query = new URLSearchParams({ state, auth_code: authCode });
      const result = await backendFetch<{ connected: boolean; openId: string }>(`tiktok/business/oauth/callback?${query}`, {}, { public: true });
      target = new URL(`/workspace/tiktok/accounts/${encodeURIComponent(result.openId)}/videos`, request.url);
      target.searchParams.set("business_connected", "1");
    } catch {
      target.searchParams.set("oauth_error", "business");
    }
  }
  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
