"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  LuCheck,
  LuClock,
  LuLayers,
  LuListFilter,
  LuMail,
  LuMessageSquareMore,
  LuMessagesSquare,
  LuRefreshCw,
  LuSearchX,
  LuX,
} from "react-icons/lu";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { AlertIcon } from "@/app/workspace/components/icons";
import {
  listFilterCodec,
  nullableTextFilterCodec,
  setFilterCodec,
  textFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import {
  ConversationListShell,
  ConversationRow,
  InboxShell,
  inboxUi,
  toUnifiedThreadKey,
  type InboxFilterTab,
  type UnifiedAccount,
  type UnifiedConversation,
  type UnifiedInboxSource,
  type UnifiedTag,
  type UnifiedThreadKey,
  type UnifiedThreadMutation,
} from "@/app/workspace/inbox-shared";
import { TagFilterDropdown } from "@/app/workspace/facebook/inbox/tag-filter-dropdown";
import {
  consumeUnifiedInboxStream,
  listUnifiedConversations,
  setUnifiedConversationPinned,
  setUnifiedConversationReadState,
  syncUnifiedInbox,
} from "@/services/unifiedInboxService";
import { FacebookThreadAdapter } from "./facebook-thread-adapter";
import { ZaloThreadAdapter } from "./zalo-thread-adapter";

type OmnichannelTab = "all" | "unread" | "unanswered" | "important";
type ChannelFilter = "ALL" | UnifiedInboxSource;

const PAGE_SIZE = 40;
const IMPORTANT_STORAGE_KEY = "martech100.omnichannel.important";
const RESOLVED_STORAGE_KEY = "martech100.omnichannel.resolved";

function readStoredSet(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set<string>();
  }
}

function writeStoredSet(key: string, values: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...values]));
  } catch {
    // Storage can be unavailable (private browsing).
  }
}

