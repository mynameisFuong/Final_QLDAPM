"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/api-client";
import { useModalFocus } from "@/app/components/use-modal-focus";
import type { UnifiedThreadMutation } from "@/app/workspace/inbox-shared";
import { attachmentKindFromMime } from "./attachment-utils";
import { ChatPanel } from "./chat-panel";
import { useImagePreviews, usePasteImage } from "./clipboard-image";
import {
  CustomerPanel,
  customerTagsAnchorId,
  type CustomerTagging,
} from "./customer-panel";
import type {
  CustomerTag,
  InboxConversation,
  InboxMessage,
  MessageAttachment,
} from "./inbox-model";
import { SendFailureDialog, type SendFailureState } from "./send-failure-dialog";

const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const MAX_ATTACHMENTS = 10;
const TWO_XL_MEDIA_QUERY = "(min-width: 1536px)";

function mergeMessages(
  previous: InboxMessage[],
  incoming: InboxMessage[],
): InboxMessage[] {
  if (previous.length === 0) return incoming;
  const byId = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return Array.from(byId.values()).sort((a, b) => {
    const timeA = a.createdTime ? new Date(a.createdTime).getTime() : 0;
    const timeB = b.createdTime ? new Date(b.createdTime).getTime() : 0;
    return timeA - timeB;
  });
}

function previewForMessage(message?: InboxMessage): string | null {
  if (!message) return null;
  const text = message.message?.trim();
  if (text) return text;
  switch (message.attachments?.[0]?.type) {
    case "image":
      return "[Hình ảnh]";
    case "video":
      return "[Video]";
    case "sticker":
      return "[Sticker]";
    case "audio":
      return "[Tin nhắn thoại]";
    case "file":
      return "[Tệp đính kèm]";
    default:
      return null;
  }
}

export type FacebookThreadPaneProps = {
  threadId: string;
  refreshSignal: number;
  isImportant: boolean;
  onToggleImportant: () => void;
  isResolved: boolean;
  onToggleResolved: () => void;
  listPinnedAt?: string | null;
  onTogglePin: (pinnedAt: string | null) => Promise<{ pinnedAt: string | null } | undefined>;
  onBack: () => void;
  detailDrawerOpen: boolean;
  onDetailDrawerOpenChange: (open: boolean) => void;
  chatClassName?: string;
  detailClassName?: string;
  onConversationMutated?: (patch: UnifiedThreadMutation) => void;
};

/**
 * Self-contained Facebook thread pane (ChatPanel + CustomerPanel + Drawer +
 * SendFailureDialog) keyed by `threadId`. Lazily fetches thread detail from
 * `GET /inbox/conversations/:threadId` and keeps older loaded pages intact on
 * SSE refreshes — used directly by `/omnichannel`.
 */
