import type { NextRequest } from "next/server";
import { backendFetch } from "@/lib/backend-api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const target = new URL(
    "/platforms/connections?platform=tiktok&manage=tiktok",
    request.url,
  );
  const error = request.nextUrl.searchParams.get("error");
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  if (error) {
    target.searchParams.set(
      "oauth_error",
      error === "access_denied" ? "access_denied" : "callback_failed",
    );
  } else if (!code || !state) {
    target.searchParams.set("oauth_error", "callback_failed");
  } else {
    try {
      const query = new URLSearchParams({ code, state });
      const result = await backendFetch<{ connected: boolean; account: string }>(
        `tiktok/oauth/callback?${query}`,
        {},
        { public: true },
      );
      target.searchParams.set("connected", "1");
      target.searchParams.set("account", result.account);
    } catch {
      target.searchParams.set("oauth_error", "callback_failed");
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
