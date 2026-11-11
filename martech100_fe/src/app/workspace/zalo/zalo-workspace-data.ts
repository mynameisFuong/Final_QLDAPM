"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch, ApiError } from "@/lib/api-client";

export type ZaloWorkspaceTag = {
  id: string;
  name: string;
  color: string;
};

export type ZaloWorkspaceMessage = {
  id: string;
  message: string | null;
  messageType: string | null;
  sentAt: string;
  undoneAt: string | null;
  isFromSelf: boolean;
  from: { id: string | null; name: string | null };
};

export type ZaloWorkspaceConversation = {
  conversationId: string;
  threadId: string;
  threadType: "USER" | "GROUP";
  name: string | null;
  alias?: string | null;
  displayName?: string | null;
  profileName?: string | null;
  avatarUrl: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  messageCount: number;
  account: {
    accountId: string;
    name: string | null;
    avatarUrl: string | null;
    connected: boolean;
  };
  tags: ZaloWorkspaceTag[];
  messages: ZaloWorkspaceMessage[];
};

type ZaloWorkspaceResponse = {
  conversations?: ZaloWorkspaceConversation[];
  inboxUnavailable?: boolean;
};

export function zaloConversationName(conversation: ZaloWorkspaceConversation): string {
  return (
    conversation.alias?.trim() ||
    conversation.displayName?.trim() ||
    conversation.profileName?.trim() ||
    conversation.name?.trim() ||
    "Người dùng Zalo"
  );
}

export function formatZaloDate(value: string | null): string {
  if (!value) return "Chưa có tương tác";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Không rõ thời gian";
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function useZaloWorkspaceConversations() {
  const [conversations, setConversations] = useState<ZaloWorkspaceConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- request lifecycle state
    setLoading(true);
    apiFetch<ZaloWorkspaceResponse>("inbox/zalo/conversations", { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setConversations(result.conversations ?? []);
        setUnavailable(false);
        setError(null);
      })
      .catch((caughtError) => {
        if (controller.signal.aborted) return;
        // A 404 here is never "no conversations" (the backend answers an
        // empty array for that) — it means the Zalo inbox routes aren't
        // deployed on this backend build.
        if (caughtError instanceof ApiError && caughtError.status === 404) {
          setConversations([]);
          setUnavailable(true);
          setError(null);
          return;
        }
        setError(
          caughtError instanceof ApiError || caughtError instanceof Error
            ? caughtError.message
            : "Không tải được dữ liệu Zalo Workspace.",
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const accounts = useMemo(() => {
    const byId = new Map<
      string,
      ZaloWorkspaceConversation["account"] & { conversationCount: number }
    >();
    for (const conversation of conversations) {
      const current = byId.get(conversation.account.accountId);
      byId.set(conversation.account.accountId, {
        ...conversation.account,
        conversationCount: (current?.conversationCount ?? 0) + 1,
      });
    }
    return Array.from(byId.values());
  }, [conversations]);

  return { conversations, accounts, loading, error, unavailable };
}