export function FacebookThreadPane({
  threadId,
  refreshSignal,
  isImportant,
  onToggleImportant,
  isResolved,
  onToggleResolved,
  listPinnedAt,
  onTogglePin,
  onBack,
  detailDrawerOpen,
  onDetailDrawerOpenChange,
  chatClassName = "",
  detailClassName = "hidden 2xl:flex",
  onConversationMutated,
}: FacebookThreadPaneProps) {
  const t = useTranslations("inbox.inboxDashboard");
  const [conversation, setConversation] = useState<InboxConversation | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const sendInFlightRef = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [sendFailure, setSendFailure] = useState<SendFailureState | null>(null);
  const [tags, setTags] = useState<CustomerTag[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const drawerRef = useRef<HTMLDivElement>(null);
  useModalFocus(detailDrawerOpen, drawerRef);

  useEffect(() => {
    if (!detailDrawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDetailDrawerOpenChange(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [detailDrawerOpen, onDetailDrawerOpenChange]);

  const attachmentPreviewUrls = useImagePreviews(attachments);

  const staleCheckedRef = useRef<Set<string>>(new Set());

  const fetchDetail = useCallback(
    async (signal?: AbortSignal, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const loaded = await apiFetch<InboxConversation>(
          `inbox/conversations/${encodeURIComponent(threadId)}`,
          { signal },
        );
        if (signal?.aborted) return;

        setConversation((previous) => {
          if (!previous || previous.threadId !== loaded.threadId) return loaded;
          return {
            ...loaded,
            messages: mergeMessages(previous.messages, loaded.messages),
          };
        });

        if (!staleCheckedRef.current.has(loaded.threadId)) {
          const updatedAt = loaded.updatedTime
            ? new Date(loaded.updatedTime).getTime()
            : 0;
          if (!Number.isFinite(updatedAt) || Date.now() - updatedAt > STALE_AFTER_MS) {
            staleCheckedRef.current.add(loaded.threadId);
            void apiFetch<{ updated: boolean; conversation: InboxConversation }>(
              `inbox/conversations/${encodeURIComponent(loaded.threadId)}/refresh`,
              { method: "POST" },
            )
              .then((result) => {
                if (!result.updated) return;
                setConversation((previous) => {
                  if (!previous || previous.threadId !== result.conversation.threadId) {
                    return previous;
                  }
                  return {
                    ...result.conversation,
                    messages: mergeMessages(
                      previous.messages,
                      result.conversation.messages,
                    ),
                  };
                });
              })
              .catch(() => undefined);
          }
        }
      } catch (caughtError) {
        if (caughtError instanceof DOMException && caughtError.name === "AbortError") {
          return;
        }
        if (!silent) {
          setSendError(
            caughtError instanceof Error ? caughtError.message : t("sendFailed"),
          );
        }
      } finally {
        if (!signal?.aborted && !silent) setLoading(false);
      }
    },
    [t, threadId],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- thread detail is fetched from the backend after mount
    void fetchDetail(controller.signal, false);
    return () => controller.abort();
  }, [fetchDetail]);

  useEffect(() => {
    if (refreshSignal === 0) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- SSE signal triggers background detail refresh
    void fetchDetail(controller.signal, true);
    return () => controller.abort();
  }, [fetchDetail, refreshSignal]);

  const pageRowId = conversation?.page.rowId;
  useEffect(() => {
    if (!pageRowId) return;
    let cancelled = false;
    apiFetch<CustomerTag[]>(`crm/tags?pageId=${pageRowId}`)
      .then((loaded) => {
        if (!cancelled) setTags(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [pageRowId]);

  const pageTags = useMemo(
    () => tags.filter((tag) => tag.pageId === pageRowId),
    [tags, pageRowId],
  );

  const acceptAttachment = useCallback(
    (file: File): string | null => {
      if (file.size > 25 * 1024 * 1024) return t("fileTooLarge");
      let reason: string | null = null;
      setAttachments((current) => {
        if (current.length >= MAX_ATTACHMENTS) {
          reason = t("tooManyAttachments", { count: MAX_ATTACHMENTS });
          return current;
        }
        return [...current, file];
      });
      return reason;
    },
    [t],
  );

  const removeAttachment = useCallback((index: number) => {
    setAttachments((current) => current.filter((_, i) => i !== index));
  }, []);

  usePasteImage(Boolean(conversation) && !sending, acceptAttachment);

  const canLoadOlder = Boolean(
    conversation &&
      conversation.messages[0]?.createdTime &&
      conversation.messages.length < conversation.messageCount,
  );

  const loadOlderMessages = useCallback(async () => {
    if (!conversation || loadingOlder) return;
    const oldest = conversation.messages[0];
    if (!oldest?.createdTime) return;
    if (conversation.messages.length >= conversation.messageCount) return;

    setLoadingOlder(true);
    try {
      const result = await apiFetch<{ messages: InboxMessage[]; hasMore: boolean }>(
        `inbox/conversations/${encodeURIComponent(conversation.threadId)}/messages?before=${encodeURIComponent(oldest.createdTime)}`,
      );
      setConversation((current) =>
        current && current.threadId === conversation.threadId
          ? {
              ...current,
              messages: mergeMessages(result.messages, current.messages),
            }
          : current,
      );
    } catch {
      // Keep already-loaded messages visible.
    } finally {
      setLoadingOlder(false);
    }
  }, [conversation, loadingOlder]);

  const applyTags = async (customerId: string, tagIds: string[]) => {
    setTagBusy(true);
    try {
      await apiFetch(`crm/customers/${customerId}/tags`, {
        method: "PATCH",
        body: JSON.stringify({ tags: tagIds }),
      });
      const chosen = pageTags.filter((tag) => tagIds.includes(tag.id));
      setConversation((current) =>
        current && current.customer.customerId === customerId
          ? { ...current, customer: { ...current.customer, tags: chosen } }
          : current,
      );
      onConversationMutated?.({
        tags: chosen.map((tag) => ({
          id: tag.id,
          name: tag.name,
          color: tag.color,
        })),
      });
    } catch (caughtError) {
      setSendError(
        caughtError instanceof Error ? caughtError.message : t("tagUpdateFailed"),
      );
    } finally {
      setTagBusy(false);
    }
  };

  const handleCreateTag = async () => {
    const name = tagDraft.trim();
    const customerId = conversation?.customer.customerId;
    if (!name || !pageRowId || !customerId || tagBusy) return;

    setTagBusy(true);
    try {
      const created = await apiFetch<CustomerTag>("crm/tags", {
        method: "POST",
        body: JSON.stringify({ pageId: pageRowId, name }),
      });
      setTags((current) => [...current, created]);
      setTagDraft("");
      const nextTags = [...(conversation?.customer.tags ?? []), created];
      await apiFetch(`crm/customers/${customerId}/tags`, {
        method: "PATCH",
        body: JSON.stringify({ tags: nextTags.map((tag) => tag.id) }),
      });
      setConversation((current) =>
        current && current.customer.customerId === customerId
          ? { ...current, customer: { ...current.customer, tags: nextTags } }
          : current,
      );
      onConversationMutated?.({
        tags: nextTags.map((tag) => ({
          id: tag.id,
          name: tag.name,
          color: tag.color,
        })),
      });
    } catch (caughtError) {
      setSendError(
        caughtError instanceof Error ? caughtError.message : t("tagCreateFailed"),
      );
    } finally {
      setTagBusy(false);
    }
  };

  const tagging: CustomerTagging = {
    pageTags,
    busy: tagBusy,
    draft: tagDraft,
    onDraftChange: setTagDraft,
    onApply: (customerId, tagIds) => void applyTags(customerId, tagIds),
    onCreate: () => void handleCreateTag(),
  };

  const openTags = () => {
    if (window.matchMedia(TWO_XL_MEDIA_QUERY).matches) {
      document
        .getElementById(customerTagsAnchorId("column"))
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    onDetailDrawerOpenChange(true);
  };

  const sendPayload = async (
    text: string,
    files: File[],
    options?: { attachmentType?: MessageAttachment["type"] },
  ): Promise<boolean> => {
    if (!conversation || !conversation.customer.id || sending) return false;
    if (!text && files.length === 0) return false;
    if (sendInFlightRef.current) return false;
    sendInFlightRef.current = true;

    setSending(true);
    setUploading(files.length > 0);
    setSendError(null);

    try {
      const sentMessages: InboxMessage[] = [];
      const now = new Date().toISOString();

      if (files.length > 0) {
        const form = new FormData();
        form.append("pageId", conversation.page.id);
        form.append("recipientId", conversation.customer.id);
        if (text) form.append("message", text);
        for (const file of files) form.append("files", file);
        form.append("idempotencyKey", crypto.randomUUID());
        const json = await apiFetch<{
          messages: Array<{ id?: string; createdTime?: string }>;
        }>("/api/facebook/inbox/send-attachment", {
          method: "POST",
          body: form,
        });
        const results = json.messages ?? [];
        files.forEach((file, index) => {
          const result = results[index];
          const id = result?.id || crypto.randomUUID();
          sentMessages.push({
            id,
            message: null,
            attachments: [
              {
                id,
                type: options?.attachmentType ?? attachmentKindFromMime(file.type),
                url: URL.createObjectURL(file),
                name: file.name,
                mimeType: file.type,
                size: file.size,
              },
            ],
            createdTime: result?.createdTime ?? now,
            from: { id: conversation.page.id, name: conversation.page.name },
            isFromPage: true,
          });
        });
        if (text) {
          const result = results[files.length];
          sentMessages.push({
            id: result?.id || crypto.randomUUID(),
            message: text,
            createdTime: result?.createdTime ?? now,
            from: { id: conversation.page.id, name: conversation.page.name },
            isFromPage: true,
          });
        }
      } else {
        const json = await apiFetch<
          Array<{ id?: string; createdTime?: string; message?: string | null }>
        >("/api/facebook/inbox", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pageId: conversation.page.id,
            recipientId: conversation.customer.id,
            message: text,
          }),
        });
        for (const item of json) {
          sentMessages.push({
            id: item.id ?? crypto.randomUUID(),
            message: item.message ?? text,
            createdTime: item.createdTime ?? now,
            from: { id: conversation.page.id, name: conversation.page.name },
            isFromPage: true,
          });
        }
      }

      const lastSent = sentMessages.at(-1);
      setConversation((current) => {
        if (!current || current.threadId !== conversation.threadId) return current;
        const mergedMessages = mergeMessages(current.messages, sentMessages);
        return {
          ...current,
          messages: mergedMessages,
          messageCount:
            current.messageCount + (mergedMessages.length - current.messages.length),
          updatedTime: mergedMessages.at(-1)?.createdTime ?? current.updatedTime,
        };
      });

      onConversationMutated?.({
        lastMessage: lastSent?.message ?? null,
        lastMessagePreview: previewForMessage(lastSent),
        lastMessageAt: lastSent?.createdTime ?? now,
        lastMessageIsFromSelf: true,
        needsReply: false,
      });

      return true;
    } catch (caughtError) {
      const message =
        caughtError instanceof Error ? caughtError.message : t("sendFailed");
      setSendError(message);
      setSendFailure({ message, conversation, draft: text });
      return false;
    } finally {
      sendInFlightRef.current = false;
      setSending(false);
      setUploading(false);
    }
  };

  const handleSend = async () => {
    const text = draft.trim();
    const ok = await sendPayload(text, attachments);
    if (ok) {
      setDraft("");
      setAttachments([]);
    }
  };

  const handleSendSticker = (file: File) => {
    void sendPayload("", [file], { attachmentType: "sticker" });
  };

  return (
    <>
      <ChatPanel
        className={chatClassName}
        conversation={conversation}
        loading={loading}
        draft={draft}
        onDraftChange={setDraft}
        onSend={handleSend}
        sending={sending}
        sendError={sendError}
        isImportant={isImportant}
        onToggleImportant={onToggleImportant}
        isResolved={isResolved}
        onToggleResolved={onToggleResolved}
        onBack={onBack}
        onOpenCustomer={() => onDetailDrawerOpenChange(true)}
        onOpenTags={openTags}
        isPinned={Boolean(listPinnedAt === undefined ? conversation?.pinnedAt : listPinnedAt)}
        onTogglePin={async () => {
          if (!conversation) return;
          const result = await onTogglePin(listPinnedAt === undefined ? conversation.pinnedAt ?? null : listPinnedAt);
          if (result) setConversation((current) => current && { ...current, pinnedAt: result.pinnedAt });
        }}
        attachments={attachments}
        attachmentPreviewUrls={attachmentPreviewUrls}
        onAttach={acceptAttachment}
        onRemoveAttachment={removeAttachment}
        onSendSticker={handleSendSticker}
        uploading={uploading}
        canLoadOlder={canLoadOlder}
        loadingOlder={loadingOlder}
        onLoadOlder={() => void loadOlderMessages()}
      />

      <CustomerPanel
        className={detailClassName}
        variant="column"
        conversation={conversation}
        isResolved={isResolved}
        tagging={tagging}
      />

      {detailDrawerOpen && (
        <div
          ref={drawerRef}
          className="fixed inset-0 z-50 2xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={t("customerInfo")}
        >
          <button
            type="button"
            aria-label={t("closeCustomerInfo")}
            onClick={() => onDetailDrawerOpenChange(false)}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
          />
          <CustomerPanel
            className="absolute inset-y-0 right-0 flex w-[min(92vw,360px)]"
            variant="drawer"
            conversation={conversation}
            isResolved={isResolved}
            tagging={tagging}
            onClose={() => onDetailDrawerOpenChange(false)}
          />
        </div>
      )}

      {sendFailure && (
        <SendFailureDialog
          failure={sendFailure}
          onClose={() => setSendFailure(null)}
        />
      )}
    </>
  );
}
