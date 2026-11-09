import { NextResponse, type NextRequest } from "next/server";
import { backendFetch } from "@/lib/backend-api";
import { getTikTokAppUrl } from "@/lib/tiktok-config";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const target = getTikTokAppUrl("/workspace/tiktok/accounts", request.url);
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (request.nextUrl.searchParams.has("error") || !code || !state) {
    target.searchParams.set("oauth_error", "callback_failed");
  } else {
    try {
      const query = new URLSearchParams({ code, state });
      const result = await backendFetch<{ connected: boolean; account: string }>(`tiktok/oauth/callback?${query}`, {}, { public: true });
      target.searchParams.set("connected", "1"); target.searchParams.set("account", result.account);
    } catch { target.searchParams.set("oauth_error", "callback_failed"); }
  }
  const response = NextResponse.redirect(target);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
