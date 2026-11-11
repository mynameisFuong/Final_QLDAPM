import { type NextRequest, NextResponse } from "next/server";
import { BackendError, backendRawFetch } from "@/lib/backend-api";
import { decodeRouteParam } from "@/lib/route-params";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ openId: string; videoId: string }> },
) {
  try {
    const routeParams = await params;
    const openId = decodeRouteParam(routeParams.openId);
    const videoId = decodeRouteParam(routeParams.videoId);
    const index = request.nextUrl.searchParams.get("index");
    const suffix = index === null ? "" : `?index=${encodeURIComponent(index)}`;
    const accessToken = request.nextUrl.searchParams.get("access_token") ?? undefined;
    const upstream = await backendRawFetch(
      `tiktok/accounts/${encodeURIComponent(openId)}/videos/${encodeURIComponent(videoId)}/artwork${suffix}`,
      {},
      { token: accessToken },
    );
    const headers = new Headers({ "Cache-Control": "private, max-age=300" });
    for (const name of ["content-type", "content-length"]) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof BackendError ? error.message : "Không thể tải ảnh TikTok." },
      { status: error instanceof BackendError ? error.status : 500 },
    );
  }
}
