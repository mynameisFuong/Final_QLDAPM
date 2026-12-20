import { getClientAttributionHeaders } from "@/lib/client-ip";
import { NextRequest, NextResponse } from "next/server";
import { getApiBaseUrl, getApiToken } from "@/lib/api-server";

export async function GET(request: NextRequest, { params }: { params: Promise<{ messageId: string }> }) {
  const { messageId } = await params;
  if (!/^[a-f0-9-]{36}$/i.test(messageId)) return NextResponse.json({ error: "Mã tin nhắn không hợp lệ." }, { status: 400 });
  const token = await getApiToken();
  if (!token) return NextResponse.json({ error: "Vui lòng đăng nhập." }, { status: 401 });
  try {
    const upstream = await fetch(`${getApiBaseUrl()}/api/v1/inbox/zalo/messages/${encodeURIComponent(messageId)}/file`, {
      headers: { ...getClientAttributionHeaders(request.headers), Authorization: `Bearer ${token}` }, cache: "no-store", redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(90_000)]),
    });
    if (!upstream.ok) {
      const error = await upstream.json().catch(() => null);
      return NextResponse.json({ error: error?.message || "Không tải được tệp. Backend có thể chưa hỗ trợ tải xuống hoặc CDN chưa được cấu hình." }, { status: upstream.status });
    }
    const headers = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    for (const name of ["content-type", "content-disposition", "content-length"]) {
      const value = upstream.headers.get(name); if (value) headers.set(name, value);
    }
    return new Response(upstream.body, { headers });
  } catch { return NextResponse.json({ error: "Kết nối tải tệp bị gián đoạn." }, { status: 502 }); }
}
