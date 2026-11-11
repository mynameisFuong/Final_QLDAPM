import { NextResponse, type NextRequest } from "next/server";
import { backendFetch } from "@/lib/backend-api";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const openId = request.nextUrl.searchParams.get("openId") || "";
  const fallback = new URL(`/workspace/tiktok/accounts/${encodeURIComponent(openId)}/videos`, request.url);
  try {
    const result = await backendFetch<{ authorizationUrl: string }>("tiktok/business/oauth/start", {
      method: "POST", body: JSON.stringify({ openId }),
    });
    return NextResponse.redirect(result.authorizationUrl);
  } catch {
    fallback.searchParams.set("business_oauth_error", "1");
    return NextResponse.redirect(fallback);
  }
}
