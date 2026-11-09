"use client";

import { apiFetch } from "@/lib/api-client";
import { consumeEventStream } from "@/lib/sse-client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { useChatViewport } from "@/app/components/use-chat-viewport";
import { useModalFocus } from "@/app/components/use-modal-focus";
import { AlertIcon, ExternalLinkIcon } from "@/app/workspace/components/icons";
import { attachmentKindFromMime } from "./attachment-utils";
import { ChatPanel } from "./chat-panel";
import { useImagePreviews, usePasteImage } from "./clipboard-image";
import { ConversationList } from "./conversation-list";
import { CustomerPanel, customerTagsAnchorId, type CustomerTagging } from "./customer-panel";
import { InboxHeader } from "./inbox-header";
import {
  hasPageReplied,
  lastCustomerMessage,
  latestMessage,
  type CustomerTag,
  type FacebookPage,
  type InboxConversation,
  type InboxMessage,
  type InboxResponse,
  type InboxStats,
  type InboxTab,
  type MessageAttachment,
  type PageWarning,
} from "./inbox-model";

// Per-browser flags. The inbox API has no "important"/"resolved" fields, so
// these are kept locally and never sent anywhere.
const IMPORTANT_STORAGE_KEY = "martech100.inbox.important";
const RESOLVED_STORAGE_KEY = "martech100.inbox.resolved";

/** Query param the open thread is mirrored into, so a reload or a shared link reopens the same conversation. */
export const CONVERSATION_PARAM = "conversation";

/** Messenger's own reply window — a thread quiet longer than this is the one most likely to have drifted from Facebook's own copy. */
const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

/** A customer message the Page hasn't answered in this long gets auto-escalated into "Quan trọng". */
const OVERDUE_REPLY_MS = 60 * 60 * 1000;

/** Matches Tailwind's `xl` breakpoint, where the customer panel is a column instead of a drawer. */
const XL_MEDIA_QUERY = "(min-width: 1280px)";

function readStoredIds(key: string) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set<string>();
  }
}

function writeStoredIds(key: string, ids: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // Storage can be unavailable (private mode); the flag still works for this session.
  }
}

/**
 * Flags saved before the inbox keyed threads by `threadId` were stored under
 * Facebook's thread id (`conversation.id`). Re-keys any such entry once its
 * conversation is loaded; returns null when nothing changed. Unknown ids are
 * kept, so flags on threads not loaded yet survive until they are.
 */
function migrateStoredIds(current: Set<string>, conversations: InboxConversation[]) {
  let next: Set<string> | null = null;
  for (const conversation of conversations) {
    const legacyId = conversation.id;
    if (!legacyId || legacyId === conversation.threadId || !current.has(legacyId)) continue;
    next ??= new Set(current);
    next.delete(legacyId);
    next.add(conversation.threadId);
  }
  return next;
}

