import type { NextRequest } from "next/server";

export function GET(request: NextRequest) {
  const query = new URLSearchParams({ platform: "tiktok", manage: "tiktok" });
  const openId = request.nextUrl.searchParams.get("openId");
  if (openId) query.set("openId", openId);
  return new Response(null, {
    status: 303,
    headers: { Location: `/platforms/connections?${query}`, "Cache-Control": "no-store" },
  });
}
