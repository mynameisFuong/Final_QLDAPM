import { NextResponse } from 'next/server';
import { apiErrorResponse, fetchFromApi, getApiToken } from '@/lib/api-server';

export const runtime = 'nodejs';
export const maxDuration = 180;
type Context = { params: Promise<{ channelId: string; sessionId: string }> };
async function path(context: Context) {
  const { channelId, sessionId } = await context.params;
  return `/youtube/channels/${encodeURIComponent(channelId)}/upload-sessions/${encodeURIComponent(sessionId)}`;
}
function failure(error: unknown) {
  return apiErrorResponse(error) ?? NextResponse.json({ message: 'Không cập nhật được phiên upload.' }, { status: 502 });
}
export async function GET(_request: Request, context: Context) {
  try { return NextResponse.json(await fetchFromApi(await path(context))); } catch (error) { return failure(error); }
}
export async function DELETE(_request: Request, context: Context) {
  try { return NextResponse.json(await fetchFromApi(await path(context), { method: 'DELETE' })); } catch (error) { return failure(error); }
}
export async function POST(request: Request, context: Context) {
  try {
    if (!await getApiToken()) return NextResponse.json({ message: 'Bạn cần đăng nhập lại.' }, { status: 401 });
    const base = await path(context);
    if (new URL(request.url).searchParams.get('action') === 'retry') return NextResponse.json(await fetchFromApi(`${base}/retry`, { method: 'POST', body: JSON.stringify(await request.json()) }));
    if (new URL(request.url).searchParams.get('action') === 'complete') return NextResponse.json(await fetchFromApi(`${base}/complete`, { method: 'POST' }));
    const maximum = 8 * 1024 * 1024 + 64 * 1024;
    if (Number(request.headers.get('content-length') ?? 0) > maximum) return NextResponse.json({ message: 'Phần video quá lớn.' }, { status: 413 });
    // Bound even chunked requests without a Content-Length header before parsing multipart.
    const reader = request.body?.getReader();
    if (!reader) return NextResponse.json({ message: 'Thiếu phần video.' }, { status: 400 });
    const parts: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > maximum) { await reader.cancel(); return NextResponse.json({ message: 'Phần video quá lớn.' }, { status: 413 }); }
      parts.push(new Uint8Array(item.value));
    }
    const form = await new Response(new Blob(parts), { headers: { 'Content-Type': request.headers.get('content-type') ?? '' } }).formData();
    const file = form.get('file');
    if (!(file instanceof File) || file.size <= 0 || file.size > 8 * 1024 * 1024) return NextResponse.json({ message: 'Phần video không hợp lệ.' }, { status: 400 });
    return NextResponse.json(await fetchFromApi(`${base}/chunks`, { method: 'POST', body: form }));
  } catch (error) { return failure(error); }
}
