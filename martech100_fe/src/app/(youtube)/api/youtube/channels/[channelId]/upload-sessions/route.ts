import { NextResponse } from 'next/server';
import { apiErrorResponse, fetchFromApi } from '@/lib/api-server';

export async function POST(request: Request, { params }: { params: Promise<{ channelId: string }> }) {
  try {
    const { channelId } = await params;
    const body = await request.json();
    return NextResponse.json(await fetchFromApi(`/youtube/channels/${encodeURIComponent(channelId)}/upload-sessions`, { method: 'POST', body: JSON.stringify(body) }), { status: 201 });
  } catch (error) {
    return apiErrorResponse(error) ?? NextResponse.json({ message: 'Không tạo được phiên upload.' }, { status: 502 });
  }
}