function toggleSetValue(current: Set<string>, value: string) {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

function sortUnified(rows: UnifiedConversation[]) {
  return [...rows].sort((a, b) => {
    const manualOrder = (b.markedUnreadAt ?? "").localeCompare(
      a.markedUnreadAt ?? "",
    );
    if (manualOrder) return manualOrder;
    const aTime = a.lastMessageAt ? Date.parse(a.lastMessageAt) : 0;
    const bTime = b.lastMessageAt ? Date.parse(b.lastMessageAt) : 0;
    if (a.pinnedAt && b.pinnedAt) return bTime === aTime ? 0 : bTime - aTime;
    if (a.pinnedAt) return -1;
    if (b.pinnedAt) return 1;
    return bTime - aTime;
  });
}

function parseSourceParam(value: string | null): UnifiedInboxSource | null {
  if (value === "FACEBOOK" || value === "ZALO") return value;
  return null;
}

const numberFormatter = new Intl.NumberFormat("vi-VN");

function formatTabCount(value: number): number | string {
  if (value < 1000) return value;
  const compact =
    value >= 10_000
      ? Math.round(value / 1000).toString()
      : (value / 1000).toFixed(1).replace(/\.0$/, "");
  return `${compact}k`;
}

const CHANNEL_FILTER_CODEC = {
  read(params: URLSearchParams, key: string): ChannelFilter | undefined {
    const value = params.get(key);
    return value === "ALL" || value === "FACEBOOK" || value === "ZALO"
      ? value
      : undefined;
  },
  write(params: URLSearchParams, key: string, value: ChannelFilter) {
    params.delete(key);
    if (value !== "ALL") params.set(key, value);
  },
};

const OMNICHANNEL_TAB_CODEC = {
  read(params: URLSearchParams, key: string): OmnichannelTab | undefined {
    const value = params.get(key) ?? params.get("tab");
    return value === "all" ||
      value === "unread" ||
      value === "unanswered" ||
      value === "important"
      ? value
      : undefined;
  },
  write(params: URLSearchParams, key: string, value: OmnichannelTab) {
    params.delete(key);
    params.delete("tab");
    if (value !== "all") params.set(key, value);
  },
};

export function OmnichannelInboxDashboard() {
  const t = useTranslations("inbox.omnichannel");
  const tList = useTranslations("inbox.conversationList");
  const tTime = useTranslations("inbox.time");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectedSource = parseSourceParam(searchParams.get("source"));
  const selectedId = searchParams.get("conversation");
  const selectedKey: UnifiedThreadKey | null =
    selectedSource && selectedId
      ? toUnifiedThreadKey(selectedSource, selectedId)
      : null;

  const [channelFilter, setChannelFilter] = useUrlFilterState<ChannelFilter>(
    "channel",
    "ALL",
    CHANNEL_FILTER_CODEC,
  );
  const [tab, setTab] = useUrlFilterState<OmnichannelTab>(
    "filter",
    "all",
    OMNICHANNEL_TAB_CODEC,
  );
  const [accountFilter, setAccountFilter] = useUrlFilterState<string | null>(
    "account",
    null,
    nullableTextFilterCodec,
  );
  const [tagFilters, setTagFilters] = useUrlFilterState<string[]>(
    "tag",
    [],
    listFilterCodec,
  );
  const [query, setQuery] = useUrlFilterState<string>("q", "", textFilterCodec);

  const [conversations, setConversations] = useState<UnifiedConversation[]>([]);
  const [accounts, setAccounts] = useState<UnifiedAccount[]>([]);
  const [availableTags, setAvailableTags] = useState<UnifiedTag[]>([]);
  const [totalAll, setTotalAll] = useState(0);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [unansweredTotal, setUnansweredTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [mobileView, setMobileView] = useState<"list" | "chat">(() =>
    selectedKey ? "chat" : "list",
  );
  const [detailDrawerOpen, setDetailDrawerOpen] = useState(false);
  const [importantKeys, setImportantKeys] = useUrlFilterState<Set<string>>(
    "star",
    new Set<string>(),
    setFilterCodec,
  );
  const [resolvedKeys, setResolvedKeys] = useState<Set<string>>(new Set());
  const [threadRefreshSignal, setThreadRefreshSignal] = useState(0);

  const selectedKeyRef = useRef<UnifiedThreadKey | null>(selectedKey);
  useEffect(() => {
    selectedKeyRef.current = selectedKey;
  }, [selectedKey]);

  const conversationsRef = useRef<UnifiedConversation[]>(conversations);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    setImportantKeys((current) =>
      current.size > 0 ? current : readStoredSet(IMPORTANT_STORAGE_KEY),
    );
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate per-browser flags after mount
    setResolvedKeys(readStoredSet(RESOLVED_STORAGE_KEY));
  }, [setImportantKeys]);

  const setUrlSelection = useCallback(
    (source: UnifiedInboxSource | null, id: string | null) => {
      const nextParams = new URLSearchParams(window.location.search);
      if (source && id) {
        nextParams.set("source", source);
        nextParams.set("conversation", id);
      } else {
        nextParams.delete("source");
        nextParams.delete("conversation");
      }
      const suffix = nextParams.toString();
      router.replace(suffix ? `${pathname}?${suffix}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  const [debouncedQuery, setDebouncedQuery] = useState(query);
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing search applies immediately
      setDebouncedQuery("");
      return;
    }
    const timer = setTimeout(() => setDebouncedQuery(trimmed), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const loadedLimitRef = useRef(PAGE_SIZE);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const fetchSeqRef = useRef(0);
  const inFlightRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const serverTab: Exclude<OmnichannelTab, "important"> =
    tab === "important" ? "all" : tab;

  const fetchList = useCallback(
    async ({
      signal,
      silent = false,
      offset = 0,
      append = false,
    }: {
      signal?: AbortSignal;
      silent?: boolean;
      offset?: number;
      append?: boolean;
    } = {}) => {
      if (append && loadingMoreRef.current) return;
      const seq = append ? fetchSeqRef.current : ++fetchSeqRef.current;
      inFlightRef.current = true;

      if (append) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
      } else if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
        setError(null);
      }

      const requestLimit = append
        ? PAGE_SIZE
        : Math.max(PAGE_SIZE, loadedLimitRef.current);

      try {
        const result = await listUnifiedConversations(
          {
            source: channelFilter === "ALL" ? null : channelFilter,
            onlyUnanswered: serverTab === "unanswered" ? true : undefined,
            unreadOnly: serverTab === "unread" ? true : undefined,
            accountId: accountFilter,
            q: debouncedQuery,
            tagIds: tagFilters.length > 0 ? tagFilters : undefined,
            limit: requestLimit,
            offset,
          },
          signal,
        );
        if (signal?.aborted || seq !== fetchSeqRef.current) return;

        setConversations((previous) => {
          if (!append) return result.conversations;
          const byKey = new Map(
            previous.map((item) => [toUnifiedThreadKey(item.source, item.id), item]),
          );
          for (const item of result.conversations) {
            byKey.set(toUnifiedThreadKey(item.source, item.id), item);
          }
          return sortUnified(Array.from(byKey.values()));
        });
        if (append) {
          loadedLimitRef.current = offset + result.conversations.length;
        }
        setAccounts(result.accounts ?? []);
        setAvailableTags(result.tags ?? []);
        setTotalAll(result.totalAll ?? result.conversations.length);
        setUnreadTotal(result.unreadTotal ?? 0);
        setUnansweredTotal(result.unansweredTotal ?? 0);
        setHasMore(Boolean(result.hasMore));
        if (!silent) setError(null);
      } catch (caughtError) {
        if (caughtError instanceof DOMException && caughtError.name === "AbortError") {
          return;
        }
        if (seq !== fetchSeqRef.current) return;
        if (silent) return;
        setError(
          caughtError instanceof Error ? caughtError.message : t("loadError"),
        );
      } finally {
        if (append) {
          loadingMoreRef.current = false;
        }
        if (seq === fetchSeqRef.current) {
          inFlightRef.current = false;
        }
        if (!signal?.aborted && seq === fetchSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [accountFilter, channelFilter, debouncedQuery, serverTab, t, tagFilters],
  );

  // Reload whenever server-side filter parameters change.
  useEffect(() => {
    loadedLimitRef.current = PAGE_SIZE;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the unified inbox API after mount/filter change
    void fetchList({ signal: controller.signal, silent: false });
    return () => controller.abort();
  }, [fetchList]);

  const refreshVisibleInbox = useCallback(() => {
    if (!inFlightRef.current) {
      void fetchList({ silent: true });
    }
    // A selected thread may be absent from the current filtered list.
    if (selectedKeyRef.current) setThreadRefreshSignal((value) => value + 1);
  }, [fetchList]);

  const fetchListRef = useRef(fetchList);
  const refreshVisibleInboxRef = useRef(refreshVisibleInbox);
  useEffect(() => {
    fetchListRef.current = fetchList;
    refreshVisibleInboxRef.current = refreshVisibleInbox;
  }, [fetchList, refreshVisibleInbox]);

  // Unified SSE stream: connects once and keeps the stream open across tab/filter changes.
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
        void fetchListRef.current({ silent: true });
      }, 400);
    };

    const connect = async () => {
      if (stopped || controller || document.visibilityState !== "visible") return;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      const attempt = new AbortController();
      controller = attempt;
      try {
        await consumeUnifiedInboxStream({
          signal: attempt.signal,
          onOpen: () => {
            retryDelay = 1_000;
          },
          onConversationEvent: (event) => {
            scheduleRefresh();
            if (
              event.conversationId &&
              selectedKeyRef.current ===
                toUnifiedThreadKey(event.source, event.conversationId)
            ) {
              setThreadRefreshSignal((value) => value + 1);
            }
          },
        });
        if (!stopped) throw new Error("Unified SSE stream ended");
      } catch {
        // Retry with exponential backoff below.
      } finally {
        if (controller === attempt) controller = null;
        if (!attempt.signal.aborted && !stopped && document.visibilityState === "visible") {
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

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshVisibleInboxRef.current();
        void connect();
      } else {
        disconnect();
      }
    };

    void connect();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stopped = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Backstop poll in case a proxy silently drops SSE.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      refreshVisibleInbox();
    }, 20_000);
    return () => clearInterval(timer);
  }, [refreshVisibleInbox]);

  const visibleConversations = useMemo(() => {
    if (tab === "unread") {
      return conversations.filter((item) => item.unreadCount > 0);
    }
    if (tab === "important") {
      return conversations.filter((item) =>
        importantKeys.has(toUnifiedThreadKey(item.source, item.id)),
      );
    }
    return conversations;
  }, [conversations, importantKeys, tab]);

  const selectedConversation = useMemo(() => {
    if (!selectedKey) return null;
    return (
      conversations.find(
        (item) => toUnifiedThreadKey(item.source, item.id) === selectedKey,
      ) ?? null
    );
  }, [conversations, selectedKey]);

  const importantCount = useMemo(
    () =>
      conversations.filter((item) =>
        importantKeys.has(toUnifiedThreadKey(item.source, item.id)),
      ).length,
    [conversations, importantKeys],
  );

  const hasOfflineZaloAccount = useMemo(
    () =>
      accounts.some(
        (account) =>
          account.source === "ZALO" &&
          account.status !== "connected" &&
          account.status !== "reconnecting",
      ),
    [accounts],
  );

  const activeAccount = useMemo(
    () => accounts.find((account) => account.id === accountFilter) ?? null,
    [accountFilter, accounts],
  );

  const handleToggleImportant = useCallback((key: UnifiedThreadKey) => {
    setImportantKeys((current) => {
      const next = toggleSetValue(current, key);
      writeStoredSet(IMPORTANT_STORAGE_KEY, next);
      return next;
    });
  }, [setImportantKeys]);

  const handleToggleResolved = useCallback((key: UnifiedThreadKey) => {
    setResolvedKeys((current) => {
      const next = toggleSetValue(current, key);
      writeStoredSet(RESOLVED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const readPendingRef = useRef(new Set<string>());
  const handleReadState = useCallback(
    async (conversation: UnifiedConversation, unread: boolean) => {
      const key = toUnifiedThreadKey(conversation.source, conversation.id);
      if (readPendingRef.current.has(key)) return;
      readPendingRef.current.add(key);
      try {
        const result = await setUnifiedConversationReadState(
          conversation.source,
          conversation.id,
          unread,
        );
        setConversations((current) =>
          sortUnified(
            current.map((item) =>
              toUnifiedThreadKey(item.source, item.id) === key
                ? {
                    ...item,
                    unreadCount: result.unreadCount,
                    markedUnreadAt: result.markedUnreadAt,
                  }
                : item,
            ),
          ),
        );
        setUnreadTotal((count) => {
          const wasUnread = conversation.unreadCount > 0;
          const nowUnread = result.unreadCount > 0;
          if (wasUnread === nowUnread) return count;
          return Math.max(0, count + (nowUnread ? 1 : -1));
        });
        if (unread && selectedKeyRef.current === key) {
          setUrlSelection(null, null);
          setMobileView("list");
        }
      } catch (caughtError) {
        setError(
          caughtError instanceof Error ? caughtError.message : t("loadError"),
        );
      } finally {
        readPendingRef.current.delete(key);
      }
    },
    [setUrlSelection, t],
  );

  const pendingPins = useRef(new Set<UnifiedThreadKey>());
  const handleTogglePin = useCallback(
    async (conversation: Pick<UnifiedConversation, "source" | "id" | "pinnedAt">) => {
      const key = toUnifiedThreadKey(conversation.source, conversation.id);
      if (pendingPins.current.has(key)) return;
      pendingPins.current.add(key);
      const nextPinned = !conversation.pinnedAt;
      const optimisticPinnedAt = nextPinned ? new Date().toISOString() : null;

      setConversations((current) =>
        sortUnified(
          current.map((item) =>
            toUnifiedThreadKey(item.source, item.id) === key
              ? { ...item, pinnedAt: optimisticPinnedAt }
              : item,
          ),
        ),
      );

      try {
        const result = await setUnifiedConversationPinned(
          conversation.source,
          conversation.id,
          nextPinned,
        );
        setConversations((current) =>
          sortUnified(
            current.map((item) =>
              toUnifiedThreadKey(item.source, item.id) === key
                ? { ...item, pinnedAt: result.pinnedAt }
                : item,
            ),
          ),
        );
        return result;
      } catch (error) {
        setError(error instanceof Error ? error.message : t("pinFailed"));
        setConversations((current) =>
          sortUnified(
            current.map((item) =>
              toUnifiedThreadKey(item.source, item.id) === key
                ? { ...item, pinnedAt: conversation.pinnedAt }
                : item,
            ),
          ),
        );
      } finally {
        pendingPins.current.delete(key);
      }
    },
    [t],
  );

  const handleSelectConversation = useCallback(
    (conversation: UnifiedConversation) => {
      setUrlSelection(conversation.source, conversation.id);
      setMobileView("chat");
      setDetailDrawerOpen(false);
      if (conversation.unreadCount > 0) {
        void handleReadState(conversation, false);
      }
    },
    [handleReadState, setUrlSelection],
  );

  const handleSyncAndRefresh = useCallback(async () => {
    setSyncing(true);
    setError(null);
    let syncFailed = false;
    try {
      await syncUnifiedInbox(channelFilter === "ALL" ? null : channelFilter);
    } catch (caughtError) {
      syncFailed = true;
      setError(
        caughtError instanceof Error ? caughtError.message : t("loadError"),
      );
    } finally {
      setSyncing(false);
    }
    await fetchList({ silent: syncFailed });
  }, [channelFilter, fetchList, t]);

  const handleConversationMutated = useCallback(
    (key: UnifiedThreadKey, patch: UnifiedThreadMutation) => {
      const existing = conversationsRef.current.find(
        (item) => toUnifiedThreadKey(item.source, item.id) === key,
      );
      if (
        existing &&
        patch.needsReply !== undefined &&
        existing.needsReply !== patch.needsReply
      ) {
        const delta = patch.needsReply ? 1 : -1;
        setUnansweredTotal((count) => Math.max(0, count + delta));
      }
      setConversations((current) =>
        sortUnified(
          current.map((item) =>
            toUnifiedThreadKey(item.source, item.id) === key
              ? { ...item, ...patch }
              : item,
          ),
        ),
      );
      if (patch.tags && patch.tags.length > 0) {
        setAvailableTags((current) => {
          const existingIds = new Set(current.map((tag) => tag.id));
          const missing = patch.tags!.filter((tag) => !existingIds.has(tag.id));
          if (missing.length === 0) return current;
          return [...current, ...missing].sort((a, b) =>
            a.name.localeCompare(b.name, "vi"),
          );
        });
      }
    },
    [],
  );

  const handleConversationRemoved = useCallback(
    (key: UnifiedThreadKey) => {
      setConversations((current) =>
        current.filter(
          (item) => toUnifiedThreadKey(item.source, item.id) !== key,
        ),
      );
      setUrlSelection(null, null);
      setDetailDrawerOpen(false);
      setMobileView("list");
    },
    [setUrlSelection],
  );

  const hasFilters =
    channelFilter !== "ALL" ||
    Boolean(accountFilter) ||
    tagFilters.length > 0 ||
    query.trim().length > 0 ||
    tab !== "all";

  const clearAllFilters = () => {
    setChannelFilter("ALL");
    setAccountFilter(null);
    setTagFilters([]);
    setQuery("");
    setTab("all");
  };

  const tabs: InboxFilterTab<OmnichannelTab>[] = [
    { id: "all", label: t("tabs.all"), count: formatTabCount(totalAll) },
    { id: "unread", label: t("tabs.unread"), count: formatTabCount(unreadTotal) },
    { id: "unanswered", label: t("tabs.unanswered"), count: formatTabCount(unansweredTotal) },
    { id: "important", label: t("tabs.important"), count: formatTabCount(importantCount) },
  ];

  const selectedIndex = visibleConversations.findIndex(
    (item) => toUnifiedThreadKey(item.source, item.id) === selectedKey,
  );

  const header = (
    <header className="flex shrink-0 flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
      <div className="min-w-0 xl:flex-1">
        <div className="flex flex-wrap items-center gap-3 xl:gap-4">
          <h1
            className={`text-[26px] font-bold leading-none tracking-[-0.03em] sm:text-[32px] xl:text-[38px] ${inboxUi.textPrimary}`}
          >
            {t("title")}
          </h1>
          <span
            className={`inline-flex h-8 items-center gap-2 rounded-full border border-[#E3E9F3] bg-white pl-1.5 pr-3.5 text-sm font-semibold shadow-[0_4px_12px_rgba(15,35,70,0.05)] xl:h-9 xl:pl-2 xl:pr-4 dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1B2E] dark:shadow-none ${inboxUi.textPrimary}`}
          >
            <PlatformIcon icon="channels" className="h-5 w-5 text-[#1877F2] dark:text-[#60A5FA]" />
            {t("allChannels")}
          </span>
        </div>
        <p className={`mt-1.5 text-sm leading-6 ${inboxUi.textSecondary}`}>
          {t("subtitle")}
        </p>
      </div>

      <dl className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0 xl:w-[min(680px,calc(100vw-660px))] xl:shrink-0 xl:gap-3 [&::-webkit-scrollbar]:hidden">
        <SummaryKpiCard
          label={t("stats.conversations")}
          value={totalAll}
          note={
            accounts.length > 0
              ? t("stats.channelsCount", { count: accounts.length })
              : t("stats.noAccounts")
          }
          icon={<LuMessageSquareMore className="h-5 w-5" />}
          tone="blue"
          pending={loading && totalAll === 0}
        />
        <SummaryKpiCard
          label={t("stats.unread")}
          value={unreadTotal}
          note={
            totalAll > 0
              ? `${Math.round((unreadTotal / totalAll) * 100)}%`
              : "0%"
          }
          icon={<LuMail className="h-5 w-5" />}
          tone="violet"
          pending={loading && totalAll === 0}
        />
        <SummaryKpiCard
          label={t("stats.unanswered")}
          value={unansweredTotal}
          note={
            totalAll > 0
              ? `${Math.round((unansweredTotal / totalAll) * 100)}%`
              : "0%"
          }
          icon={<LuClock className="h-5 w-5" />}
          tone="amber"
          pending={loading && totalAll === 0}
        />
      </dl>
    </header>
  );

  const banners =
    error || hasOfflineZaloAccount ? (
      <>
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
            <AlertIcon className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
        {hasOfflineZaloAccount && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100"
          >
            <AlertIcon className="h-4 w-4 shrink-0" />
            {t("offlineNotice")}
          </div>
        )}
      </>
    ) : undefined;

  const handleListScroll = useCallback(() => {
    if (tab === "important" || !hasMore || loading || loadingMoreRef.current) return;
    const container = listScrollRef.current;
    if (!container) return;
    const distanceToBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceToBottom > 180) return;
    void fetchList({
      offset: conversationsRef.current.length,
      append: true,
    });
  }, [fetchList, hasMore, loading, tab]);

  const listColumn = (
    <ConversationListShell
      className={mobileView === "chat" ? "hidden md:flex" : "flex"}
      scrollRef={listScrollRef}
      onScroll={handleListScroll}
      ariaLabel={tList("ariaLabel")}
      query={query}
      onQueryChange={setQuery}
      searchPlaceholder={t("searchPlaceholder")}
      searchLabel={tList("searchLabel")}
      clearSearchLabel={tList("clearSearch")}
      searchAction={
        <UnifiedAccountFilterMenu
          accounts={accounts}
          channelFilter={channelFilter}
          accountFilter={accountFilter}
          onAccountFilterChange={setAccountFilter}
          loading={loading || refreshing || syncing}
          onRefresh={() => void handleSyncAndRefresh()}
        />
      }
      toolbar={
        <div className="flex w-full flex-col gap-2">
          {/* Channel segmented toggle */}
          <div
            role="group"
            aria-label={t("channelLabel")}
            className={`grid grid-cols-3 gap-1 rounded-xl p-1 ${inboxUi.inset}`}
          >
            {(
              [
                { id: "ALL", label: t("channelAll"), icon: null },
                { id: "FACEBOOK", label: t("channelFacebook"), icon: "facebook" as const },
                { id: "ZALO", label: t("channelZalo"), icon: "zalo" as const },
              ] as const
            ).map((option) => {
              const active = channelFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setChannelFilter(option.id);
                    if (listScrollRef.current) {
                      listScrollRef.current.scrollTop = 0;
                    }
                    if (
                      accountFilter &&
                      option.id !== "ALL" &&
                      activeAccount?.source !== option.id
                    ) {
                      setAccountFilter(null);
                    }
                  }}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-semibold transition ${inboxUi.focusRing} ${
                    active
                      ? "bg-white text-[#17243D] shadow-sm dark:bg-[#1877F2]/20 dark:text-white"
                      : `${inboxUi.textSecondary} hover:text-[#17243D] dark:hover:text-white`
                  }`}
                >
                  {option.icon && <PlatformIcon icon={option.icon} className="h-3.5 w-3.5 shrink-0" />}
                  <span className="truncate">{option.label}</span>
                </button>
              );
            })}
          </div>

          {(availableTags.length > 0 || activeAccount) && (
            <div className="flex flex-wrap items-center gap-2">
              {availableTags.length > 0 && (
                <TagFilterDropdown
                  tags={availableTags}
                  selectedTagIds={tagFilters}
                  onChange={setTagFilters}
                />
              )}
              {activeAccount && (
                <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[#1877F2]/25 bg-[#1877F2]/[0.07] py-0.5 pl-2 pr-1 text-[12px] font-medium text-[#1565D8] dark:border-[#1877F2]/35 dark:bg-[#1877F2]/10 dark:text-[#8DBBFF]">
                  <PlatformIcon
                    icon={activeAccount.source === "FACEBOOK" ? "facebook" : "zalo"}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span className="max-w-[140px] truncate">{activeAccount.label}</span>
                  <button
                    type="button"
                    onClick={() => setAccountFilter(null)}
                    title={t("filters.clearAccountFilter")}
                    aria-label={t("filters.clearAccountFilter")}
                    className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition hover:bg-[#1877F2]/15 ${inboxUi.focusRing}`}
                  >
                    <LuX className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              )}
            </div>
          )}
        </div>
      }
      tabs={tabs}
      activeTab={tab}
      onTabChange={(nextTab) => {
        setTab(nextTab);
        if (listScrollRef.current) {
          listScrollRef.current.scrollTop = 0;
        }
      }}
      tabsAriaLabel={tList("filterTabsAriaLabel")}
      busy={refreshing || syncing}
      busyLabel={tList("reloading")}
      loading={loading}
      isEmpty={visibleConversations.length === 0}
      emptyState={
        <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
          <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${inboxUi.inset} ${inboxUi.textMuted}`}>
            {hasFilters ? (
              <LuSearchX className="h-5 w-5" aria-hidden="true" />
            ) : (
              <LuMessagesSquare className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <div>
            <p className={`text-[14px] font-semibold ${inboxUi.textPrimary}`}>
              {hasFilters ? t("empty.filteredTitle") : t("empty.defaultTitle")}
            </p>
            <p className={`mt-1 max-w-[260px] text-[12.5px] leading-5 ${inboxUi.textMuted}`}>
              {hasFilters
                ? t("empty.filteredDescription")
                : t("empty.defaultDescription")}
            </p>
          </div>
          {hasFilters && (
            <button
              type="button"
              onClick={clearAllFilters}
              className={`rounded-xl border border-[#DCE4F0] px-3.5 py-1.5 text-[12.5px] font-semibold transition hover:bg-[#F3F7FD] dark:border-[rgba(120,160,220,0.2)] dark:hover:bg-white/[0.05] ${inboxUi.textPrimary} ${inboxUi.focusRing}`}
            >
              {t("filters.clearAll")}
            </button>
          )}
        </div>
      }
      footer={
        loadingMore ? (
          <div className="flex items-center justify-center gap-2 px-2 py-3 text-[12px] text-[#8290A8] dark:text-[#6B7A91]">
            <LuRefreshCw className="h-3.5 w-3.5 animate-spin" />
            <span>{t("loadingMore")}</span>
          </div>
        ) : undefined
      }
    >
      <ul className="flex flex-col">
        {visibleConversations.map((conversation, index) => {
          const key = toUnifiedThreadKey(conversation.source, conversation.id);
          const selected = key === selectedKey;
          const hideDivider =
            selected ||
            index === selectedIndex - 1 ||
            index === visibleConversations.length - 1;

          return (
            <ConversationRow
              key={key}
              id={key}
              source={conversation.source}
              showChannelBadge
              contactName={conversation.contactName?.trim() || t("defaultCustomer")}
              avatarUrl={conversation.avatarUrl}
              accountLabel={conversation.accountLabel}
              accountStatus={conversation.accountStatus}
              showAccountBadge
              isGroup={conversation.threadType === "GROUP"}
              previewText={
                conversation.lastMessagePreview?.trim() ||
                conversation.lastMessage?.trim() ||
                t("noMessages")
              }
              lastMessageIsFromSelf={conversation.lastMessageIsFromSelf}
              youPrefix={tList("youPrefix")}
              timestamp={conversation.lastMessageAt}
              unreadCount={conversation.unreadCount}
              pinned={Boolean(conversation.pinnedAt)}
              important={importantKeys.has(key)}
              selected={selected}
              hideDivider={hideDivider}
              tags={conversation.tags}
              timeLabelFn={tTime}
              onSelect={() => handleSelectConversation(conversation)}
              onTogglePin={() => void handleTogglePin(conversation)}
              onToggleRead={(markUnread) => void handleReadState(conversation, markUnread)}
              labels={{
                groupBadge: t("groupThread"),
                pinned: tList("pinned"),
                pinToTop: tList("pinToTop"),
                unpin: tList("unpin"),
                markRead: tList("markRead"),
                markUnread: tList("markUnread"),
                important: tList("important"),
              }}
            />
          );
        })}
      </ul>
    </ConversationListShell>
  );

  const activeThread =
    selectedSource && selectedId && selectedKey ? (
      selectedSource === "FACEBOOK" ? (
        <FacebookThreadAdapter
          key={selectedKey}
          conversationId={selectedId}
          summary={selectedConversation}
          refreshSignal={threadRefreshSignal}
          isImportant={importantKeys.has(selectedKey)}
          onToggleImportant={() => handleToggleImportant(selectedKey)}
          isResolved={resolvedKeys.has(selectedKey)}
          onToggleResolved={() => handleToggleResolved(selectedKey)}
          listPinnedAt={selectedConversation?.pinnedAt}
          onTogglePin={(pinnedAt) => handleTogglePin({ source: selectedSource, id: selectedId, pinnedAt })}
          onBack={() => setMobileView("list")}
          detailDrawerOpen={detailDrawerOpen}
          onDetailDrawerOpenChange={setDetailDrawerOpen}
          chatClassName={mobileView === "list" ? "hidden md:flex" : "flex"}
          detailClassName="hidden 2xl:flex"
          onConversationMutated={(patch) =>
            handleConversationMutated(selectedKey, patch)
          }
        />
      ) : (
        <ZaloThreadAdapter
          key={selectedKey}
          conversationId={selectedId}
          summary={selectedConversation}
          refreshSignal={threadRefreshSignal}
          isImportant={importantKeys.has(selectedKey)}
          onToggleImportant={() => handleToggleImportant(selectedKey)}
          isResolved={resolvedKeys.has(selectedKey)}
          onToggleResolved={() => handleToggleResolved(selectedKey)}
          listPinnedAt={selectedConversation?.pinnedAt}
          onTogglePin={(pinnedAt) => handleTogglePin({ source: selectedSource, id: selectedId, pinnedAt })}
          onBack={() => setMobileView("list")}
          detailDrawerOpen={detailDrawerOpen}
          onDetailDrawerOpenChange={setDetailDrawerOpen}
          chatClassName={mobileView === "list" ? "hidden md:flex" : "flex"}
          detailClassName="hidden 2xl:flex"
          onConversationMutated={(patch) =>
            handleConversationMutated(selectedKey, patch)
          }
          onConversationRemoved={() => handleConversationRemoved(selectedKey)}
        />
      )
    ) : (
      <>
        <section
          aria-label={t("title")}
          className={`${mobileView === "list" ? "hidden md:flex" : "flex"} h-[calc(100dvh-104px)] min-h-[420px] min-w-0 flex-col items-center justify-center gap-4 p-8 text-center md:h-full md:min-h-0 ${inboxUi.panel}`}
        >
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F1FF] text-[#1877F2] dark:bg-[#1877F2]/15 dark:text-[#5B9BFF]">
            <LuMessagesSquare className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className={`text-[15px] font-semibold ${inboxUi.textPrimary}`}>
              {t("empty.selectTitle")}
            </p>
            <p className={`mt-1 max-w-[340px] text-[13px] leading-5 ${inboxUi.textMuted}`}>
              {t("empty.selectHint")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileView("list")}
            className={`rounded-xl px-4 py-2 text-[13px] font-semibold md:hidden ${inboxUi.primaryButton} ${inboxUi.focusRing}`}
          >
            {t("empty.viewList")}
          </button>
        </section>

        <aside
          aria-label={t("channelDetailsTitle")}
          className={`hidden h-full min-h-0 flex-col items-center justify-center p-6 text-center 2xl:flex ${inboxUi.panel}`}
        >
          <p className={`text-[14px] font-semibold ${inboxUi.textPrimary}`}>
            {t("channelDetailsTitle")}
          </p>
          <p className={`mt-1 text-[12.5px] leading-5 ${inboxUi.textMuted}`}>
            {t("empty.selectHint")}
          </p>
        </aside>
      </>
    );

  return (
    <DashboardShell
      platform="omnichannel"
      activeItem="omnichannel-inbox"
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder={t("searchPlaceholder")}
      mobileTitle={t("mobileTitle")}
      navBadges={{ "omnichannel-inbox": unreadTotal }}
    >
      <InboxShell
        mobileView={mobileView}
        header={header}
        banners={banners}
        list={listColumn}
        activeThread={activeThread}
      />
    </DashboardShell>
  );
}

