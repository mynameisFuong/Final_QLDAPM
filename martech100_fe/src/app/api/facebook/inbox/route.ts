import { NextResponse } from "next/server";
import { apiErrorResponse, fetchFromApi } from "@/lib/api-server";

type BackendConversation = {
  id: string | null;
  threadId: string;
  updatedTime: string;
  link: string | null;
  messageCount: number;
  unreadCount: number;
  markedUnreadAt?: string | null;
  pinnedAt: string | null;
  customer: {
    id: string;
    customerId: string;
    name: string | null;
    tags: Array<{ id: string; name: string; color: string }>;
  };
  page: {
    id: string;
    rowId: string;
    name: string;
    pictureUrl: string | null;
  };
  messages: Array<{
    id: string;
    message: string | null;
    attachments?: Array<{
      id: string;
      type: "image" | "video" | "file" | "sticker" | "audio";
      url: string;
      thumbnailUrl?: string;
      name?: string;
      mimeType?: string;
      size?: number;
      width?: number;
      height?: number;
    }>;
    createdTime: string;
    from: { id: string | null; name: string | null };
    isFromPage: boolean;
  }>;
};

type BackendInboxResponse = {
  conversations: BackendConversation[];
  pages: Array<{ id: string; name: string; pictureUrl: string | null }>;
};

/**
 * Reads the inbox from our own database (`GET /inbox/conversations`)
 * instead of calling the Facebook Graph API live — Graph API is only ever
 * hit by the explicit "Tải lại" sync action (`/api/facebook/inbox/sync`).
 */
export async function GET() {
  try {
    const result = await fetchFromApi<BackendInboxResponse>("/inbox/conversations");
    return NextResponse.json({
      conversations: result.conversations,
      pages: result.pages,
      warnings: [],
    });
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json(
        { error: "Không lấy được danh sách hội thoại." },
        { status: 500 },
      )
    );
  }
}

type SendMessageBody = {
  pageId?: string;
  recipientId?: string;
  message?: string;
};

/**
 * Sends a reply. Accepts JSON for text, or multipart/form-data carrying one
 * or more `files` — each forwarded to the backend (and on to Facebook, one
 * Send API call per file) as a stream, never written to disk here.
 */
export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) {
      return NextResponse.json(
        { error: "Nội dung yêu cầu không hợp lệ." },
        { status: 400 },
      );
    }

    const pageId = String(form.get("pageId") ?? "").trim();
    const recipientId = String(form.get("recipientId") ?? "").trim();
    const files = form.getAll("files").filter((value): value is File => value instanceof File);

    if (!pageId || !recipientId || files.length === 0) {
      return NextResponse.json(
        { error: "Thiếu pageId, recipientId hoặc tệp đính kèm." },
        { status: 400 },
      );
    }

    return forward(form);
  }

  let body: SendMessageBody;
  try {
    body = (await request.json()) as SendMessageBody;
  } catch {
    return NextResponse.json({ error: "Nội dung yêu cầu không hợp lệ." }, { status: 400 });
  }

  const pageId = body.pageId?.trim();
  const recipientId = body.recipientId?.trim();
  const text = body.message?.trim();

  if (!pageId || !recipientId || !text) {
    return NextResponse.json(
      { error: "Thiếu pageId, recipientId hoặc nội dung tin nhắn." },
      { status: 400 },
    );
  }

  return forward(JSON.stringify({ pageId, recipientId, message: text }));
}

async function forward(body: FormData | string) {
  try {
    const result = await fetchFromApi("/inbox/messages", {
      method: "POST",
      body,
    });
    return NextResponse.json(result);
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json({ error: "Không thể gửi tin nhắn." }, { status: 500 })
    );
  }
}
