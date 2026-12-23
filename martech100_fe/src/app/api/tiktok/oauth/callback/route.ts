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
  // A tunneled callback must return to the browser origin that started local UAT.
  // Keep the production redirect relative and never use a request-supplied host.
  const path = target.pathname + target.search;
  const localOrigin = "http://127.0.0.1:3031";
  const returnToLocal = process.env.TIKTOK_LOCAL_CALLBACK_MODE === "local" &&
    process.env.PUBLIC_ORIGIN === localOrigin;
  return new Response(null, {
    status: 303,
    headers: {
      Location: returnToLocal ? localOrigin + path : path,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
}