const KPI_TONES = {
  blue: {
    card: "border-[#D6E4FB] bg-[linear-gradient(135deg,#F3F8FF_0%,#FFFFFF_100%)] dark:border-[rgba(64,136,255,0.28)] dark:bg-[linear-gradient(135deg,#10234A_0%,#0C1830_100%)]",
    tile: "bg-[#DCE9FF] text-[#1668D9] dark:bg-[#1F3F8F] dark:text-[#A9CBFF]",
    note: "text-[#2A6FD6] dark:text-[#7DB2FF]",
  },
  violet: {
    card: "border-[#E4DDFB] bg-[linear-gradient(135deg,#F7F4FF_0%,#FFFFFF_100%)] dark:border-[rgba(139,112,255,0.28)] dark:bg-[linear-gradient(135deg,#1C1945_0%,#111530_100%)]",
    tile: "bg-violet-100 text-violet-600 dark:bg-violet-600/40 dark:text-violet-100",
    note: "text-violet-600 dark:text-violet-300",
  },
  amber: {
    card: "border-[#FBE6C7] bg-[linear-gradient(135deg,#FFF9F0_0%,#FFFFFF_100%)] dark:border-[rgba(245,158,11,0.26)] dark:bg-[linear-gradient(135deg,#2D210E_0%,#141522_100%)]",
    tile: "bg-amber-100 text-amber-600 dark:bg-amber-500/25 dark:text-amber-200",
    note: "text-amber-600 dark:text-amber-300",
  },
} as const;

