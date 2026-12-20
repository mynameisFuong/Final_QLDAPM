import type { NextRequest } from "next/server";
import { backendFetch } from "@/lib/backend-api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const error = request.nextUrl.searchParams.get("error");
  const state = request.nextUrl.searchParams.get("state");
  const authCode =
    request.nextUrl.searchParams.get("auth_code") ||
    request.nextUrl.searchParams.get("code");
  const target = new URL(
    "/platforms/connections?platform=tiktok&manage=tiktok",
    request.url,
  );
  if (error) {
    target.searchParams.set(
      "oauth_error",
      error === "access_denied" ? "business_denied" : "business_failed",
    );
  } else if (!state || !authCode) {
    target.searchParams.set("oauth_error", "business_failed");
  } else {
    try {
      const query = new URLSearchParams({ state, auth_code: authCode });
      await backendFetch<{ connected: boolean; openId: string }>(
        `tiktok/business/oauth/callback?${query}`,
        {},
        { public: true },
      );
      target.searchParams.set("business_connected", "1");
    } catch {
      target.searchParams.set("oauth_error", "business_failed");
    }
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: target.pathname + target.search,
      "Cache-Control": "no-store",
    },
  });
}
