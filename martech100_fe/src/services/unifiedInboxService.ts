import { apiFetch } from "@/lib/api-client";
import { consumeEventStream, type ServerSentEvent } from "@/lib/sse-client";
import type {
  UnifiedHubSummary,
  UnifiedInboxResponse,
  UnifiedInboxSource,
  UnifiedStreamConversationEvent,
} from "@/app/workspace/inbox-shared";

export type ListUnifiedConversationsParams = {
  source?: UnifiedInboxSource | null;
  onlyUnanswered?: boolean;
  unreadOnly?: boolean;
  accountId?: string | null;
  q?: string;
  tagIds?: string[];
  limit?: number;
  offset?: number;
};

export async function listUnifiedConversations(
  params: ListUnifiedConversationsParams = {},
  signal?: AbortSignal,
): Promise<UnifiedInboxResponse> {
  const search = new URLSearchParams();
  if (params.source) search.set("source", params.source);
  if (params.onlyUnanswered) search.set("onlyUnanswered", "true");
  if (params.unreadOnly) search.set("unreadOnly", "true");
  if (params.accountId) search.set("accountId", params.accountId);
  if (params.q?.trim()) search.set("q", params.q.trim());
  if (params.tagIds?.length) search.set("tagIds", params.tagIds.join(","));
  if (typeof params.limit === "number") search.set("limit", String(params.limit));
  if (typeof params.offset === "number") search.set("offset", String(params.offset));

  const query = search.toString();
  return apiFetch<UnifiedInboxResponse>(
    query ? `inbox/unified/conversations?${query}` : "inbox/unified/conversations",
    { signal },
  );
}

export async function getUnifiedInboxSummary(
  source?: UnifiedInboxSource | null,
  signal?: AbortSignal,
): Promise<UnifiedHubSummary> {
  const path = source
    ? `inbox/unified/summary?source=${encodeURIComponent(source)}`
    : "inbox/unified/summary";
  return apiFetch<UnifiedHubSummary>(path, { signal });
}

/** Routes conversation pin/unpin to the matching channel's existing endpoint. */
export async function setUnifiedConversationPinned(
  source: UnifiedInboxSource,
  conversationId: string,
  pinned: boolean,
): Promise<{ pinnedAt: string | null }> {
  const id = encodeURIComponent(conversationId);
  const path =
    source === "FACEBOOK"
      ? `inbox/conversations/${id}/pin`
      : `inbox/zalo/conversations/${id}/pin`;

  const result = await apiFetch<{ pinnedAt?: string | null }>(path, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pinned }),
  });

  return { pinnedAt: result?.pinnedAt ?? (pinned ? new Date().toISOString() : null) };
}

/** Routes read/unread state changes to the matching channel's existing endpoint. */
export async function setUnifiedConversationReadState(
  source: UnifiedInboxSource,
  conversationId: string,
  unread: boolean,
): Promise<{ unreadCount: number; markedUnreadAt: string | null }> {
  const id = encodeURIComponent(conversationId);

  if (source === "FACEBOOK") {
    const result = await apiFetch<{
      unreadCount?: number;
      markedUnreadAt?: string | null;
    }>(`inbox/conversations/${id}/${unread ? "unread" : "read"}`, {
      method: "PATCH",
    });
    return {
      unreadCount: result?.unreadCount ?? (unread ? 1 : 0),
      markedUnreadAt:
        result?.markedUnreadAt ?? (unread ? new Date().toISOString() : null),
    };
  }

  if (unread) {
    const result = await apiFetch<{
      unreadCount?: number;
      markedUnreadAt?: string | null;
    }>(`inbox/zalo/conversations/${id}/unread`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unread: true }),
    });
    return {
      unreadCount: result?.unreadCount ?? 1,
      markedUnreadAt: result?.markedUnreadAt ?? new Date().toISOString(),
    };
  }

  const result = await apiFetch<{
    unreadCount?: number;
    markedUnreadAt?: string | null;
  }>(`inbox/zalo/conversations/${id}/read`, {
    method: "PATCH",
  });
  return {
    unreadCount: result?.unreadCount ?? 0,
    markedUnreadAt: result?.markedUnreadAt ?? null,
  };
}

/** Triggers a best-effort resync on one or both channels. */
export async function syncUnifiedInbox(source?: UnifiedInboxSource | null) {
  const tasks: Promise<unknown>[] = [];
  if (!source || source === "FACEBOOK") {
    tasks.push(apiFetch("inbox/sync", { method: "POST" }).catch(() => undefined));
  }
  if (!source || source === "ZALO") {
    tasks.push(
      apiFetch("inbox/zalo/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => undefined),
    );
  }
  await Promise.allSettled(tasks);
}

/** Subscribes to the unified backend SSE stream (`GET /inbox/unified/stream`). */
export async function consumeUnifiedInboxStream({
  signal,
  onOpen,
  onConversationEvent,
}: {
  signal: AbortSignal;
  onOpen?: () => void;
  onConversationEvent: (event: UnifiedStreamConversationEvent) => void;
}) {
  await consumeEventStream("inbox/unified/stream", {
    signal,
    onOpen,
    onEvent: (event: ServerSentEvent) => {
      if (event.type !== "conversation") return;
      if (!event.data || typeof event.data !== "object") return;
      const payload = event.data as Partial<UnifiedStreamConversationEvent>;
      if (payload.source !== "FACEBOOK" && payload.source !== "ZALO") return;
      onConversationEvent({
        source: payload.source,
        conversationId:
          typeof payload.conversationId === "string"
            ? payload.conversationId
            : null,
        eventType:
          typeof payload.eventType === "string" ? payload.eventType : undefined,
        data:
          payload.data && typeof payload.data === "object"
            ? (payload.data as Record<string, unknown>)
            : undefined,
      });
    },
  });
}