function toggleInSet(current: Set<string>, id: string) {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * Unions two message lists by id and re-sorts chronologically — used to fold
 * a fresh "latest 20" fetch into a thread the user has already scrolled up
 * on (and so has more than 20 messages loaded locally), instead of the fresh
 * fetch silently discarding everything older than its own first page.
 */
function mergeMessages(previous: InboxMessage[], incoming: InboxMessage[]): InboxMessage[] {
  if (previous.length === 0) return incoming;
  const byId = new Map(previous.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return Array.from(byId.values()).sort((a, b) => {
    const timeA = a.createdTime ? new Date(a.createdTime).getTime() : 0;
    const timeB = b.createdTime ? new Date(b.createdTime).getTime() : 0;
    return timeA - timeB;
  });
}

/** The API can list the same thread twice; keep the first copy so React keys stay unique. */
function dedupeConversations(conversations: InboxConversation[]) {
  const seen = new Set<string>();
  return conversations.filter((conversation) => {
    if (seen.has(conversation.threadId)) return false;
    seen.add(conversation.threadId);
    return true;
  });
}

export function InboxDashboard() {
  const t = useTranslations("inbox.inboxDashboard");
  const tc = useTranslations("common");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const viewportRef = useRef<HTMLElement>(null);
  useChatViewport(viewportRef);
  const [conversations, setConversations] = useState<InboxConversation[]>([]);
  const [pages, setPages] = useState<FacebookPage[]>([]);
  const [warnings, setWarnings] = useState<PageWarning[]>([]);
  // Seeded from ?conversation=... so an open thread survives a reload and can
  // be shared as a link; kept as the source of truth afterwards (the effect
  // below writes the URL, never reads it back).
  const [selectedId, setSelectedId] = useState<string | null>(
    () => searchParams.get(CONVERSATION_PARAM),
  );
  const [tab, setTab] = useState<InboxTab>("all");
  const [pageFilter, setPageFilter] = useState<string | null>(null);
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [importantIds, setImportantIds] = useState<Set<string>>(new Set());
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // `sending` (React state) only reflects reality after the next render —
  // two sendPayload calls fired in the same tick (e.g. a double-firing
  // click on the sticker picker) would both still read `sending === false`
  // and both reach Facebook's Send API for real, producing two genuine
  // messages no amount of id-based dedup can later collapse into one. This
  // ref is set synchronously, so the second call is rejected immediately.
  const sendInFlightRef = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<File[]>([]);
  /**
   * Set when a send fails. Messenger refuses replies outside the 24-hour
   * window (and for several other policy reasons) with no way for us to
   * retry, so the fallback is to hand the agent a link into Facebook's own
   * inbox rather than silently dropping the message.
   */
  const [sendFailure, setSendFailure] = useState<{
    message: string;
    conversation: InboxConversation;
    draft: string;
  } | null>(null);
  const [tags, setTags] = useState<CustomerTag[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [tagBusy, setTagBusy] = useState(false);
  const [newArrivalCount, setNewArrivalCount] = useState(0);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // Below md the list and the chat are separate screens.
  const [mobileView, setMobileView] = useState<"list" | "chat">(
    () => (searchParams.get(CONVERSATION_PARAM) ? "chat" : "list"),
  );
  // Below xl the customer panel is a drawer.
  const [customerDrawerOpen, setCustomerDrawerOpen] = useState(false);
  const customerDrawerRef = useRef<HTMLDivElement>(null);
  useModalFocus(customerDrawerOpen, customerDrawerRef);
  useEffect(() => {
    if (!customerDrawerOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setCustomerDrawerOpen(false); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [customerDrawerOpen]);

  const attachmentPreviewUrls = useImagePreviews(attachments);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate per-browser flags after mount
    setImportantIds(readStoredIds(IMPORTANT_STORAGE_KEY));
    setResolvedIds(readStoredIds(RESOLVED_STORAGE_KEY));
  }, []);

  useEffect(() => {
    if (conversations.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off re-keying of per-browser flags once threads are known
    setImportantIds((current) => {
      const next = migrateStoredIds(current, conversations);
      if (!next) return current;
      writeStoredIds(IMPORTANT_STORAGE_KEY, next);
      return next;
    });
    setResolvedIds((current) => {
      const next = migrateStoredIds(current, conversations);
      if (!next) return current;
      writeStoredIds(RESOLVED_STORAGE_KEY, next);
      return next;
    });
  }, [conversations]);

  /** Max attachments per message, matching the backend's cap on a single send. */
  const MAX_ATTACHMENTS = 10;

  /**
   * Accepts an attachment from the file picker, a drop, or a clipboard paste.
   * Returns a rejection reason (shown next to that file) or null once staged.
   */
  const acceptAttachment = useCallback(
    (file: File): string | null => {
      // Facebook's own Send API cap; reject here so the failure is specific
      // instead of a Graph error.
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

  usePasteImage(Boolean(selectedId) && !sending, acceptAttachment);

  /**
   * `silent` is used by the background refreshes below: a failed background
   * refresh (one dropped request) shouldn't clear an inbox the user is
   * actively looking at, and shouldn't flash the skeleton loader.
   */
  const loadInbox = useCallback(async (signal?: AbortSignal, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }

    try {
      const json = await apiFetch<InboxResponse>("/api/facebook/inbox", {
        signal,
      });

      const nextConversations = dedupeConversations(json.conversations ?? []);

      if (silent) {
        // A conversation id this client has never seen before — a genuinely
        // new person writing in, not just a new message on an existing
        // thread (that already shows via unreadCount/the badge).
        setConversations((previous) => {
          const previousById = new Map(
            previous.map((conversation) => [conversation.threadId, conversation]),
          );
          const arrived = nextConversations.filter(
            (conversation) => !previousById.has(conversation.threadId),
          ).length;
          if (arrived > 0) setNewArrivalCount((count) => count + arrived);

          // Each poll only ever carries a conversation's latest 20 messages
          // — folding it in by id instead of replacing wholesale keeps any
          // older page the user has already scrolled up to load.
          return nextConversations.map((conversation) => {
            const prior = previousById.get(conversation.threadId);
            return prior
              ? { ...conversation, messages: mergeMessages(prior.messages, conversation.messages) }
              : conversation;
          });
        });
      } else {
        setConversations(nextConversations);
      }

      setPages(json.pages ?? []);
      setWarnings(json.warnings ?? []);
      setSelectedId((current) =>
        current && nextConversations.some((conversation) => conversation.threadId === current)
          ? current
          : (nextConversations[0]?.threadId ?? null),
      );
      if (!silent) setError(null);
    } catch (caughtError) {
      if (caughtError instanceof DOMException && caughtError.name === "AbortError") return;
      if (silent) return; // Transient poll failure — keep showing the last good data.
      setConversations([]);
      setPages([]);
      setWarnings([]);
      setSelectedId(null);
      setError(caughtError instanceof Error ? caughtError.message : tc("genericError"));
    } finally {
      if (!signal?.aborted && !silent) setLoading(false);
    }
  }, [tc]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    loadInbox(controller.signal);
    return () => controller.abort();
  }, [loadInbox]);

  // Mirrors the open thread into the URL. `replace`, not `push`: switching
  // threads is not a page the back button should have to walk back through.
  useEffect(() => {
    const params = new URLSearchParams(searchParams.toString());
    if (selectedId) params.set(CONVERSATION_PARAM, selectedId);
    else params.delete(CONVERSATION_PARAM);
    const nextQuery = params.toString();
    router.replace(nextQuery ? `${pathname}?${nextQuery}` : pathname, {
      scroll: false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selectedId is the source of truth; re-running on a searchParams identity change would fight the user
  }, [selectedId]);

  /**
   * Subscribes to the backend's SSE stream directly (the backend JWT is
   * attached as a header by `consumeEventStream`, same as every other call)
   * and refreshes the moment it fires — a message pushed into the database
   * by the Messenger webhook shows up with no poll delay. Bursts of events
   * (several messages arriving together) are debounced into one refresh.
   * Reconnects with backoff after a drop; paused while the tab isn't
   * visible, resumed (with an immediate catch-up refresh) when it becomes
   * visible again.
   */
  useEffect(() => {
    let stopped = false;
    let controller: AbortController | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 1_000;

    const scheduleRefresh = () => {
      if (debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        loadInbox(undefined, true);
      }, 500);
    };

    const connect = async () => {
      if (controller || document.visibilityState !== "visible") return;
      controller = new AbortController();
      try {
        await consumeEventStream("inbox/stream", {
          signal: controller.signal,
          onOpen: () => {
            retryDelay = 1_000;
          },
          onEvent: (event) => {
            if (event.type === "conversation") scheduleRefresh();
          },
        });
        if (!stopped) throw new Error("SSE stream ended");
      } catch {
        // Falls through to the retry schedule below.
      } finally {
        controller = null;
        if (!stopped && document.visibilityState === "visible") {
          retryTimer = setTimeout(() => {
            retryDelay = Math.min(retryDelay * 2, 30_000);
            void connect();
          }, retryDelay);
        }
      }
    };
    const disconnect = () => {
      controller?.abort();
      controller = null;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        loadInbox(undefined, true); // catch up immediately on returning to the tab
        void connect();
      } else {
        disconnect();
      }
    };

    void connect();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      stopped = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      disconnect();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [loadInbox]);

  /**
   * Backstop for a silently-dead stream (a proxy that swallows SSE without
   * ever firing `onerror`): a poll well behind the realtime push above, so a
   * dropped connection is never more than this long before it catches up.
   */
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      loadInbox(undefined, true);
    }, 15_000);
    return () => clearInterval(timer);
  }, [loadInbox]);

  /** The only place this page calls Facebook live: resyncs every Page's conversations into the database, then re-reads the database. */
  const handleReload = useCallback(async () => {
    setSyncing(true);
    try {
      await apiFetch("inbox/sync", { method: "POST" });
    } catch {
      // Best-effort: still worth re-reading whatever is already stored.
    } finally {
      setSyncing(false);
    }
    await loadInbox();
  }, [loadInbox]);

  const isUnread = useCallback(
    (conversation: InboxConversation) => conversation.unreadCount > 0 && !readIds.has(conversation.threadId),
    [readIds],
  );

  const conversationsById = useMemo(
    () => new Map(conversations.map((conversation) => [conversation.threadId, conversation])),
    [conversations],
  );

  /** Waiting over an hour on the Page's reply — surfaced in "Quan trọng" even if nobody starred it. */
  const isOverdue = useCallback((conversation: InboxConversation) => {
    if (hasPageReplied(conversation)) return false;
    const latest = lastCustomerMessage(conversation)?.createdTime;
    if (!latest) return false;
    const elapsed = Date.now() - new Date(latest).getTime();
    return Number.isFinite(elapsed) && elapsed > OVERDUE_REPLY_MS;
  }, []);

  /** Manually starred, or auto-escalated for sitting unanswered too long. */
  const isImportant = useCallback(
    (conversationId: string) => {
      if (importantIds.has(conversationId)) return true;
      const conversation = conversationsById.get(conversationId);
      return conversation ? isOverdue(conversation) : false;
    },
    [importantIds, conversationsById, isOverdue],
  );

  // Every distinct tag currently in view, for the filter row — derived from
  // the conversations already loaded rather than a separate API call, so it
  // never drifts out of sync with what's actually on screen.
  const availableTags = useMemo(() => {
    const byId = new Map<string, CustomerTag>();
    for (const conversation of conversations) {
      for (const tag of conversation.customer.tags ?? []) byId.set(tag.id, tag);
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [conversations]);

  const filteredConversations = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("vi");

    return conversations
      .filter((conversation) => {
        const latestText = latestMessage(conversation)?.message ?? "";
        const matchesTab =
          tab === "all" ||
          (tab === "unread" && isUnread(conversation)) ||
          (tab === "important" && isImportant(conversation.threadId));
        const matchesPage = !pageFilter || conversation.page.id === pageFilter;
        const matchesTag =
          tagFilters.length === 0 ||
          (conversation.customer.tags ?? []).some((tag) => tagFilters.includes(tag.id));
        const matchesQuery =
          !normalizedQuery ||
          conversation.customer.name.toLocaleLowerCase("vi").includes(normalizedQuery) ||
          conversation.page.name.toLocaleLowerCase("vi").includes(normalizedQuery) ||
          (conversation.customer.tags ?? []).some((tag) =>
            tag.name.toLocaleLowerCase("vi").includes(normalizedQuery),
          ) ||
          latestText.toLocaleLowerCase("vi").includes(normalizedQuery);

        return matchesTab && matchesPage && matchesTag && matchesQuery;
      })
      // Pinned first (most recently pinned highest), everything else by
      // recency. Re-sorted here as well as on the server so an optimistic pin
      // moves the row without waiting for a refetch.
      .sort((a, b) => {
        if (Boolean(a.pinnedAt) !== Boolean(b.pinnedAt)) return a.pinnedAt ? -1 : 1;
        if (a.pinnedAt && b.pinnedAt) return b.pinnedAt.localeCompare(a.pinnedAt);
        return (b.updatedTime ?? "").localeCompare(a.updatedTime ?? "");
      });
  }, [conversations, tab, pageFilter, tagFilters, query, isUnread, isImportant]);

  const selectedConversation =
    filteredConversations.find((conversation) => conversation.threadId === selectedId) ??
    filteredConversations[0] ??
    null;

  const stats = useMemo<InboxStats>(
    () => ({
      total: conversations.length,
      unread: conversations.filter(isUnread).length,
      replied: conversations.filter(hasPageReplied).length,
    }),
    [conversations, isUnread],
  );

  const importantCount = useMemo(
    () => conversations.filter((conversation) => isImportant(conversation.threadId)).length,
    [conversations, isImportant],
  );

  const conversationPages = useMemo(() => {
    const seen = new Map<string, FacebookPage>();
    for (const conversation of conversations) seen.set(conversation.page.id, conversation.page);
    return [...seen.values()];
  }, [conversations]);

  // Visible even when the browser tab is in the background — the nudge a
  // pure in-page badge can't give. Reset on unmount so leaving the inbox
  // doesn't leave a stale "(3) Inbox" title on another page.
  useEffect(() => {
    document.title =
      stats.unread > 0 ? t("pageTitleWithUnread", { count: stats.unread }) : t("pageTitle");
  }, [stats.unread, t]);
  useEffect(() => () => {
    document.title = "Martech100";
  }, []);

  /** Only 20 messages load by default; scrolling to the top fetches the previous page. */
  const canLoadOlder = Boolean(
    selectedConversation &&
      selectedConversation.messages[0]?.createdTime &&
      selectedConversation.messages.length < selectedConversation.messageCount,
  );

  const loadOlderMessages = useCallback(async () => {
    if (!selectedConversation || loadingOlder) return;
    const oldest = selectedConversation.messages[0];
    if (!oldest?.createdTime) return;
    if (selectedConversation.messages.length >= selectedConversation.messageCount) return;

    const threadId = selectedConversation.threadId;
    setLoadingOlder(true);
    try {
      const result = await apiFetch<{ messages: InboxMessage[]; hasMore: boolean }>(
        `inbox/conversations/${threadId}/messages?before=${encodeURIComponent(oldest.createdTime)}`,
      );
      setConversations((current) =>
        current.map((item) =>
          item.threadId === threadId
            ? { ...item, messages: [...result.messages, ...item.messages] }
            : item,
        ),
      );
    } catch {
      // Nothing arrived; the thread keeps what it already shows.
    } finally {
      setLoadingOlder(false);
    }
  }, [loadingOlder, selectedConversation]);

  /**
   * Threads already checked against Facebook this session — so reopening the
   * same stale thread twice doesn't fire a second Graph API call.
   */
  const staleCheckedRef = useRef<Set<string>>(new Set());

  /**
   * Messenger only lets a Page send within 24h of the customer's last
   * message — so a thread nobody has touched in 24h+ is exactly the one most
   * likely to have drifted from Facebook's own copy. Opening it fetches the
   * real latest message via Graph API and, if it differs from what we had
   * stored, patches it in.
   */
  const refreshIfStale = useCallback((conversation: InboxConversation) => {
    if (staleCheckedRef.current.has(conversation.threadId)) return;
    const updatedAt = conversation.updatedTime
      ? new Date(conversation.updatedTime).getTime()
      : 0;
    const isStale = !Number.isFinite(updatedAt) || Date.now() - updatedAt > STALE_AFTER_MS;
    if (!isStale) return;

    staleCheckedRef.current.add(conversation.threadId);
    apiFetch<{ updated: boolean; conversation: InboxConversation }>(
      `inbox/conversations/${conversation.threadId}/refresh`,
      { method: "POST" },
    )
      .then((result) => {
        if (!result.updated) return;
        setConversations((current) =>
          current.map((item) =>
            item.threadId === result.conversation.threadId
              ? { ...result.conversation, messages: mergeMessages(item.messages, result.conversation.messages) }
              : item,
          ),
        );
      })
      .catch(() => {
        // Best-effort: the thread still shows whatever we already had stored.
      });
  }, []);

  const selectConversation = (conversationId: string) => {
    setSelectedId(conversationId);
    setSendError(null);
    setMobileView("chat");

    const conversation = conversations.find((item) => item.threadId === conversationId);
    if (conversation) refreshIfStale(conversation);

    const alreadyRead = readIds.has(conversationId);
    setReadIds((current) => {
      if (current.has(conversationId)) return current;
      const next = new Set(current);
      next.add(conversationId);
      return next;
    });
    // Persisted server-side immediately, independently of anything Facebook
    // itself does. Fire-and-forget: the optimistic `readIds` update above
    // already reflects "read" on screen either way.
    if (!alreadyRead) {
      void apiFetch(`inbox/conversations/${conversationId}/read`, {
        method: "PATCH",
      }).catch(() => undefined);
    }
  };

  const toggleImportant = (conversationId: string) => {
    setImportantIds((current) => {
      const next = toggleInSet(current, conversationId);
      writeStoredIds(IMPORTANT_STORAGE_KEY, next);
      return next;
    });
  };

  const toggleResolved = (conversationId: string) => {
    setResolvedIds((current) => {
      const next = toggleInSet(current, conversationId);
      writeStoredIds(RESOLVED_STORAGE_KEY, next);
      return next;
    });
  };

  // Tags are per-Page, so the picker reloads whenever the selected thread
  // belongs to a different Page.
  const selectedPageRowId = selectedConversation?.page.rowId;
  useEffect(() => {
    if (!selectedPageRowId) return;
    let cancelled = false;
    apiFetch<CustomerTag[]>(`crm/tags?pageId=${selectedPageRowId}`)
      .then((loaded) => {
        if (!cancelled) setTags(loaded);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [selectedPageRowId]);

  /**
   * Only this Page's tags belong in the picker. Filtering here rather than
   * clearing state on every switch means the previous Page's tags can never
   * flash up while the new list loads.
   */
  const pageTags = useMemo(
    () => tags.filter((tag) => tag.pageId === selectedPageRowId),
    [tags, selectedPageRowId],
  );

  /** Pins or unpins a thread, moving it to (or out of) the top of the list. */
  const handleTogglePin = async (conversation: InboxConversation) => {
    const pinned = !conversation.pinnedAt;
    // Optimistic: the list reorders on pinnedAt, so the row jumps immediately.
    setConversations((current) =>
      current.map((item) =>
        item.threadId === conversation.threadId
          ? { ...item, pinnedAt: pinned ? new Date().toISOString() : null }
          : item,
      ),
    );

    try {
      await apiFetch(`inbox/conversations/${conversation.threadId}/pin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinned }),
      });
    } catch {
      // Put it back where it was rather than leaving a lie on screen.
      setConversations((current) =>
        current.map((item) =>
          item.threadId === conversation.threadId
            ? { ...item, pinnedAt: conversation.pinnedAt ?? null }
            : item,
        ),
      );
    }
  };

  /** Writes the customer's full tag set, then mirrors it into the list. */
  const applyTags = async (customerId: string, tagIds: string[]) => {
    setTagBusy(true);
    try {
      await apiFetch(`crm/customers/${customerId}/tags`, {
        method: "PATCH",
        body: JSON.stringify({ tags: tagIds }),
      });
      const chosen = pageTags.filter((tag) => tagIds.includes(tag.id));
      setConversations((current) =>
        current.map((item) =>
          item.customer.customerId === customerId
            ? { ...item, customer: { ...item.customer, tags: chosen } }
            : item,
        ),
      );
    } catch (caughtError) {
      setSendError(
        caughtError instanceof Error ? caughtError.message : t("tagUpdateFailed"),
      );
    } finally {
      setTagBusy(false);
    }
  };

  /** Creates a tag on this Page and puts it straight on the customer. */
  const handleCreateTag = async () => {
    const name = tagDraft.trim();
    const pageRowId = selectedConversation?.page.rowId;
    const customerId = selectedConversation?.customer.customerId;
    if (!name || !pageRowId || !customerId || tagBusy) return;

    setTagBusy(true);
    try {
      const created = await apiFetch<CustomerTag>("crm/tags", {
        method: "POST",
        body: JSON.stringify({ pageId: pageRowId, name }),
      });
      setTags((current) => [...current, created]);
      setTagDraft("");
      const next = [
        ...(selectedConversation?.customer.tags ?? []).map((tag) => tag.id),
        created.id,
      ];
      await apiFetch(`crm/customers/${customerId}/tags`, {
        method: "PATCH",
        body: JSON.stringify({ tags: next }),
      });
      setConversations((current) =>
        current.map((item) =>
          item.customer.customerId === customerId
            ? {
                ...item,
                customer: {
                  ...item.customer,
                  tags: [...(item.customer.tags ?? []), created],
                },
              }
            : item,
        ),
      );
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

  /** The chat header's tag button: the drawer below xl, the right column's tag block on xl+. */
  const openTags = () => {
    if (window.matchMedia(XL_MEDIA_QUERY).matches) {
      document
        .getElementById(customerTagsAnchorId("column"))
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      return;
    }
    setCustomerDrawerOpen(true);
  };

  /**
   * Plain text still goes through the backend (`/api/facebook/inbox` →
   * InboxSyncService.sendMessage), which persists the Message row itself.
   *
   * A file does NOT: it's sent straight to Facebook's Send API from this
   * Next.js server (`/api/facebook/inbox/send-attachment`), bypassing the
   * backend's own Graph API call path entirely. That route writes nothing
   * to our database — the message only gets persisted once Facebook's own
   * `message_echoes` webhook event lands — so the bubble shown here is
   * genuinely optimistic: built from the local File (a blob url, its name/
   * size/mime) rather than from anything the server gave back. The next
   * SSE-triggered reload replaces it with the authoritative, backend-hosted
   * version once the echo arrives.
   */
  const sendPayload = async (
    text: string,
    files: File[],
    options?: { attachmentType?: MessageAttachment["type"] },
  ): Promise<boolean> => {
    if (!selectedConversation || !selectedConversation.customer.id || sending) return false;
    // A file on its own is a valid message, so only an empty draft AND no
    // attachment is a no-op.
    if (!text && files.length === 0) return false;
    // Synchronous re-entry guard — see sendInFlightRef's comment above.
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
        form.append("pageId", selectedConversation.page.id);
        form.append("recipientId", selectedConversation.customer.id);
        if (text) form.append("message", text);
        for (const file of files) form.append("files", file);
        // Lets the server recognize a retried/duplicated request (a flaky
        // network layer resending the same POST, or a UI double-fire that
        // slipped past sendInFlightRef) as the one-already-sent instead of
        // calling Facebook's Send API — and so the Page's own inbox — again.
        form.append("idempotencyKey", crypto.randomUUID());
        const json = await apiFetch<{
          messages: Array<{ id?: string; createdTime?: string }>;
        }>("/api/facebook/inbox/send-attachment", {
          method: "POST",
          body: form,
        });
        // The route sends attachments first, then the caption — mirror that
        // order so each local file lines up with its own result entry.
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
            from: { id: selectedConversation.page.id, name: selectedConversation.page.name },
            isFromPage: true,
          });
        });
        if (text) {
          const result = results[files.length];
          sentMessages.push({
            id: result?.id || crypto.randomUUID(),
            message: text,
            createdTime: result?.createdTime ?? now,
            from: { id: selectedConversation.page.id, name: selectedConversation.page.name },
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
            pageId: selectedConversation.page.id,
            recipientId: selectedConversation.customer.id,
            message: text,
          }),
        });
        for (const item of json) {
          sentMessages.push({
            id: item.id ?? crypto.randomUUID(),
            message: item.message ?? text,
            createdTime: item.createdTime ?? now,
            from: { id: selectedConversation.page.id, name: selectedConversation.page.name },
            isFromPage: true,
          });
        }
      }

      setConversations((current) =>
        current.map((conversation) => {
          if (conversation.threadId !== selectedConversation.threadId) return conversation;
          // A background SSE refresh can land the authoritative, webhook-persisted
          // version of this same message (same fbMessageId) before this request's
          // own response gets here — most likely for an attachment/sticker, which
          // isn't persisted synchronously the way a plain text reply is. Merge by
          // id instead of blindly appending so that race doesn't double the bubble.
          const mergedMessages = mergeMessages(conversation.messages, sentMessages);
          return {
            ...conversation,
            messages: mergedMessages,
            messageCount:
              conversation.messageCount + (mergedMessages.length - conversation.messages.length),
            updatedTime: mergedMessages.at(-1)?.createdTime ?? conversation.updatedTime,
          };
        }),
      );
      return true;
    } catch (caughtError) {
      const message =
        caughtError instanceof Error ? caughtError.message : t("sendFailed");
      setSendError(message);
      // Keep the draft: the popup offers to copy it across to Facebook.
      setSendFailure({ message, conversation: selectedConversation, draft: text });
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

  /** A sticker sends the instant it's picked — no staging, no caption. */
  const handleSendSticker = (file: File) => {
    void sendPayload("", [file], { attachmentType: "sticker" });
  };

  const selectedIsImportant = selectedConversation ? isImportant(selectedConversation.threadId) : false;
  const selectedIsResolved = selectedConversation ? resolvedIds.has(selectedConversation.threadId) : false;

  return (
    <DashboardShell
      platform="facebook"
      activeItem="inbox"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
      navBadges={{ inbox: stats.unread }}
    >
      <main
        ref={viewportRef}
        className={
          mobileView === "chat"
            ? "flex h-[calc(var(--chat-viewport-height,100dvh)-72px)] min-h-0 w-full min-w-0 flex-col gap-3 overflow-hidden px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-5 md:gap-4 md:px-5 md:pb-4 md:pt-4 lg:gap-[18px] lg:pt-5"
            : "flex h-[calc(var(--chat-viewport-height,100dvh)-72px)] w-full min-w-0 flex-col gap-4 overflow-hidden px-4 pb-4 pt-4 sm:px-5 lg:gap-[18px] lg:pt-5"
        }
      >
        {/* Below md the chat is its own screen: drop the title/KPI block so the
            header, messages and composer fit in one viewport. */}
        <div className={mobileView === "chat" ? "hidden shrink-0 md:block" : "shrink-0"}>
          <InboxHeader stats={stats} loading={loading} pageCount={pages.length} />
        </div>

        {(error || warnings.length > 0) && (
          <div className="shrink-0 space-y-2">
            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
            {warnings.length > 0 && (
              <details className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
                <summary className="cursor-pointer font-medium">
                  {t("fanpagesFailedToLoad", { count: warnings.length })}
                </summary>
                <ul className="mt-1.5 space-y-1">
                  {warnings.map((warning) => (
                    <li key={warning.pageId}>
                      {warning.pageName}: {warning.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3.5 md:grid-cols-[minmax(280px,340px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(340px,390px)_minmax(0,1fr)_minmax(300px,328px)]">
          <ConversationList
            className={mobileView === "chat" ? "hidden md:flex" : "flex"}
            conversations={filteredConversations}
            totalCount={conversations.length}
            unreadCount={stats.unread}
            importantCount={importantCount}
            tab={tab}
            onTabChange={setTab}
            query={query}
            onQueryChange={setQuery}
            pages={conversationPages}
            pageFilter={pageFilter}
            onPageFilterChange={setPageFilter}
            selectedId={selectedConversation?.threadId ?? null}
            onSelect={selectConversation}
            isUnread={isUnread}
            isImportant={isImportant}
            loading={loading}
            onRefresh={() => void handleReload()}
            syncing={syncing}
            availableTags={availableTags}
            tagFilters={tagFilters}
            onTagFiltersChange={setTagFilters}
            onTogglePin={(conversation) => void handleTogglePin(conversation)}
            newArrivalCount={newArrivalCount}
            onDismissNewArrivals={() => setNewArrivalCount(0)}
          />

          <ChatPanel
            className={mobileView === "list" ? "hidden md:flex" : "flex"}
            conversation={selectedConversation}
            loading={loading}
            draft={draft}
            onDraftChange={setDraft}
            onSend={handleSend}
            sending={sending}
            sendError={sendError}
            isImportant={selectedIsImportant}
            onToggleImportant={() => selectedConversation && toggleImportant(selectedConversation.threadId)}
            isResolved={selectedIsResolved}
            onToggleResolved={() => selectedConversation && toggleResolved(selectedConversation.threadId)}
            onBack={() => setMobileView("list")}
            onOpenCustomer={() => setCustomerDrawerOpen(true)}
            onOpenTags={openTags}
            isPinned={Boolean(selectedConversation?.pinnedAt)}
            onTogglePin={() => selectedConversation && void handleTogglePin(selectedConversation)}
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
            className="hidden 2xl:flex"
            variant="column"
            conversation={selectedConversation}
            isResolved={selectedIsResolved}
            tagging={tagging}
          />
        </div>

        {customerDrawerOpen && (
          <div ref={customerDrawerRef} className="fixed inset-0 z-50 2xl:hidden" role="dialog" aria-modal="true" aria-label={t("customerInfo")}>
            <button
              type="button"
              aria-label={t("closeCustomerInfo")}
              onClick={() => setCustomerDrawerOpen(false)}
              className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
            />
            <CustomerPanel
              className="absolute inset-y-0 right-0 flex w-[min(92vw,360px)]"
              variant="drawer"
              conversation={selectedConversation}
              isResolved={selectedIsResolved}
              tagging={tagging}
              onClose={() => setCustomerDrawerOpen(false)}
            />
          </div>
        )}
      </main>

      {sendFailure && (
        <SendFailureDialog
          failure={sendFailure}
          onClose={() => setSendFailure(null)}
        />
      )}
    </DashboardShell>
  );
}

/**
 * Shown when Messenger refuses a reply. The usual cause is the 24-hour
 * window: Facebook only lets a Page answer within 24h of the customer's last
 * message, and no amount of retrying changes that. Rather than lose the
 * draft, hand the agent the thread on Facebook — where the Page inbox can
 * still reply under human-agent rules — with the text ready to paste.
 */
function SendFailureDialog({
  failure,
  onClose,
}: {
  failure: { message: string; conversation: InboxConversation; draft: string };
  onClose: () => void;
}) {
  const t = useTranslations("inbox.inboxDashboard");
  const tc = useTranslations("common");
  const [copied, setCopied] = useState(false);
  const { conversation, draft, message } = failure;

  // The thread link when we have one; otherwise the Page's own inbox, which
  // is as close as we can get without Facebook's thread id.
  const facebookUrl =
    conversation.link ??
    `https://www.facebook.com/${conversation.page.id}/inbox`;

  const copyDraft = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="send-failure-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label={tc("close")}
        onClick={onClose}
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
      />
      <div className="relative max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E5EBF5] bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#111827]">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300">
            <AlertIcon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2
              id="send-failure-title"
              className="text-[15px] font-bold text-[#17243D] dark:text-slate-100"
            >
              {t("sendFailureTitle")}
            </h2>
            <p className="mt-1 text-[13px] text-[#52627A] dark:text-slate-400">{message}</p>
            <p className="mt-2 text-[12px] text-[#71819A] dark:text-slate-500">
              {t.rich("sendFailureHint", {
                name: conversation.customer.name,
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
          </div>
        </div>

        {draft && (
          <div className="mt-3 rounded-xl border border-[#E5EBF5] bg-[#F7F9FE] p-3 dark:border-slate-700 dark:bg-slate-900">
            <p className="whitespace-pre-wrap break-words text-[13px] text-[#354B6B] dark:text-slate-200">
              {draft}
            </p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          {draft && (
            <button
              type="button"
              onClick={copyDraft}
              className="h-9 rounded-xl border border-[#DCE4F0] px-3 text-[13px] font-semibold text-[#52627A] transition hover:bg-[#F1F5FB] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
            >
              {copied ? t("copied") : t("copyContent")}
            </button>
          )}
          <a
            href={facebookUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-9 items-center gap-1.5 rounded-xl bg-[#2563EB] px-3 text-[13px] font-semibold text-white transition hover:bg-[#1D4ED8]"
          >
            {t("messageViaFacebook")}
            <ExternalLinkIcon className="h-3.5 w-3.5" />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-xl px-3 text-[13px] font-semibold text-[#71819A] transition hover:bg-[#F1F5FB] dark:text-slate-400 dark:hover:bg-white/5"
          >
            {tc("close")}
          </button>
        </div>
      </div>
    </div>
  );
}
