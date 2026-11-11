import { NextResponse } from "next/server";
import { apiErrorResponse, fetchFromApi, getApiToken } from "@/lib/api-server";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ channelId: string }> },
) {
  if (process.env.NEXT_PUBLIC_USE_MOCK_AUTH === "true") {
    return NextResponse.json({ message: "Cần đăng nhập backend thật để upload." }, { status: 503 });
  }
  if (!(await getApiToken())) {
    return NextResponse.json({ message: "Bạn cần đăng nhập lại." }, { status: 401 });
  }
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_UPLOAD_BYTES + 64 * 1024) {
    return NextResponse.json({ message: "Tệp MP4 không được quá 50 MB." }, { status: 413 });
  }
  try {
    const { channelId } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json({ message: "Chọn tệp MP4 không quá 50 MB." }, { status: 400 });
    }
    return NextResponse.json(
      await fetchFromApi(`/youtube/channels/${encodeURIComponent(channelId)}/upload`, {
        method: "POST",
        body: form,
      }),
      { status: 201 },
    );
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json({ message: "Không upload được video." }, { status: 502 })
    );
  }
}
