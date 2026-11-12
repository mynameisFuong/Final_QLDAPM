import { NextResponse, type NextRequest } from "next/server";
import { apiErrorResponse, fetchFromApi } from "@/lib/api-server";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data;")) return NextResponse.json({ error: "Cần gửi multipart/form-data." }, { status: 400 });
  try { return NextResponse.json(await fetchFromApi("/inbox/zalo/files", {
    method: "POST", body: request.body, headers: { "Content-Type": contentType },
    signal: request.signal, duplex: "half",
  } as RequestInit & { duplex: "half" })); }
  catch (error) { return apiErrorResponse(error) ?? NextResponse.json({ error: "Không xác nhận được tác vụ gửi tệp." }, { status: 500 }); }
}
