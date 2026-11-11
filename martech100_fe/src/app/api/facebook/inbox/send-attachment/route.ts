import { NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api-server";
import { getFacebookPageAccessToken } from "@/lib/facebook-tokens";

// Keep in sync with the backend's own default (src/config/configuration.ts,
// FB_GRAPH_API_VERSION) — this call never goes through that backend, so
// there is no single source of truth to read it from at request time.
const GRAPH_API_VERSION = process.env.FB_GRAPH_API_VERSION?.trim() || "v26.0";
const GRAPH_BASE_URL = `https://graph.facebook.com/${GRAPH_API_VERSION}`;

/** Facebook's own Send API limit for a single attachment. */
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

type AttachmentKind = "image" | "video" | "audio" | "file";

function attachmentKindFor(contentType: string): AttachmentKind {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/")) return "video";
  if (contentType.startsWith("audio/")) return "audio";
  return "file";
}

async function postToSendApi(
  pageAccessToken: string,
  recipientId: string,
  message: Record<string, unknown>,
  /** The actual bytes for an attachment send — Facebook rejects the call without them. */
  file?: File,
): Promise<string> {
  const form = new FormData();
  form.append("messaging_type", "RESPONSE");
  form.append("recipient", JSON.stringify({ id: recipientId }));
  form.append("message", JSON.stringify(message));
  if (file) form.append("filedata", file, file.name);

  const response = await fetch(
    `${GRAPH_BASE_URL}/me/messages?access_token=${encodeURIComponent(pageAccessToken)}`,
    { method: "POST", body: form },
  );
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(
      json?.error?.message ?? "Facebook từ chối yêu cầu gửi tin nhắn.",
    );
  }
  return typeof json?.message_id === "string" ? json.message_id : "";
}

type SentItem = { id: string; createdTime: string };

/**
 * In-memory guard against sending the same attachment to Facebook twice —
 * a double-fired click that slips past the client's own lock, or a browser/
 * proxy retry of this POST. Keyed by the client-generated idempotencyKey (one
 * per "pick a sticker" action), scoped per recipient so a stale/replayed key
 * can't suppress a message to someone else. Storing the in-flight PROMISE
 * (not just its eventual result) means two requests landing moments apart,
 * before the first Graph call even returns, still only cause one real send.
 * Best-effort only: this is per server process, so it won't catch a retry
 * that lands on a different instance — the client-side ref lock (see
 * chat-composer.tsx's stickerInFlightRef) is the first line of defense.
 */
const recentSends = new Map<
  string,
  { expiresAt: number; result: Promise<{ messages: SentItem[] }> }
>();
const IDEMPOTENCY_TTL_MS = 30_000;

function pruneExpiredSends(now: number) {
  for (const [key, entry] of recentSends) {
    if (entry.expiresAt <= now) recentSends.delete(key);
  }
}

/**
 * Sends one or more attachments (plus an optional caption) straight to
 * Facebook's Send API from THIS Next.js server — never through the NestJS
 * backend's own Graph API call path (see InboxSyncService.sendMessage,
 * still used for plain text replies). Nothing is written to our database
 * from here: the sent message only gets persisted once Facebook's own
 * `message_echoes` webhook event lands (FbGraphService.subscribePageWebhook
 * now subscribes to it, and InboxSyncService.handleIncomingMessage already
 * handles `isEcho` events) — so the client must render these optimistically
 * from the files it already has locally, not from this response.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) {
    return NextResponse.json(
      { error: "Nội dung yêu cầu không hợp lệ." },
      { status: 400 },
    );
  }

  const pageId = String(form.get("pageId") ?? "").trim();
  const recipientId = String(form.get("recipientId") ?? "").trim();
  const message = String(form.get("message") ?? "").trim();
  const idempotencyKey = String(form.get("idempotencyKey") ?? "").trim();
  const files = form
    .getAll("files")
    .filter((value): value is File => value instanceof File);

  if (!pageId || !recipientId || files.length === 0) {
    return NextResponse.json(
      { error: "Thiếu pageId, recipientId hoặc tệp đính kèm." },
      { status: 400 },
    );
  }

  const dedupeKey = idempotencyKey ? `${recipientId}:${idempotencyKey}` : null;
  if (dedupeKey) {
    pruneExpiredSends(Date.now());
    const cached = recentSends.get(dedupeKey);
    if (cached) {
      try {
        return NextResponse.json(await cached.result);
      } catch (error) {
        return (
          apiErrorResponse(error) ??
          NextResponse.json(
            { error: error instanceof Error ? error.message : "Không thể gửi tệp đính kèm." },
            { status: 502 },
          )
        );
      }
    }
  }

  // The client already rejects an oversized file before staging it (see
  // inbox-dashboard.tsx's acceptAttachment) — this is a second, server-side
  // check so a request that skips the UI still fails with a clear reason
  // instead of a confusing Graph API error.
  const oversized = files.find((file) => file.size > MAX_ATTACHMENT_BYTES);
  if (oversized) {
    return NextResponse.json(
      {
        error: `Tệp "${oversized.name}" vượt quá 25 MB — giới hạn của Facebook.`,
      },
      { status: 413 },
    );
  }

  const sendAll = async (): Promise<{ messages: SentItem[] }> => {
    const pageAccessToken = await getFacebookPageAccessToken(pageId);
    const results: SentItem[] = [];

    // One Send API call per file — Facebook doesn't accept more than one
    // attachment per message — then the caption (if any) as its own message,
    // so it lands below the file rather than being silently dropped.
    for (const file of files) {
      const id = await postToSendApi(
        pageAccessToken,
        recipientId,
        {
          attachment: {
            type: attachmentKindFor(file.type),
            payload: { is_reusable: false },
          },
        },
        file,
      );
      results.push({ id, createdTime: new Date().toISOString() });
    }
    if (message) {
      const id = await postToSendApi(pageAccessToken, recipientId, {
        text: message,
      });
      results.push({ id, createdTime: new Date().toISOString() });
    }

    return { messages: results };
  };

  // Registered BEFORE awaiting so a second request for the same key that
  // arrives while this one is still in flight finds it here and awaits the
  // same promise, instead of racing it to Facebook's Send API.
  const resultPromise = sendAll();
  if (dedupeKey) {
    recentSends.set(dedupeKey, {
      expiresAt: Date.now() + IDEMPOTENCY_TTL_MS,
      result: resultPromise,
    });
  }

  try {
    return NextResponse.json(await resultPromise);
  } catch (error) {
    if (dedupeKey) recentSends.delete(dedupeKey); // a failed send is worth retrying for real
    return (
      apiErrorResponse(error) ??
      NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Không thể gửi tệp đính kèm.",
        },
        { status: 502 },
      )
    );
  }
}
