import { getClientAttributionHeaders } from "@/lib/client-ip";
import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function PUT(request: NextRequest, { params }: { params: Promise<{ jobId: string; index: string }> }) {
  const { jobId, index } = await params;
  const authHeader = request.headers.get("authorization");
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice("Bearer ".length) : undefined;
  const base = process.env.BACKEND_API_URL || process.env.NEXT_PUBLIC_API_BASE_URL;
  if (!token) return NextResponse.json({ error: "Vui lòng đăng nhập lại." }, { status: 401 });
  if (!base) return NextResponse.json({ error: "Backend chưa được cấu hình." }, { status: 503 });
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength || bytes.byteLength > 20_000_000)
    return NextResponse.json({ error: "Phần video phải từ 1 đến 20 MB." }, { status: 400 });
  const prefix = (process.env.BACKEND_API_PREFIX || "api/v1").replace(/^\/+|\/+$/g, "");
  try {
    const response = await fetch(`${base.replace(/\/$/, "")}/${prefix}/tiktok/posts/${encodeURIComponent(jobId)}/chunks/${encodeURIComponent(index)}`, {
      method: "PUT", body: bytes, cache: "no-store", signal: AbortSignal.timeout(120_000),
      headers: { ...getClientAttributionHeaders(request.headers), Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "Content-Length": String(bytes.byteLength) },
    });
    return NextResponse.json(await response.json().catch(() => ({ error: "Backend không trả kết quả tải video." })), { status: response.status });
  } catch {
    return NextResponse.json({ error: "Không gửi được phần video tới backend." }, { status: 503 });
  }
}
