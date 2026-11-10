import { NextResponse, type NextRequest } from "next/server";
import { backendFetch } from "@/lib/backend-api";
import { getTikTokAppUrl } from "@/lib/tiktok-config";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    const result = await backendFetch<{ authorizationUrl: string }>("tiktok/oauth/start", { method: "POST" });
    return NextResponse.redirect(result.authorizationUrl);
  } catch {
    const target = getTikTokAppUrl("/workspace/tiktok/accounts", request.url);
    target.searchParams.set("oauth_error", "missing_config");
    return NextResponse.redirect(target);
  }
}