function SummaryKpiCard({
  label,
  value,
  note,
  icon,
  tone,
  pending,
}: {
  label: string;
  value: number;
  note: string;
  icon: React.ReactNode;
  tone: keyof typeof KPI_TONES;
  pending: boolean;
}) {
  const styles = KPI_TONES[tone];
  return (
    <div
      className={`flex min-w-[180px] shrink-0 snap-start items-center gap-3 rounded-2xl border px-3.5 py-2.5 shadow-[0_8px_24px_rgba(15,35,70,0.05)] sm:min-w-0 sm:shrink xl:min-h-[76px] dark:shadow-[0_16px_36px_rgba(0,0,0,0.28)] ${styles.card}`}
    >
      <span
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${styles.tile}`}
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <dt className={`truncate text-[12.5px] font-medium ${inboxUi.textSecondary}`}>
          {label}
        </dt>
        <dd className="mt-0.5 flex items-baseline gap-2">
          {pending ? (
            <span className="block h-6 w-12 animate-pulse rounded-md bg-[#E3E9F3] dark:bg-white/10" />
          ) : (
            <>
              <span className={`text-[22px] font-bold leading-7 tabular-nums ${inboxUi.textPrimary}`}>
                {numberFormatter.format(value)}
              </span>
              <span className={`truncate text-xs font-medium ${styles.note}`}>
                {note}
              </span>
            </>
          )}
        </dd>
      </div>
    </div>
  );
}

function UnifiedAccountFilterMenu({
  accounts,
  channelFilter,
  accountFilter,
  onAccountFilterChange,
  loading,
  onRefresh,
}: {
  accounts: UnifiedAccount[];
  channelFilter: ChannelFilter;
  accountFilter: string | null;
  onAccountFilterChange: (accountId: string | null) => void;
  loading: boolean;
  onRefresh: () => void;
}) {
  const t = useTranslations("inbox.omnichannel");
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const filteredAccounts = useMemo(
    () =>
      channelFilter === "ALL"
        ? accounts
        : accounts.filter((account) => account.source === channelFilter),
    [accounts, channelFilter],
  );

  return (
    <div ref={wrapRef} className="relative flex shrink-0 items-center gap-1.5">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={t("filters.accountFilter")}
        aria-label={t("filters.accountFilter")}
        className={`relative flex h-[42px] w-[42px] items-center justify-center rounded-xl border transition ${inboxUi.focusRing} ${
          accountFilter
            ? "border-[#1877F2]/40 bg-[#1877F2]/10 text-[#1877F2] dark:border-[#1877F2]/50 dark:text-[#7FB2FF]"
            : "border-[#E3E9F3] bg-white text-[#52627A] hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:text-white"
        }`}
      >
        <LuListFilter className="h-[18px] w-[18px]" aria-hidden="true" />
        {accountFilter && (
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#1877F2]" />
        )}
      </button>

      {open && (
        <AnchoredPopover
          anchorRef={buttonRef}
          width={264}
          placement="bottom"
          align="end"
          role="menu"
          className="max-h-[360px] overflow-y-auto rounded-2xl border border-[#E3E9F3] bg-white p-1.5 shadow-[0_16px_40px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1D33] dark:shadow-[0_18px_40px_rgba(0,0,0,0.5)]"
        >
          <p className={`px-2.5 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wide ${inboxUi.textMuted}`}>
            {t("filters.accountFilter")}
          </p>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={accountFilter === null}
            onClick={() => {
              onAccountFilterChange(null);
              setOpen(false);
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition hover:bg-[#F3F7FD] dark:hover:bg-white/[0.06] ${inboxUi.textPrimary}`}
          >
            <LuLayers className="h-4 w-4 shrink-0 text-[#1877F2]" />
            <span className="flex-1 truncate font-medium">{t("filters.allAccounts")}</span>
            {accountFilter === null && <LuCheck className="h-4 w-4 shrink-0 text-[#1877F2]" />}
          </button>

          {filteredAccounts.length === 0 ? (
            <p className={`px-2.5 py-2 text-[12px] ${inboxUi.textMuted}`}>
              {t("filters.noAccounts")}
            </p>
          ) : (
            filteredAccounts.map((account) => {
              const active = accountFilter === account.id;
              return (
                <button
                  key={`${account.source}:${account.id}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => {
                    onAccountFilterChange(account.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition hover:bg-[#F3F7FD] dark:hover:bg-white/[0.06] ${inboxUi.textPrimary}`}
                >
                  <PlatformIcon
                    icon={account.source === "FACEBOOK" ? "facebook" : "zalo"}
                    className="h-4 w-4 shrink-0"
                  />
                  <span className="flex-1 truncate">{account.label}</span>
                  {active && <LuCheck className="h-4 w-4 shrink-0 text-[#1877F2]" />}
                </button>
              );
            })
          )}

          <div className="my-1.5 h-px bg-[#EDF1F7] dark:bg-[rgba(120,160,220,0.12)]" />
          <button
            type="button"
            role="menuitem"
            disabled={loading}
            onClick={() => {
              setOpen(false);
              onRefresh();
            }}
            className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium transition hover:bg-[#F3F7FD] disabled:opacity-50 dark:hover:bg-white/[0.06] ${inboxUi.textPrimary}`}
          >
            <LuRefreshCw className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} />
            {loading ? t("filters.syncing") : t("filters.refresh")}
          </button>
        </AnchoredPopover>
      )}
    </div>
  );
}
