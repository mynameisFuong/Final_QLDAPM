"use client";
import { channelContext, selectChannel } from "@/lib/channel-context";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { useTranslations } from "next-intl";
import { useMediaQuery } from "@/app/platforms/hooks/use-media-query";
import { InboxShell, ConversationListShell, ConversationRow } from "@/app/workspace/inbox-shared";
import {
  AlertIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  FilterIcon,
  InboxIcon,
  LinkIcon,
  MessageIcon,
  MoreIcon,
  RefreshIcon,
  UserPlusIcon,
} from "@/app/workspace/components/icons";
import { useConversationSelection } from "@/app/workspace/components/use-conversation-selection";
import { useDismiss } from "@/app/workspace/facebook/inbox/chat-popover";
import { MemberFilterDropdown } from "@/app/workspace/facebook/inbox/member-filter-dropdown";
import { useAuth } from "@/context/AuthContext";
import { useOrganization } from "@/context/OrganizationContext";
import { ApiError, apiFetch } from "@/lib/api-client";
import { NOTIFICATION_NAVIGATION_EVENT } from "@/lib/notification-navigation";
import { consumeEventStream } from "@/lib/sse-client";
import { getZaloPersonalErrorMessage } from "@/services/integrations";
import {
  getMemberZaloConversation,
  listMemberZaloConversations,
  listMemberZaloTags,
  setMemberConversationPinned,
} from "@/services/organizationsService";
import { ZaloAvatar } from "./zalo-avatar";
import { ZaloInboxContactTools } from "./zalo-contact-tools";
import { ZaloDetailPane } from "./zalo-detail-pane";
import { ZaloThreadPane } from "./zalo-thread-pane";
import { shouldShowNoZaloAccount } from "./zalo-inbox-state";
import { readInboxUrlFilters, writeInboxUrlFilters } from "./zalo-inbox-url-filters";
import { useZaloThreadController, type ConversationUpdater } from "./use-zalo-thread-controller";
import inboxStyles from "./zalo-inbox.module.css";
import {
  canAttemptSend,
  CONVERSATIONS_PAGE_SIZE,
  CONVERSATION_LIST_SCROLL_THRESHOLD,
  CONVERSATION_PARAM,
  DATE_FILTER_PRESETS,
  formatDate,
  IMPORTANT_STORAGE_KEY,
  isDemoZaloAccount,
  mergeMessages,
  needsManualReconnect,
  normalizeConversationConnection,
  readStoredIds,
  REALTIME_EVENT_TYPES,
  REALTIME_REFRESH_DEBOUNCE_MS,
  realtimePayload,
  RESOLVED_STORAGE_KEY,
  resolveDateFilterRange,
  sortConversations,
  SYNC_SUMMARY_MS,
  toggleInSet,
  toZaloConversation,
  writeStoredIds,
  conversationAvatarFallbackUrl,
  conversationAvatarUrl,
  conversationDisplayName,
  conversationPreview,
  type DateFilterPreset,
  type FilterValue,
  type ZaloAccount,
  type ZaloContactSearchResult,
  type ZaloConversation,
  type ZaloFriendRequestOutcome,
  type ZaloRealtimeEventType,
  type ZaloSyncResponse,
  type ZaloTag,
} from "./zalo-inbox-types";

export { CONVERSATION_PARAM };

async function fetchZaloConversations<T extends { conversations?: ZaloConversation[] }>(
  params: URLSearchParams,
  signal?: AbortSignal,
): Promise<T & { inboxUnavailable?: boolean }> {
  try {
    return await apiFetch<T>(`inbox/zalo/conversations?${params.toString()}`, { signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { conversations: [], inboxUnavailable: true } as unknown as T & {
        inboxUnavailable: boolean;
      };
    }
    throw error;
  }
}

export function ZaloInboxDashboard() {
  const tz = useTranslations("inbox.zalo");
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const initialUrlFilters = useMemo(
    () => readInboxUrlFilters(new URLSearchParams(searchParams.toString())),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [selectedId, setSelectedId] = useConversationSelection();
  const t = useTranslations("inbox");
  const contactLabels = useTranslations("workspaceZalo.contactTools");
  const searchRef = useRef<HTMLInputElement>(null);
  const wide = useMediaQuery("(min-width: 96rem)");

  const [query, setQuery] = useState(initialUrlFilters.query);
  const [accounts, setAccounts] = useState<ZaloAccount[]>([]);
  const [loadedConversations, setConversations] = useState<ZaloConversation[]>([]);
  const [allTabIds, setAllTabIds] = useState<Set<string>>(() => new Set());
  const conversationListRef = useRef<HTMLDivElement>(null);
  const conversationsOffsetRef = useRef(0);
  const loadingMoreConversationsRef = useRef(false);
  const [conversationsHasMore, setConversationsHasMore] = useState(true);
  const [serverUnreadTotal, setServerUnreadTotal] = useState<number | null>(null);
  const [loadingMoreConversations, setLoadingMoreConversations] = useState(false);
  const [filterFetchLoading, setFilterFetchLoading] = useState(false);
  const [accountFilter, setAccountFilter] = useState<string | null>(initialUrlFilters.account);
  const [filter, setFilter] = useState<FilterValue>(initialUrlFilters.filter);
  const [importantIds, setImportantIds] = useState<Set<string>>(
    new Set(initialUrlFilters.important),
  );
  const [resolvedIds, setResolvedIds] = useState<Set<string>>(new Set());
  const [newArrivalCount, setNewArrivalCount] = useState(0);
  const [tagFilters, setTagFilters] = useState<string[]>(initialUrlFilters.tags);
  const [datePreset, setDatePreset] = useState<DateFilterPreset>(initialUrlFilters.date);
  const [customDateFrom, setCustomDateFrom] = useState(initialUrlFilters.from);
  const [customDateTo, setCustomDateTo] = useState(initialUrlFilters.to);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);
  const filterMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  useDismiss(filterMenuOpen, setFilterMenuOpen, filterMenuRef, filterMenuButtonRef);

  const [accountsLoading, setAccountsLoading] = useState(true);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [conversationsLoading, setConversationsLoading] = useState(true);
  const [conversationsError, setConversationsError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [inboxError, setInboxError] = useState<string | null>(null);

  const [contactSearchOpen, setContactSearchOpen] = useState(false);
  const [contactSearchAccountId, setContactSearchAccountId] = useState<string | null>(null);
  const [contactSearchPhone, setContactSearchPhone] = useState("");
  const [contactSearching, setContactSearching] = useState(false);
  const [contactSearchError, setContactSearchError] = useState<string | null>(null);
  const [contactSearchResult, setContactSearchResult] = useState<ZaloContactSearchResult | null>(
    null,
  );
  const [openingDirectChat, setOpeningDirectChat] = useState(false);
  const [friendRequestMessage, setFriendRequestMessage] = useState("");
  const [sendingFriendRequest, setSendingFriendRequest] = useState(false);
  const [friendRequestFeedback, setFriendRequestFeedback] = useState<string | null>(null);

  const [, setRealtimeConnected] = useState(false);
  const [, setLastRealtimeLatencyMs] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [mobileView, setMobileView] = useState<"list" | "chat">(() =>
    selectedId ? "chat" : "list",
  );
  const [accountsUnavailable, setAccountsUnavailable] = useState(false);
  const [conversationsUnavailable, setConversationsUnavailable] = useState(false);

  const [filterTagCatalogue, setFilterTagCatalogue] = useState<{
    scope: string;
    tags: ZaloTag[];
  }>({ scope: "", tags: [] });
  const [filterTagsLoading, setFilterTagsLoading] = useState(false);
  const [filterTagsError, setFilterTagsError] = useState<string | null>(null);

  const [detailPreference, setDetailsOpen] = useState<boolean | null>(
    () =>
      searchParams.has("media.images") ||
      searchParams.has("media.files") ||
      searchParams.has("mediaQ.images") ||
      searchParams.has("mediaQ.files") ? true : null,
  );
  const detailsOpen = detailPreference ?? wide;
  const [threadSearchOpen, setThreadSearchOpen] = useState(() =>
    [...searchParams.keys()].some((key) => key.startsWith("threadSearch.")),
  );
  const [toolsConversationId, setToolsConversationId] = useState<string | null>(null);

  const inboxUnavailable = accountsUnavailable || conversationsUnavailable;
  const { activeOrg: org } = useOrganization();
  const [viewAsUserIds, setViewAsUserIds] = useState<string[]>(initialUrlFilters.members);
  useEffect(() => {
    const owner = viewAsUserIds[0];
    if (user && org?.role === "ADMIN" && viewAsUserIds.length === 1 && owner !== user.id &&
        org.members.some(m => m.userId === owner)) {
      selectChannel("zalo", user.id, org.organization.id, owner);
    }
  }, [user, org, viewAsUserIds]);
  const isViewingOthers = viewAsUserIds.length > 0;
  const memberScope = JSON.stringify([org?.organization.id, ...viewAsUserIds]);
  const scopeRequest = useRef<{ key: string; controller: AbortController } | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    scopeRequest.current = { key: memberScope, controller };
    return () => controller.abort();
  }, [memberScope]);

  const conversations = useMemo(() => loadedConversations.filter((item) =>
    item.viewedAsUserId ? viewAsUserIds.includes(item.viewedAsUserId) : !isViewingOthers,
  ), [isViewingOthers, loadedConversations, viewAsUserIds]);


  useEffect(() => {
    const onPopState = () => {
      const values = readInboxUrlFilters(new URLSearchParams(window.location.search));
      setQuery(values.query);
      setAccountFilter(values.account);
      setFilter(values.filter);
      setTagFilters(values.tags);
      setDatePreset(values.date);
      setCustomDateFrom(values.from);
      setCustomDateTo(values.to);
      setViewAsUserIds(values.members);
      if (values.filter === "important" && values.important.length) {
        setImportantIds(new Set(values.important));
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    const current = new URLSearchParams(window.location.search);
    const next = writeInboxUrlFilters(current, {
      query,
      account: accountFilter,
      filter,
      tags: tagFilters,
      date: datePreset,
      from: customDateFrom,
      to: customDateTo,
      members: viewAsUserIds,
      important: [...importantIds],
    });
    if (current.toString() !== next.toString()) {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?${next}${window.location.hash}`,
      );
    }
  }, [
    accountFilter,
    customDateFrom,
    customDateTo,
    datePreset,
    filter,
    importantIds,
    query,
    tagFilters,
    viewAsUserIds,
  ]);

  const initialInboxLoading = conversationsLoading || (!isViewingOthers && accountsLoading);

  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const conversationsRef = useRef<ZaloConversation[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  const realtimeRefreshTimerRef = useRef<number | null>(null);
  const pendingRealtimeRefreshesRef = useRef<Map<string, string | undefined>>(new Map());
  const needsFullRealtimeRefreshRef = useRef(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hydrate per-browser flags after mount
    setImportantIds(
      initialUrlFilters.filter === "important" && initialUrlFilters.important.length
        ? new Set(initialUrlFilters.important)
        : readStoredIds(IMPORTANT_STORAGE_KEY),
    );
    setResolvedIds(readStoredIds(RESOLVED_STORAGE_KEY));
  }, [initialUrlFilters]);

  const toggleImportant = useCallback((conversationId: string) => {
    setImportantIds((current) => {
      const next = toggleInSet(current, conversationId);
      writeStoredIds(IMPORTANT_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const toggleResolved = useCallback((conversationId: string) => {
    setResolvedIds((current) => {
      const next = toggleInSet(current, conversationId);
      writeStoredIds(RESOLVED_STORAGE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!moreMenuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (!moreMenuRef.current?.contains(event.target as Node)) setMoreMenuOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMoreMenuOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreMenuOpen]);

  const loadAccounts = useCallback(
    async (signal?: AbortSignal) => {
      if (isViewingOthers) {
        setAccounts([]);
        setAccountsError(null);
        setAccountsUnavailable(false);
        setAccountsLoading(false);
        return;
      }
      setAccountsLoading(true);
      setAccountsError(null);
      try {
        const result = await apiFetch<{
          accounts?: ZaloAccount[];
          inboxUnavailable?: boolean;
        }>("/api/zalo/inbox/accounts", { signal });
        if (signal?.aborted) return;
        const incomingAccounts = result.accounts ?? [];
        setAccounts(incomingAccounts);
        setAccountsUnavailable(Boolean(result.inboxUnavailable));
        setAccountFilter((current) =>
          current && !incomingAccounts.some((account) => account.accountId === current)
            ? null
            : current,
        );
      } catch (caughtError) {
        if (signal?.aborted) return;
        setAccountsUnavailable(false);
        setAccountsError(
          caughtError instanceof Error
            ? caughtError.message
            : tz("couldNotRetrieveZaloAccounts"),
        );
      } finally {
        if (!signal?.aborted) setAccountsLoading(false);
      }
    },
    [isViewingOthers, tz],
  );

  const buildConversationFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query.trim());
    if (accountFilter) params.set("accountId", accountFilter);
    for (const tagId of tagFilters) params.append("tagIds", tagId);
    const { from, to } = resolveDateFilterRange(datePreset, customDateFrom, customDateTo);
    if (from) params.set("dateFrom", from.toISOString());
    if (to) params.set("dateTo", to.toISOString());
    return params;
  }, [accountFilter, customDateFrom, customDateTo, datePreset, query, tagFilters]);

  const loadConversations = useCallback(
    async (options?: { signal?: AbortSignal; silent?: boolean }) => {
      const scope = scopeRequest.current;
      if (scope?.key !== memberScope || scope.controller.signal.aborted) return;
      const signal = options?.signal
        ? AbortSignal.any([scope.controller.signal, options.signal])
        : scope.controller.signal;
      if (!options?.silent) {
        setConversationsLoading(true);
        setConversationsError(null);
      } else {
        setRefreshing(true);
      }

      try {
        let incoming: ZaloConversation[];
        if (isViewingOthers) {
          if (!org) return;
          const results = await Promise.all(
            viewAsUserIds.map((userId) =>
              listMemberZaloConversations(org.organization.id, userId, signal).then((result) =>
                result.conversations.map((conversation) =>
                  toZaloConversation(conversation, userId),
                ),
              ),
            ),
          );
          if (signal.aborted) return;
          incoming = results.flat();
          setConversationsUnavailable(false);
          if (!options?.silent) setConversationsHasMore(false);
        } else {
          const params = buildConversationFilterParams();
          params.set("limit", String(CONVERSATIONS_PAGE_SIZE));
          params.set("offset", "0");
          const result = await fetchZaloConversations<{
            conversations?: ZaloConversation[];
            hasMore?: boolean;
            unreadTotal?: number;
          }>(params, signal);
          if (signal.aborted) return;
          setConversationsUnavailable(Boolean(result.inboxUnavailable));
          incoming = (result.conversations ?? []).map(normalizeConversationConnection);
          if (typeof result.unreadTotal === "number") {
            setServerUnreadTotal(result.unreadTotal);
          }
          if (!options?.silent) {
            conversationsOffsetRef.current = incoming.length;
            setConversationsHasMore(Boolean(result.hasMore));
            setAllTabIds(new Set(incoming.map((item) => item.conversationId)));
          } else {
            setAllTabIds((previous) => {
              const next = new Set(previous);
              for (const item of incoming) next.add(item.conversationId);
              return next.size === previous.size ? previous : next;
            });
          }
        }
        setConversations((previous) => {
          const previousById = new Map(previous.map((item) => [item.conversationId, item]));
          if (options?.silent && previous.length > 0) {
            const arrived = incoming.filter((item) => !previousById.has(item.conversationId)).length;
            if (arrived > 0) setNewArrivalCount((count) => count + arrived);
          }
          const merged = incoming.map((item) => {
            const existing = previousById.get(item.conversationId);
            return {
              ...item,
              messages: mergeMessages(existing?.messages ?? [], item.messages),
            };
          });
          if (options?.silent) {
            const incomingIds = new Set(incoming.map((item) => item.conversationId));
            for (const item of previous) {
              if (!incomingIds.has(item.conversationId)) merged.push(item);
            }
          }
          return sortConversations(merged);
        });
        setConversationsError(null);
      } catch (caughtError) {
        if (signal.aborted) return;
        setConversationsUnavailable(false);
        setConversationsError(
          caughtError instanceof Error
            ? caughtError.message
            : tz("couldNotRetrieveZaloConversations"),
        );
      } finally {
        if (!signal.aborted) {
          setConversationsLoading(false);
          setRefreshing(false);
        }
      }
    },
    [buildConversationFilterParams, isViewingOthers, memberScope, org, tz, viewAsUserIds],
  );

  const loadMoreConversations = useCallback(async () => {
    if (
      filter !== "all" ||
      isViewingOthers ||
      !conversationsHasMore ||
      loadingMoreConversationsRef.current
    ) {
      return;
    }
    loadingMoreConversationsRef.current = true;
    setLoadingMoreConversations(true);
    try {
      const params = buildConversationFilterParams();
      params.set("limit", String(CONVERSATIONS_PAGE_SIZE));
      params.set("offset", String(conversationsOffsetRef.current));
      const result = await fetchZaloConversations<{
        conversations?: ZaloConversation[];
        hasMore?: boolean;
      }>(params);
      const incoming = (result.conversations ?? []).map(normalizeConversationConnection);
      conversationsOffsetRef.current += incoming.length;
      setConversationsHasMore(Boolean(result.hasMore));
      if (incoming.length > 0) {
        setAllTabIds((previous) => {
          const next = new Set(previous);
          for (const item of incoming) next.add(item.conversationId);
          return next.size === previous.size ? previous : next;
        });
        setConversations((previous) => {
          const existingIds = new Set(previous.map((item) => item.conversationId));
          const additions = incoming.filter((item) => !existingIds.has(item.conversationId));
          return additions.length > 0 ? sortConversations([...previous, ...additions]) : previous;
        });
      }
    } catch (caughtError) {
      setInboxError(
        caughtError instanceof Error ? caughtError.message : tz("couldNotLoadMoreZaloConversations"),
      );
    } finally {
      loadingMoreConversationsRef.current = false;
      setLoadingMoreConversations(false);
    }
  }, [buildConversationFilterParams, conversationsHasMore, filter, isViewingOthers, tz]);

  const handleConversationListScroll = useCallback(() => {
    if (filter !== "all") return;
    const container = conversationListRef.current;
    if (!container || loadingMoreConversationsRef.current || !conversationsHasMore) return;
    const distanceToBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (distanceToBottom > CONVERSATION_LIST_SCROLL_THRESHOLD) return;
    void loadMoreConversations();
  }, [conversationsHasMore, filter, loadMoreConversations]);

  const loadFilteredConversations = useCallback(
    async (activeFilter: FilterValue, signal?: AbortSignal) => {
      if (activeFilter === "all" || isViewingOthers) {
        setFilterFetchLoading(false);
        return;
      }
      setFilterFetchLoading(true);
      setInboxError(null);
      try {
        if (activeFilter === "unread") {
          const params = buildConversationFilterParams();
          params.set("unreadOnly", "true");
          const result = await fetchZaloConversations<{
            conversations?: ZaloConversation[];
            unreadTotal?: number;
          }>(params, signal);
          if (signal?.aborted) return;
          const incoming = (result.conversations ?? []).map(normalizeConversationConnection);
          if (!query.trim() && tagFilters.length === 0 && datePreset === "all") {
            setServerUnreadTotal(
              typeof result.unreadTotal === "number"
                ? result.unreadTotal
                : incoming.filter((item) => item.unreadCount > 0).length,
            );
          }
          setConversations((previous) => {
            const previousById = new Map(previous.map((item) => [item.conversationId, item]));
            const merged = incoming.map((item) => ({
              ...item,
              messages: mergeMessages(previousById.get(item.conversationId)?.messages ?? [], item.messages),
            }));
            const incomingIds = new Set(incoming.map((item) => item.conversationId));
            for (const item of previous) {
              if (!incomingIds.has(item.conversationId)) merged.push(item);
            }
            return sortConversations(merged);
          });
        } else {
          const missingIds = [...importantIds].filter(
            (id) => !conversationsRef.current.some((item) => item.conversationId === id),
          );
          if (missingIds.length > 0) {
            const fetched = await Promise.all(
              missingIds.map((id) =>
                apiFetch<ZaloConversation>(`inbox/zalo/conversations/${encodeURIComponent(id)}`, {
                  signal,
                })
                  .then(normalizeConversationConnection)
                  .catch(() => null),
              ),
            );
            if (signal?.aborted) return;
            const additions = fetched.filter((item): item is ZaloConversation => item !== null);
            if (additions.length > 0) {
              setConversations((previous) => {
                const existingIds = new Set(previous.map((item) => item.conversationId));
                const next = additions.filter((item) => !existingIds.has(item.conversationId));
                return next.length > 0 ? sortConversations([...previous, ...next]) : previous;
              });
            }
          }
        }
      } catch (caughtError) {
        if (signal?.aborted) return;
        setInboxError(
          caughtError instanceof Error ? caughtError.message : tz("couldNotLoadTheFilteredConversations"),
        );
      } finally {
        if (!signal?.aborted) setFilterFetchLoading(false);
      }
    },
    [buildConversationFilterParams, datePreset, importantIds, isViewingOthers, query, tagFilters, tz],
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    void loadFilteredConversations(filter, controller.signal);
    return () => controller.abort();
  }, [filter, loadFilteredConversations]);

  const upsertConversationIntoList = useCallback(
    (incoming: ZaloConversation, persistedAt?: string, outsideAccountFilter = false) => {
      if (!outsideAccountFilter && accountFilter && incoming.account.accountId !== accountFilter) {
        return;
      }
      const prevMatch = conversationsRef.current.find(
        (item) => item.conversationId === incoming.conversationId,
      );
      const wasUnread = (prevMatch?.unreadCount ?? 0) > 0;
      const nowUnread = incoming.unreadCount > 0;
      if (wasUnread !== nowUnread) {
        setServerUnreadTotal((current) =>
          current === null ? null : Math.max(0, current + (nowUnread ? 1 : -1)),
        );
      }
      setAllTabIds((previous) => {
        if (previous.has(incoming.conversationId)) return previous;
        const next = new Set(previous);
        next.add(incoming.conversationId);
        return next;
      });
      setConversations((previous) => {
        const index = previous.findIndex((item) => item.conversationId === incoming.conversationId);
        const existing = index >= 0 ? previous[index] : undefined;
        if (index < 0 && previous.length > 0) {
          setNewArrivalCount((count) => count + 1);
        }
        const merged: ZaloConversation = {
          ...incoming,
          viewedAsUserId: existing?.viewedAsUserId,
          messages: mergeMessages(existing?.messages ?? [], incoming.messages),
        };
        const next =
          index >= 0
            ? previous.map((item, itemIndex) => (itemIndex === index ? merged : item))
            : [...previous, merged];
        return sortConversations(next);
      });
      if (persistedAt) {
        const persistedTime = Date.parse(persistedAt);
        if (Number.isFinite(persistedTime)) {
          setLastRealtimeLatencyMs(Math.max(0, Date.now() - persistedTime));
        }
      }
    },
    [accountFilter],
  );

  const refreshConversation = useCallback(
    async (conversationId: string, persistedAt?: string, outsideAccountFilter = false) => {
      const raw = await apiFetch<ZaloConversation>(
        `inbox/zalo/conversations/${encodeURIComponent(conversationId)}`,
        { signal: AbortSignal.timeout(12_000) },
      );
      const incoming = normalizeConversationConnection(raw);
      upsertConversationIntoList(incoming, persistedAt, outsideAccountFilter);
      return incoming;
    },
    [upsertConversationIntoList],
  );

  const queueRealtimeRefresh = useCallback(
    (conversationId?: string, persistedAt?: string) => {
      if (conversationId) {
        pendingRealtimeRefreshesRef.current.set(conversationId, persistedAt);
      } else {
        needsFullRealtimeRefreshRef.current = true;
      }
      if (realtimeRefreshTimerRef.current !== null) return;

      realtimeRefreshTimerRef.current = window.setTimeout(() => {
        realtimeRefreshTimerRef.current = null;
        const pending = Array.from(pendingRealtimeRefreshesRef.current.entries());
        pendingRealtimeRefreshesRef.current.clear();
        const needsFullRefresh = needsFullRealtimeRefreshRef.current;
        needsFullRealtimeRefreshRef.current = false;

        void Promise.allSettled(
          pending.map(([id, eventPersistedAt]) => refreshConversation(id, eventPersistedAt)),
        ).then((results) => {
          if (needsFullRefresh || results.some((result) => result.status === "rejected")) {
            void loadConversations({ silent: true });
          }
        });
      }, REALTIME_REFRESH_DEBOUNCE_MS);
    },
    [loadConversations, refreshConversation],
  );

  const handleSync = useCallback(async () => {
    if (syncing || isViewingOthers) return;

    setSyncing(true);
    setInboxError(null);
    setSyncSummary(null);
    try {
      const response = await apiFetch<ZaloSyncResponse>("/api/zalo/inbox/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(accountFilter ? { accountId: accountFilter } : {}),
      });

      const results = response.results ?? [];
      const totals = results.reduce(
        (sum, result) => ({
          groups: sum.groups + result.groupsSynced,
          threads: sum.threads + result.threadsDiscovered,
          messages: sum.messages + result.messagesSynced,
          profiles: sum.profiles + result.profilesRefreshed,
          failures: sum.failures + result.failures.length,
        }),
        { groups: 0, threads: 0, messages: 0, profiles: 0, failures: 0 },
      );

      const parts = [
        tz("newMessages", { value1: totals.messages }),
        tz("conversations", { value1: totals.threads }),
        tz("groups", { value1: totals.groups }),
      ];
      if (totals.profiles > 0) parts.push(tz("conversationNames", { value1: totals.profiles }));
      if (totals.failures > 0) parts.push(tz("groupErrors", { value1: totals.failures }));
      if ((response.skipped ?? []).length > 0) {
        parts.push(tz("disconnectedAccountsSkipped", { value1: response.skipped!.length }));
      }
      const firstFailure = results
        .flatMap((result) => result.failures)
        .find((failure) => failure.message);
      setSyncSummary(
        firstFailure
          ? tz("syncedErrors", { value1: parts.join(", "), value2: firstFailure.message })
          : tz("synced", { value1: parts.join(", ") }),
      );

      await Promise.all([loadAccounts(), loadConversations({ silent: true })]);
    } catch (caughtError) {
      setInboxError(
        caughtError instanceof Error ? caughtError.message : tz("couldNotSyncZaloMessages"),
      );
    } finally {
      setSyncing(false);
    }
  }, [accountFilter, isViewingOthers, loadAccounts, loadConversations, syncing, tz]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    void loadAccounts(controller.signal);
    return () => controller.abort();
  }, [loadAccounts]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    void loadConversations({ signal: controller.signal });
    return () => controller.abort();
  }, [loadConversations]);

  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  useEffect(() => {
    if (isViewingOthers || inboxUnavailable) return;

    let stopped = false;
    let retryTimer: number | null = null;
    let retryDelay = 1_000;
    let controller: AbortController | null = null;

    const connect = async () => {
      controller = new AbortController();
      try {
        await consumeEventStream("inbox/zalo/stream", {
          signal: controller.signal,
          onOpen: () => {
            retryDelay = 1_000;
            setRealtimeConnected(true);
            queueRealtimeRefresh();
          },
          onEvent: (event) => {
            if (!REALTIME_EVENT_TYPES.has(event.type as ZaloRealtimeEventType)) {
              return;
            }
            const payload = realtimePayload(event);
            const conversationId =
              payload.conversationId ??
              conversationsRef.current.find((item) => item.threadId === payload.threadId)
                ?.conversationId;

            if (event.type === "undo" && payload.messageId) {
              setConversations((previous) =>
                sortConversations(
                  previous.map((conversation) =>
                    conversation.conversationId === conversationId ||
                    conversation.threadId === payload.threadId
                      ? {
                          ...conversation,
                          lastMessage: tz("messageRecalled"),
                          messages: conversation.messages.map((message) =>
                            message.id === payload.messageId
                              ? {
                                  ...message,
                                  undoneAt: payload.undoneAt ?? new Date().toISOString(),
                                }
                              : message,
                          ),
                        }
                      : conversation,
                  ),
                ),
              );
            }

            queueRealtimeRefresh(conversationId, payload.persistedAt);
          },
        });
        if (!stopped) throw new Error("SSE stream ended");
      } catch (error) {
        if (!stopped && !(error instanceof DOMException && error.name === "AbortError")) {
          // Wait for reconnect timer.
        }
      } finally {
        if (!stopped) {
          setRealtimeConnected(false);
          retryTimer = window.setTimeout(() => {
            retryDelay = Math.min(retryDelay * 2, 30_000);
            void connect();
          }, retryDelay);
        }
      }
    };

    void connect();
    return () => {
      stopped = true;
      controller?.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (realtimeRefreshTimerRef.current !== null) {
        window.clearTimeout(realtimeRefreshTimerRef.current);
        realtimeRefreshTimerRef.current = null;
      }
      setRealtimeConnected(false);
    };
  }, [inboxUnavailable, isViewingOthers, queueRealtimeRefresh, tz]);

  useEffect(() => {
    if (!syncSummary) return;
    const timeout = window.setTimeout(() => setSyncSummary(null), SYNC_SUMMARY_MS);
    return () => window.clearTimeout(timeout);
  }, [syncSummary]);

  const connectedAccounts = useMemo(
    () => accounts.filter((account) => account.connected),
    [accounts],
  );

  const activeFilterCount =
    (accountFilter ? 1 : 0) + tagFilters.length + (datePreset === "all" ? 0 : 1);

  const disconnectedAccounts = useMemo(
    () => accounts.filter((account) => !account.connected && !isDemoZaloAccount(account.displayName)),
    [accounts],
  );

  const lastSyncedAt = useMemo(() => {
    const times = accounts
      .filter((account) => !accountFilter || account.accountId === accountFilter)
      .map((account) => account.lastSyncedAt)
      .filter((value): value is string => Boolean(value))
      .map((value) => Date.parse(value))
      .filter((value) => Number.isFinite(value));
    return times.length > 0 ? new Date(Math.max(...times)) : null;
  }, [accountFilter, accounts]);

  const selectedConversation = useMemo(
    () => conversations.find((conversation) => conversation.conversationId === selectedId) ?? null,
    [conversations, selectedId],
  );

  const updateConversationInList = useCallback(
    (targetConversationId: string, updater: ConversationUpdater) => {
      setConversations((previous) =>
        previous.map((item) => (item.conversationId === targetConversationId ? updater(item) : item)),
      );
    },
    [],
  );

  const readStatePending = useRef(new Set<string>());
  const handleReadState = useCallback(
    async (conversation: ZaloConversation, unread: boolean) => {
      const id = conversation.conversationId;
      if (readStatePending.current.has(id)) return;
      readStatePending.current.add(id);
      setInboxError(null);
      try {
        const path =
          conversation.viewedAsUserId && org
            ? `organizations/${encodeURIComponent(org.organization.id)}/members/${encodeURIComponent(conversation.viewedAsUserId)}/zalo/conversations/${encodeURIComponent(id)}/unread`
            : `inbox/zalo/conversations/${encodeURIComponent(id)}/${unread ? "unread" : "read"}`;
        const result = await apiFetch<{ unreadCount: number; markedUnreadAt: string | null }>(path, {
          method: "PATCH",
          body: JSON.stringify({ unread }),
          signal: AbortSignal.timeout(8000),
        });
        const wasUnread = conversation.unreadCount > 0;
        const nowUnread = result.unreadCount > 0;
        if (wasUnread !== nowUnread) {
          setServerUnreadTotal((current) =>
            current === null ? null : Math.max(0, current + (nowUnread ? 1 : -1)),
          );
        }
        setConversations((previous) =>
          sortConversations(
            previous.map((item) =>
              item.conversationId === id
                ? { ...item, unreadCount: result.unreadCount, markedUnreadAt: result.markedUnreadAt }
                : item,
            ),
          ),
        );
        if (unread && selectedIdRef.current === id) {
          selectedIdRef.current = null;
          setSelectedId(null);
          setMobileView("list");
        }
      } catch (error) {
        setInboxError(
          error instanceof Error ? error.message : tz("couldNotUpdateConversationStatus"),
        );
      } finally {
        readStatePending.current.delete(id);
      }
    },
    [org, setSelectedId, tz],
  );

  const handleTogglePin = useCallback(
    async (conversation: ZaloConversation) => {
      const pinned = !conversation.pinnedAt;
      setInboxError(null);
      try {
        const viewedAsUserId = conversation.viewedAsUserId;
        const result =
          viewedAsUserId && org
            ? await setMemberConversationPinned(
                org.organization.id,
                viewedAsUserId,
                conversation.conversationId,
                pinned,
              )
            : await apiFetch<{ pinnedAt: string | null }>(
                `inbox/zalo/conversations/${conversation.conversationId}/pin`,
                { method: "PATCH", body: JSON.stringify({ pinned }) },
              );
        setConversations((previous) =>
          sortConversations(
            previous.map((item) =>
              item.conversationId === conversation.conversationId
                ? { ...item, pinnedAt: result.pinnedAt }
                : item,
            ),
          ),
        );
      } catch {
        setInboxError(tz("couldNotUpdateThePinnedConversation"));
      }
    },
    [org, tz],
  );

  const openDetailsPanel = useCallback(() => {
    setThreadSearchOpen(false);
    setToolsConversationId(null);
    setDetailsOpen(true);
  }, []);

  const selectConversationRef = useRef<(conversation: ZaloConversation) => Promise<void>>(
    async () => undefined,
  );
  const openSyncedConversationRef = useRef<
    (conversationId: string, notice?: string) => Promise<void>
  >(async () => undefined);

  const thread = useZaloThreadController({
    conversationId: selectedId,
    externalConversation: selectedConversation,
    orgId: org?.role === "ADMIN" ? org.organization.id : null,
    viewAsUserId: selectedConversation?.viewedAsUserId ?? null,
    accounts,
    conversationsForContactLookup: conversations,
    detailsOpen,
    threadSearchOpen,
    onUpdateConversation: updateConversationInList,
    onConversationFetched: (incoming) => upsertConversationIntoList(incoming, undefined, true),
    onDeleteTagFromFilter: (tagId) =>
      setTagFilters((previous) => previous.filter((id) => id !== tagId)),
    onSelectExistingConversation: (conversation) => selectConversationRef.current(conversation),
    onOpenSyncedConversation: (conversationId, notice) =>
      openSyncedConversationRef.current(conversationId, notice),
    onOpenContactSearch: ({ accountId, phone, error }) => {
      if (accountId !== undefined) setContactSearchAccountId(accountId);
      if (phone !== undefined) setContactSearchPhone(phone);
      setContactSearchResult(null);
      if (error !== undefined) setContactSearchError(error);
      setContactSearchOpen(true);
    },
    onReconnectCompleted: async () => {
      await Promise.all([loadAccounts(), loadConversations({ silent: true })]);
    },
    onError: setInboxError,
    onOpenDetailsPanel: openDetailsPanel,
  });

  // Load the full tag catalogue, independently of pagination and active filters.
  const tagCatalogueScope = isViewingOthers
    ? `${org?.organization.id ?? ""}:${viewAsUserIds.join(",")}`
    : `self:${user?.id ?? ""}`;
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start a catalogue request when the filter scope changes
    setFilterTagsLoading(true);
    setFilterTagsError(null);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
    const request = isViewingOthers
      ? org
        ? Promise.all(
            viewAsUserIds.map((id) => listMemberZaloTags(org.organization.id, id, undefined, signal)),
          ).then((rows) => rows.flat())
        : Promise.reject(new Error(tz("selectAnOrganizationToLoadTags")))
      : apiFetch<ZaloTag[]>("inbox/zalo/tags", { signal });
    request
      .then((result) => {
        if (!cancelled) setFilterTagCatalogue({ scope: tagCatalogueScope, tags: result });
      })
      .catch((error) => {
        if (!cancelled) {
          setFilterTagsError(error instanceof Error ? error.message : tz("couldNotLoadTags"));
        }
      })
      .finally(() => {
        if (!cancelled) setFilterTagsLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [filterMenuOpen, isViewingOthers, org, tagCatalogueScope, thread.tags, tz, viewAsUserIds]);

  const availableTags = useMemo(() => {
    const byId = new Map<string, ZaloTag>();
    if (filterTagCatalogue.scope === tagCatalogueScope) {
      for (const tag of filterTagCatalogue.tags) byId.set(tag.id, tag);
    }
    for (const conversation of conversations) {
      const inScope = isViewingOthers
        ? Boolean(conversation.viewedAsUserId && viewAsUserIds.includes(conversation.viewedAsUserId))
        : !conversation.viewedAsUserId;
      if (inScope) for (const tag of conversation.tags) byId.set(tag.id, tag);
    }
    return Array.from(byId.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [conversations, filterTagCatalogue, isViewingOthers, tagCatalogueScope, viewAsUserIds]);

  const dateFilterRange = useMemo(
    () => resolveDateFilterRange(datePreset, customDateFrom, customDateTo),
    [datePreset, customDateFrom, customDateTo],
  );

  const filteredConversations = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("vi");
    const { from: dateFrom, to: dateTo } = dateFilterRange;
    return conversations.filter((conversation) => {
      if (
        filter === "all" &&
        !isViewingOthers &&
        allTabIds.size > 0 &&
        !allTabIds.has(conversation.conversationId)
      ) {
        return false;
      }
      if (filter === "unread" && conversation.unreadCount === 0) return false;
      if (filter === "important" && !importantIds.has(conversation.conversationId)) return false;
      if (tagFilters.length > 0 && !conversation.tags.some((tag) => tagFilters.includes(tag.id))) {
        return false;
      }
      if (dateFrom || dateTo) {
        const lastAt = conversation.lastMessageAt ? new Date(conversation.lastMessageAt) : null;
        if (!lastAt) return false;
        if (dateFrom && lastAt < dateFrom) return false;
        if (dateTo && lastAt > dateTo) return false;
      }
      if (!needle || !isViewingOthers) return true;
      return (
        conversationDisplayName(conversation).toLocaleLowerCase("vi").includes(needle) ||
        (conversation.lastMessage ?? "").toLocaleLowerCase("vi").includes(needle) ||
        (conversation.account.name ?? "").toLocaleLowerCase("vi").includes(needle) ||
        conversation.tags.some((tag) => tag.name.toLocaleLowerCase("vi").includes(needle))
      );
    });
  }, [allTabIds, conversations, dateFilterRange, filter, importantIds, isViewingOthers, query, tagFilters]);

  useEffect(() => {
    if (filter !== "all" || conversationsLoading || isViewingOthers || !conversationsHasMore) return;
    const container = conversationListRef.current;
    if (!container || loadingMoreConversationsRef.current) return;
    if (container.scrollHeight <= container.clientHeight + 1) {
      void loadMoreConversations();
    }
  }, [
    filteredConversations,
    conversationsLoading,
    conversationsHasMore,
    filter,
    isViewingOthers,
    loadMoreConversations,
  ]);

  const importantCount = useMemo(
    () => conversations.filter((conversation) => importantIds.has(conversation.conversationId)).length,
    [conversations, importantIds],
  );

  useEffect(() => {
    const onNotification = (event: Event) => {
      const link = (event as CustomEvent<{ link?: string }>).detail?.link;
      if (!link) return;
      const target = new URL(link, window.location.origin);
      if (target.origin !== window.location.origin || target.pathname !== "/workspace/zalo") return;
      const values = readInboxUrlFilters(target.searchParams);
      setViewAsUserIds(values.members);
      setAccountFilter(values.account);
      setDatePreset(values.date);
      setCustomDateFrom(values.from);
      setCustomDateTo(values.to);
      setFilter(values.filter);
      setTagFilters(values.tags);
      setQuery(values.query);
      if (values.filter === "important" && values.important.length) {
        setImportantIds(new Set(values.important));
      }
      setMobileView("chat");
    };
    window.addEventListener(NOTIFICATION_NAVIGATION_EVENT, onNotification);
    return () => window.removeEventListener(NOTIFICATION_NAVIGATION_EVENT, onNotification);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize mobile pane and error banner on selection change
    setMobileView("chat");
    setInboxError(null);
  }, [selectedId]);

  // Load the selected member thread through the org endpoint, including
  // conversations whose list preview has no cached messages.
  const memberId = selectedConversation?.viewedAsUserId;
  const memberOrgId = org?.role === "ADMIN" ? org.organization.id : null;
  useEffect(() => {
    if (!selectedId || !memberId || !memberOrgId) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
    getMemberZaloConversation(memberOrgId, memberId, selectedId, signal)
      .then((raw) => {
        if (signal.aborted) return;
        const incoming = toZaloConversation(raw, memberId);
        updateConversationInList(selectedId, (existing) =>
          existing.viewedAsUserId !== memberId ? existing : {
            ...existing,
            messages: mergeMessages(existing.messages, incoming.messages),
            messageCount: Math.max(existing.messageCount, incoming.messageCount),
          },
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted) setInboxError(getZaloPersonalErrorMessage(error));
      });
    return () => controller.abort();
  }, [selectedId, memberId, memberOrgId, updateConversationInList]);

  useEffect(() => {
    if (!selectedId || conversationsLoading || isViewingOthers) return;
    const needsMessages =
      !selectedConversation ||
      (selectedConversation.messages.length === 0 && selectedConversation.messageCount > 0);
    if (!needsMessages) return;
    const controller = new AbortController();
    apiFetch<ZaloConversation>(`inbox/zalo/conversations/${encodeURIComponent(selectedId)}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
    })
      .then((raw) => {
        if (controller.signal.aborted) return;
        const incoming = normalizeConversationConnection(raw);
        setConversations((previous) => {
          const index = previous.findIndex((row) => row.conversationId === incoming.conversationId);
          if (index === -1) return sortConversations([...previous, incoming]);
          const next = [...previous];
          next[index] = {
            ...incoming,
            messages: mergeMessages(previous[index].messages, incoming.messages),
          };
          return next;
        });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setInboxError(
            error instanceof Error ? error.message : tz("couldNotOpenTheConversationFromTheNotification"),
          );
        }
      });
    return () => controller.abort();
  }, [conversationsLoading, isViewingOthers, selectedConversation, selectedId, tz]);

  const forwardDestinations = useMemo(
    () =>
      conversations
        .filter((item) => !item.viewedAsUserId)
        .map((item) => ({
          conversationId: item.conversationId,
          account: item.account,
          threadType: item.threadType,
          threadId: item.threadId,
          name: conversationDisplayName(item),
        })),
    [conversations],
  );

  const zaloToolConversations = useMemo(
    () =>
      conversations.map((conversation) => ({
        ...conversation,
        account: {
          ...conversation.account,
          connected: canAttemptSend(conversation.account.status),
        },
      })),
    [conversations],
  );

  const loadedUnreadTotal = useMemo(
    () => conversations.filter((conversation) => conversation.unreadCount > 0).length,
    [conversations],
  );
  const unreadTotal =
    !isViewingOthers &&
    !query.trim() &&
    tagFilters.length === 0 &&
    datePreset === "all" &&
    serverUnreadTotal !== null
      ? serverUnreadTotal
      : loadedUnreadTotal;

  const readSelectionRef = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId) {
      readSelectionRef.current = null;
      return;
    }
    if (!selectedConversation || readSelectionRef.current === selectedId) return;
    readSelectionRef.current = selectedId;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- mark URL-selected conversation as read
    if (selectedConversation.unreadCount > 0) void handleReadState(selectedConversation, false);
  }, [selectedId, selectedConversation, handleReadState]);

  const selectConversation = useCallback(
    async (conversation: ZaloConversation) => {
      selectedIdRef.current = conversation.conversationId;
      setSelectedId(conversation.conversationId);
      setMobileView("chat");

      if (
        !isDemoZaloAccount(conversation.account.name) &&
        needsManualReconnect(conversation.account.status) &&
        !isViewingOthers &&
        thread.reconnectingAccountId !== conversation.account.accountId
      ) {
        void thread.handleReconnectAccount(conversation.account.accountId);
      }
      thread.focusComposer();
      readSelectionRef.current = conversation.conversationId;
      if (conversation.unreadCount > 0) await handleReadState(conversation, false);
    },
    [handleReadState, isViewingOthers, setSelectedId, thread],
  );

  const openSyncedConversation = useCallback(
    async (conversationId: string, notice?: string) => {
      const conversation = notice
        ? await refreshConversation(conversationId)
        : conversationsRef.current.find((item) => item.conversationId === conversationId) ??
          (await refreshConversation(conversationId));
      setAllTabIds((previous) => {
        if (previous.has(conversationId)) return previous;
        const next = new Set(previous);
        next.add(conversationId);
        return next;
      });
      setConversations((previous) =>
        previous.some((item) => item.conversationId === conversationId)
          ? previous
          : sortConversations([...previous, conversation]),
      );
      if (notice) {
        setAccountFilter(conversation.account.accountId);
        setFilter("all");
        setQuery("");
      }
      await selectConversation(conversation);
      if (notice) thread.setPhaseANotice(notice);
    },
    [refreshConversation, selectConversation, thread],
  );

  useEffect(() => {
    selectConversationRef.current = selectConversation;
    openSyncedConversationRef.current = openSyncedConversation;
  }, [openSyncedConversation, selectConversation]);

  const closeContactSearch = useCallback(() => {
    setContactSearchOpen(false);
    setContactSearchPhone("");
    setContactSearchError(null);
    setContactSearchResult(null);
    setFriendRequestMessage("");
    setFriendRequestFeedback(null);
  }, []);

  const handleContactSearch = useCallback(async () => {
    const phoneNumber = contactSearchPhone.trim();
    if (!phoneNumber) {
      setContactSearchError(tz("enterAPhoneNumber"));
      return;
    }
    const accountId = contactSearchAccountId ?? accounts.find((item) => item.connected)?.accountId;
    if (!accountId) {
      setContactSearchError(tz("noZaloAccountIsConnected"));
      return;
    }
    setContactSearching(true);
    setContactSearchError(null);
    setContactSearchResult(null);
    setFriendRequestFeedback(null);
    try {
      const result = await apiFetch<ZaloContactSearchResult>(
        `inbox/zalo/contacts/search?accountId=${encodeURIComponent(accountId)}&phoneNumber=${encodeURIComponent(phoneNumber)}`,
      );
      setContactSearchResult(result);
    } catch (caughtError) {
      setContactSearchError(
        caughtError instanceof Error
          ? caughtError.message
          : tz("noZaloUserWasFoundWithThisPhone"),
      );
    } finally {
      setContactSearching(false);
    }
  }, [accounts, contactSearchAccountId, contactSearchPhone, tz]);

  const openDirectChat = useCallback(
    async (accountId: string, userId: string, displayName?: string | null) => {
      const conversation = await apiFetch<ZaloConversation>("inbox/zalo/conversations/direct", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accountId,
          userId,
          displayName: displayName ?? undefined,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      await openSyncedConversation(
        conversation.conversationId,
        tz("conversationOpenedYouCanSendAFirstMessage"),
      );
    },
    [openSyncedConversation, tz],
  );

  const handleMessageSearchResult = useCallback(async () => {
    if (!contactSearchResult) return;
    const accountId = contactSearchAccountId ?? accounts.find((item) => item.connected)?.accountId;
    if (!accountId) {
      setContactSearchError(tz("noZaloAccountIsConnected"));
      return;
    }
    setOpeningDirectChat(true);
    setContactSearchError(null);
    try {
      await openDirectChat(accountId, contactSearchResult.userId, contactSearchResult.displayName);
      closeContactSearch();
    } catch (caughtError) {
      setContactSearchError(
        caughtError instanceof Error
          ? caughtError.message
          : tz("couldNotOpenAConversationWithThisPerson"),
      );
    } finally {
      setOpeningDirectChat(false);
    }
  }, [accounts, closeContactSearch, contactSearchAccountId, contactSearchResult, openDirectChat, tz]);

  const handleSendFriendRequest = useCallback(async () => {
    if (!contactSearchResult) return;
    const accountId = contactSearchAccountId ?? accounts.find((item) => item.connected)?.accountId;
    if (!accountId) return;
    setSendingFriendRequest(true);
    setFriendRequestFeedback(null);
    try {
      const result = await apiFetch<{ outcome: ZaloFriendRequestOutcome }>(
        `inbox/zalo/contacts/${encodeURIComponent(contactSearchResult.userId)}/friend-requests`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            accountId,
            message: friendRequestMessage.trim() || undefined,
          }),
        },
      );
      setFriendRequestFeedback(tz(`friendRequest.${result.outcome}`));
      if (result.outcome !== "blocked") {
        setContactSearchResult((current) =>
          current
            ? {
                ...current,
                isFriend: result.outcome === "accepted_their_request" || current.isFriend,
                isRequested: result.outcome === "sent" || current.isRequested,
              }
            : current,
        );
      }
    } catch (caughtError) {
      setFriendRequestFeedback(
        caughtError instanceof Error ? caughtError.message : tz("couldNotSendTheFriendRequest"),
      );
    } finally {
      setSendingFriendRequest(false);
    }
  }, [accounts, contactSearchAccountId, contactSearchResult, friendRequestMessage, tz]);

  const hasNoAccount = shouldShowNoZaloAccount({
    isViewingOthers,
    inboxUnavailable,
    accountsLoading,
    accountsError,
    conversationsLoading,
    conversationsError,
    accountCount: accounts.length,
    conversationCount: conversations.length,
  });

  const otherMembers = useMemo(
    () => (org?.role === "ADMIN" ? org.members.filter((member) => member.userId !== user?.id) : []),
    [org, user?.id],
  );

  const viewingMembers = useMemo(
    () => otherMembers.filter((member) => viewAsUserIds.includes(member.userId)),
    [otherMembers, viewAsUserIds],
  );

  const viewingMemberLabel = selectedConversation?.viewedAsUserId
    ? otherMembers.find((member) => member.userId === selectedConversation.viewedAsUserId)
        ?.username ?? "thành viên"
    : null;

  const closePanel = () => {
    setDetailsOpen(false);
    setThreadSearchOpen(false);
    setToolsConversationId(null);
    thread.focusComposer();
  };
  const handleLeftGroup = useCallback(
    (leftConversationId: string, groupName: string) => {
      setConversations((previous) =>
        previous.filter((item) => item.conversationId !== leftConversationId),
      );
      if (selectedId === leftConversationId) {
        setSelectedId(null);
        setDetailsOpen(false);
        setThreadSearchOpen(false);
        setToolsConversationId(null);
        setMobileView("list");
      }
      setSyncSummary(tz("leftGroupNotice", { name: groupName }));
    },
    [selectedId, setSelectedId, tz],
  );
  const handleDeletedConversation = useCallback(
    (deletedConversationId: string, displayName: string) => {
      setConversations((previous) =>
        previous.filter((item) => item.conversationId !== deletedConversationId),
      );
      if (selectedId === deletedConversationId) {
        setSelectedId(null);
        setDetailsOpen(false);
        setThreadSearchOpen(false);
        setToolsConversationId(null);
        setMobileView("list");
      }
      setSyncSummary(`Đã xóa cuộc trò chuyện với ${displayName}.`);
    },
    [selectedId, setSelectedId],
  );
  const handleUnfriended = useCallback((_conversationId: string, displayName: string) => {
    setSyncSummary(`Đã hủy kết bạn với ${displayName}.`);
  }, []);
  const panelOpen = Boolean(selectedConversation && (detailsOpen || threadSearchOpen || toolsConversationId === selectedConversation.conversationId));
  const detailPane = !hasNoAccount && panelOpen && (
    <ZaloDetailPane
              conversation={selectedConversation}
              readOnly={isViewingOthers}
              detailsOpen={detailsOpen}
              threadSearchOpen={threadSearchOpen}
              toolsConversationId={toolsConversationId}
              toolsTab={thread.toolsTab}
              profile={
                !isViewingOthers &&
                thread.profileState?.conversationId === selectedConversation?.conversationId
                  ? (thread.profileState?.data ?? null)
                  : null
              }
              profileLoading={thread.profileLoading}
              profileError={thread.profileError}
              activeSender={thread.activeSender}
              senderResult={thread.senderResult}
              senderKey={thread.senderKey}
              groupMembers={thread.membersResult}
              membersLoading={thread.membersPendingId === selectedConversation?.conversationId}
              important={
                selectedConversation
                  ? importantIds.has(selectedConversation.conversationId)
                  : false
              }
              resolved={
                selectedConversation
                  ? resolvedIds.has(selectedConversation.conversationId)
                  : false
              }
              onCloseTools={() => setToolsConversationId(null)}
              onCloseSearch={() => {
                setThreadSearchOpen(false);
                thread.focusComposer();
              }}
              onCloseDetails={() => {
                setDetailsOpen(false);
                thread.focusComposer();
              }}
              onSwitchToSearch={() => {
                setToolsConversationId(null);
                setDetailsOpen(false);
                setThreadSearchOpen(true);
              }}
              onOpenTools={(tab) => {
                if (!selectedConversation) return;
                thread.setToolsTab(tab);
                setDetailsOpen(false);
                setThreadSearchOpen(false);
                setToolsConversationId(selectedConversation.conversationId);
              }}
              onOpenFromTools={(conversationId, messageId) => {
                setToolsConversationId(null);
                setAccountFilter(null);
                if (messageId) thread.queueSearchJump(conversationId, messageId);
                setSelectedId(conversationId);
                setMobileView("chat");
                void refreshConversation(conversationId, undefined, true).catch((error) =>
                  setInboxError(getZaloPersonalErrorMessage(error)),
                );
              }}
              onChangedFromTools={() => {
                if (!selectedConversation) return;
                void refreshConversation(selectedConversation.conversationId).catch((error) =>
                  setInboxError(getZaloPersonalErrorMessage(error)),
                );
              }}
              onJump={thread.jumpToMessage}
              onOpenMember={thread.openMemberProfile}
              onBackSender={() => thread.setSenderTarget(null)}
              onTogglePin={() => {
                if (selectedConversation) void handleTogglePin(selectedConversation);
              }}
              onToggleImportant={() => {
                if (selectedConversation) toggleImportant(selectedConversation.conversationId);
              }}
              onToggleResolved={() => {
                if (selectedConversation) toggleResolved(selectedConversation.conversationId);
              }}
              onLeftGroup={handleLeftGroup}
              onDeletedConversation={handleDeletedConversation}
              onUnfriended={handleUnfriended}
            />
  );

  return (
    <DashboardShell
      platform="zalo"
      activeItem="zalo-inbox"
      searchValue=""
      onSearchChange={() => undefined}
      showSearch={false}
      mobileTitle={tz("messages")}
      navBadges={{ "zalo-inbox": unreadTotal }}
    >
      <InboxShell
        mobileView={mobileView}
        banners={<>
        {viewingMembers.length > 0 && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-[12px] text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100"
          >
            <AlertIcon className="h-4 w-4 shrink-0" />
            {selectedConversation && viewingMemberLabel
              ? tz("sendAsMember", { account: selectedConversation.account.name ?? "Zalo", member: viewingMemberLabel })
              : `${tz("viewingTheZaloInboxOf")} ${viewingMembers.map((m) => m.username ?? m.userId).join(", ")}.`}
          </div>
        )}

        {(accountsError ||
          conversationsError ||
          inboxError ||
          syncSummary ||
          inboxUnavailable ||
          (!accountsLoading && !accountsError && disconnectedAccounts.length > 0 && !isViewingOthers)) && (
          <div className="shrink-0 space-y-2">
            {inboxUnavailable && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{tz("theZaloInboxApiIsUnavailableRebuildAnd")}</span>
              </div>
            )}
            {accountsError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                <span>{tz("couldNotLoadZaloAccounts")} {accountsError}</span>
              </div>
            )}
            {conversationsError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                <span>{tz("couldNotLoadZaloConversations")} {conversationsError}</span>
              </div>
            )}
            {inboxError && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                <AlertIcon className="h-4 w-4 shrink-0" />
                {inboxError}
              </div>
            )}
            {!accountsLoading &&
              !accountsError &&
              disconnectedAccounts.length > 0 &&
              !isViewingOthers && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] leading-5 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100"
                >
                  <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {disconnectedAccounts.length === accounts.length
                      ? tz("allZaloAccountsAreDisconnected")
                      : tz("zaloAccountsAreDisconnected", { value1: disconnectedAccounts.length })}{" "}{tz("yourSyncedDataIsStillAvailableOpenIntegrations")}</span>
                </div>
              )}
            {syncSummary && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[12px] leading-5 text-[#1D4ED8] dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-[#7CC0FF]"
              >
                <CheckIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{syncSummary}</span>
              </div>
            )}
          </div>
        )}

        </>}
        list={hasNoAccount ? (
          <div className="col-span-full flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-[#E3E9F3] bg-white p-8 text-center shadow-[0_8px_24px_rgba(15,35,70,0.05)] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628]/90">
            <InboxIcon className="h-10 w-10 text-[#B8C4D9] dark:text-[#B8C7DC]" />
            <h1 className="text-sm font-semibold text-[#17243D] dark:text-[#E6EDF7]">{tz("noZaloAccountConnected")}</h1>
            <p className="max-w-md text-[13px] leading-5 text-app-ink-muted">{tz("connectAPersonalZaloAccountToReceiveMessages")}</p>
            <Link
              href="/platforms/connections?platform=zalo&manage=zalo"
              className="mt-1 inline-flex h-11 items-center gap-2 rounded-xl bg-app-primary px-5 text-[13px] font-semibold text-white transition hover:bg-app-primary-hover"
            >
              <LinkIcon className="h-[17px] w-[17px]" />{tz("connectZalo")}</Link>
          </div>
        ) : (
          <ConversationListShell<FilterValue>
            className={mobileView === "chat" ? "hidden md:flex" : "flex"}
            query={query}
            searchRef={searchRef}
            scrollRef={conversationListRef}
            onScroll={handleConversationListScroll}
            onQueryChange={setQuery}
            searchLabel={contactLabels("searchConversationSr")}
            searchPlaceholder={contactLabels("searchConversationPlaceholder")}
            clearSearchLabel={contactLabels("clearSearchAria")}
            ariaLabel={t("conversationList.ariaLabel")}
            tabsAriaLabel={t("zalo.filters")}
            tabs={[
              { id: "all", label: t("omnichannel.tabs.all") },
              { id: "unread", label: t("omnichannel.tabs.unread"), count: unreadTotal },
              { id: "important", label: t("omnichannel.tabs.important"), count: importantCount },
            ]}
            activeTab={filter}
            onTabChange={(nextFilter) => {
              setFilter(nextFilter);
              if (conversationListRef.current) {
                conversationListRef.current.scrollTop = 0;
              }
            }}
            searchAction={
              <ZaloInboxContactTools
                searchRef={searchRef}
                accounts={accounts}
                conversations={zaloToolConversations}
                preferredAccountId={accountFilter}
                readOnly={isViewingOthers}
                onOpenConversation={openSyncedConversation}
                onStartConversation={(contact) =>
                  openDirectChat(contact.accountId, contact.userId, contact.displayName)
                }
              />

            }
            toolbar={<>
              <div className="relative z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-[#E8EDF5] px-3.5 py-2 dark:border-[rgba(120,160,220,0.12)]">
                {otherMembers.length > 0 && !channelContext().startsWith("zalo:") && (
                  <>
                    <label className="text-[11.5px] font-semibold text-[#52627A] dark:text-[#A3B1C6]">{tz("viewInbox")}</label>
                    <MemberFilterDropdown
                      members={otherMembers}
                      selectedUserIds={viewAsUserIds}
                      onChange={(ids) => {
                        setTagFilters([]);
                        setAccountFilter(null);
                        setQuery("");
                        setViewAsUserIds(ids);
                      }}
                    />
                  </>
                )}

                <div ref={filterMenuRef} className="relative shrink-0">
                  <button
                    ref={filterMenuButtonRef}
                    type="button"
                    aria-haspopup="true"
                    aria-expanded={filterMenuOpen}
                    onClick={() => setFilterMenuOpen((value) => !value)}
                    className={`flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold transition ${
                      activeFilterCount > 0
                        ? "border-[#0068FF]/40 bg-[#E8F2FF] text-[#0068FF] dark:border-[#0068FF]/40 dark:bg-[#0068FF]/15 dark:text-[#7CC0FF]"
                        : "border-[#E3E9F3] bg-white text-[#52627A] hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:text-white"
                    }`}
                  >
                    <FilterIcon className="h-3.5 w-3.5" />{tz("filters")} {activeFilterCount > 0 && (
                      <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0068FF] px-1 text-[10px] font-bold text-white">
                        {activeFilterCount}
                      </span>
                    )}
                    <ChevronDownIcon className={`h-3.5 w-3.5 transition-transform duration-200 ${filterMenuOpen ? "rotate-180" : ""}`} />
                  </button>

                  {filterMenuOpen && (
                    <AnchoredPopover
                      anchorRef={filterMenuButtonRef}
                      width={312}
                      placement="bottom"
                      align="start"
                      className={`${inboxStyles.popover} overflow-y-auto rounded-2xl border border-[#DCE5F2] bg-white p-3.5 shadow-[0_16px_38px_rgba(15,35,70,0.14)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33] dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]`}
                    >
                      <div className="mb-3 flex items-center justify-between border-b border-[#EDF1F7] pb-2.5 dark:border-white/10">
                        <p className="text-[12.5px] font-bold text-[#17243D] dark:text-white">
                          Bộ lọc hội thoại
                        </p>
                        {activeFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setAccountFilter(null);
                              setDatePreset("all");
                              setCustomDateFrom("");
                              setCustomDateTo("");
                              setTagFilters([]);
                            }}
                            className="text-[11.5px] font-semibold text-[#1D4ED8] transition hover:underline dark:text-[#7CC0FF]"
                          >
                            Đặt lại
                          </button>
                        )}
                      </div>

                      {accounts.length > 1 && (
                        <div className="mb-3">
                          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#52627A] dark:text-[#9CB0CC]">{tz("inbox")}</p>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setAccountFilter(null)}
                              className={`flex h-9 w-full items-center justify-center truncate rounded-xl border px-2.5 text-[12px] font-semibold transition-all duration-150 ${
                                accountFilter === null
                                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_12px_rgba(29,78,216,0.22)] dark:border-[#2563EB] dark:bg-[#2563EB]"
                                  : "border-[#E3E9F3] bg-[#F8FAFD] text-[#334155] hover:border-[#BFD5F8] hover:bg-[#EFF5FF] hover:text-[#1D4ED8] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#13233C] dark:text-[#CBD5E1] dark:hover:border-[#3B82F6]/40 dark:hover:bg-[#192D4D] dark:hover:text-white"
                              }`}
                            >{tz("allNicks")}</button>
                            {accounts.map((account) => (
                              <button
                                key={account.accountId}
                                type="button"
                                onClick={() => setAccountFilter(account.accountId)}
                                className={`flex h-9 w-full items-center justify-center truncate rounded-xl border px-2.5 text-[12px] font-semibold transition-all duration-150 ${
                                  accountFilter === account.accountId
                                    ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_12px_rgba(29,78,216,0.22)] dark:border-[#2563EB] dark:bg-[#2563EB]"
                                    : "border-[#E3E9F3] bg-[#F8FAFD] text-[#334155] hover:border-[#BFD5F8] hover:bg-[#EFF5FF] hover:text-[#1D4ED8] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#13233C] dark:text-[#CBD5E1] dark:hover:border-[#3B82F6]/40 dark:hover:bg-[#192D4D] dark:hover:text-white"
                                }`}
                              >
                                <span className="truncate">{account.displayName ?? tz("zaloAccount")}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className={availableTags.length > 0 || filterTagsLoading || filterTagsError ? "mb-3" : ""}>
                        <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#52627A] dark:text-[#9CB0CC]">{tz("period")}</p>
                        <div className="grid grid-cols-2 gap-2">
                          {DATE_FILTER_PRESETS.map((preset) => (
                            <button
                              key={preset.value}
                              type="button"
                              onClick={() => setDatePreset(preset.value)}
                              className={`flex h-9 w-full items-center justify-center whitespace-nowrap rounded-xl border px-2.5 text-[12px] font-semibold transition-all duration-150 ${
                                datePreset === preset.value
                                  ? "border-[#1D4ED8] bg-[#1D4ED8] text-white shadow-[0_4px_12px_rgba(29,78,216,0.22)] dark:border-[#2563EB] dark:bg-[#2563EB]"
                                  : "border-[#E3E9F3] bg-[#F8FAFD] text-[#334155] hover:border-[#BFD5F8] hover:bg-[#EFF5FF] hover:text-[#1D4ED8] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#13233C] dark:text-[#CBD5E1] dark:hover:border-[#3B82F6]/40 dark:hover:bg-[#192D4D] dark:hover:text-white"
                              }`}
                            >
                              {tz(`periods.${preset.value}`)}
                            </button>
                          ))}
                        </div>
                        {datePreset === "custom" && (
                          <div className="mt-2.5 grid grid-cols-2 gap-2 rounded-xl border border-[#E3E9F3] bg-[#F8FAFD] p-2.5 dark:border-white/10 dark:bg-white/[0.03]">
                            <label className="flex flex-col gap-1 text-[10.5px] font-semibold text-[#52627A] dark:text-[#A3B1C6]">
                              <span>Từ ngày</span>
                              <input
                                type="date"
                                value={customDateFrom}
                                onChange={(event) => setCustomDateFrom(event.target.value)}
                                max={customDateTo || undefined}
                                className="h-8 w-full min-w-0 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11.5px] font-medium text-[#17243D] outline-none transition focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
                              />
                            </label>
                            <label className="flex flex-col gap-1 text-[10.5px] font-semibold text-[#52627A] dark:text-[#A3B1C6]">
                              <span>Đến ngày</span>
                              <input
                                type="date"
                                value={customDateTo}
                                onChange={(event) => setCustomDateTo(event.target.value)}
                                min={customDateFrom || undefined}
                                className="h-8 w-full min-w-0 rounded-lg border border-[#DCE4F0] bg-white px-2 text-[11.5px] font-medium text-[#17243D] outline-none transition focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
                              />
                            </label>
                          </div>
                        )}
                      </div>

                      {filterTagsLoading && (
                        <p role="status" className="text-xs text-[#71819A] dark:text-[#A3B1C6]">{tz("loadingTags")}</p>
                      )}
                      {filterTagsError && (
                        <p role="alert" className="text-xs text-rose-500">
                          {filterTagsError}
                        </p>
                      )}
                      {availableTags.length > 0 && (
                        <div className="border-t border-[#EDF1F7] pt-2.5 dark:border-white/10">
                          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#52627A] dark:text-[#9CB0CC]">
                            Nhãn hội thoại
                          </p>
                          <div className="flex flex-col gap-0.5">
                            {availableTags.map((tag) => {
                              const checked = tagFilters.includes(tag.id);
                              return (
                                <label
                                  key={tag.id}
                                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 text-[12px] text-[#17243D] transition hover:bg-[#F4F7FC] dark:text-[#E6EDF7] dark:hover:bg-[#111F35]"
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setTagFilters((current) =>
                                        checked
                                          ? current.filter((id) => id !== tag.id)
                                          : [...current, tag.id],
                                      )
                                    }
                                    className="h-4 w-4 shrink-0 rounded border-[#DCE4F0] text-[#0068FF] focus:ring-[#0068FF]/30 dark:border-[rgba(120,160,220,0.25)]"
                                  />
                                  <span
                                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: tag.color }}
                                  />
                                  <span className="truncate">{tag.name}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAccountFilter(null);
                            setTagFilters([]);
                            setDatePreset("all");
                            setCustomDateFrom("");
                            setCustomDateTo("");
                          }}
                          className="mt-3 flex h-8 w-full items-center justify-center rounded-lg border border-[#E3E9F3] text-[11.5px] font-semibold text-[#52627A] transition hover:bg-[#F4F7FC] dark:border-[rgba(120,160,220,0.16)] dark:text-[#A3B1C6] dark:hover:bg-[#111F35]"
                        >{tz("clearFilters")}</button>
                      )}
                    </AnchoredPopover>
                  )}
                </div>
              </div>

                <div ref={moreMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((value) => !value)}
                    title={tz("moreActions")}
                    aria-haspopup="menu"
                    aria-expanded={moreMenuOpen}
                    aria-label={tz("moreActions")}
                    className={`flex h-8 w-8 items-center justify-center rounded-xl transition hover:bg-[#F4F7FC] dark:hover:bg-[#111F35] ${
                      moreMenuOpen
                        ? "bg-[#F4F7FC] text-[#17243D] dark:bg-[#111F35] dark:text-[#E6EDF7]"
                        : "text-[#52627A] dark:text-[#A3B1C6]"
                    }`}
                  >
                    <MoreIcon className="h-4 w-4" />
                  </button>

                  {moreMenuOpen && (
                    <AnchoredPopover
                      anchorRef={moreMenuRef}
                      width={240}
                      placement="bottom"
                      align="end"
                      role="menu"
                      className={`${inboxStyles.popover} overflow-hidden rounded-xl border border-[#E3E9F3] bg-white p-1.5 shadow-[0_12px_32px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33]`}
                    >
                      {!isViewingOthers && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            void handleSync();
                          }}
                          disabled={syncing || inboxUnavailable}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F4F7FC] disabled:cursor-wait disabled:opacity-60 dark:text-[#E6EDF7] dark:hover:bg-[#111F35]"
                        >
                          <DownloadIcon
                            className={`h-3.5 w-3.5 ${syncing ? "animate-pulse" : ""}`}
                          />
                          {syncing ? tz("syncing") : tz("sync")}
                        </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          void loadAccounts();
                          void loadConversations({ silent: true });
                        }}
                        disabled={refreshing || accountsLoading}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F4F7FC] disabled:opacity-60 dark:text-[#E6EDF7] dark:hover:bg-[#111F35]"
                      >
                        <RefreshIcon
                          className={`h-3.5 w-3.5 ${refreshing || accountsLoading ? "animate-spin" : ""}`}
                        />{tz("reloadConversations")}</button>
                      {!isViewingOthers && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMoreMenuOpen(false);
                            setContactSearchAccountId(accountFilter);
                            setContactSearchOpen(true);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-semibold text-[#17243D] transition hover:bg-[#F4F7FC] dark:text-[#E6EDF7] dark:hover:bg-[#111F35]"
                        >
                          <Search className="h-3.5 w-3.5" />{tz("findByPhoneAndSendAMessage")}</button>
                      )}
                      <div className="my-1 h-px bg-[#E8EDF5] dark:bg-[rgba(120,160,220,0.12)]" />
                      <p className="px-2.5 py-1.5 text-[11px] text-[#8290A8] dark:text-[#B8C7DC]">
                        {lastSyncedAt
                          ? tz("lastSynced", { value1: formatDate(lastSyncedAt.toISOString()) })
                          : tz("neverSynced")}
                      </p>
                    </AnchoredPopover>
                  )}
                </div>
            </>}
            banner={<>
              {newArrivalCount > 0 && (
                <button
                  type="button"
                  onClick={() => setNewArrivalCount(0)}
                  className="flex shrink-0 items-center justify-center gap-2 border-b border-[#0068FF]/15 bg-[#0068FF]/[0.07] px-4 py-2 text-[12.5px] font-semibold text-[#0054D1] transition hover:bg-[#0068FF]/[0.12] dark:border-[#0068FF]/25 dark:bg-[#0068FF]/15 dark:text-[#7CC0FF] dark:hover:bg-[#0068FF]/20"
                >
                  <span
                    className="h-2 w-2 animate-pulse rounded-full bg-[#0068FF]"
                    aria-hidden="true"
                  />
                  {newArrivalCount} {tz("newSendersClickToMarkAsSeen")}</button>
              )}

            </>}
          >
                {initialInboxLoading && conversations.length === 0 && (
                  <div className="space-y-1 p-3">
                    {[1, 2, 3, 4, 5].map((key) => (
                      <div key={key} className="flex gap-3 rounded-xl p-3">
                        <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-[#E8EDF5] dark:bg-[#111F35]" />
                        <div className="min-w-0 flex-1 space-y-2 py-0.5">
                          <div className="h-3 w-2/3 animate-pulse rounded bg-[#E8EDF5] dark:bg-[#111F35]" />
                          <div className="h-3 w-full animate-pulse rounded bg-[#E8EDF5] dark:bg-[#111F35]" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!initialInboxLoading &&
                  conversations.length === 0 &&
                  (accountsError || conversationsError) && (
                    <div className="flex flex-col items-center gap-2 p-8 text-center">
                      <AlertIcon className="h-8 w-8 text-red-400 dark:text-red-500" />
                      <p className="text-sm text-[#71819A] dark:text-[#A3B1C6]">{tz("couldNotLoadTheFullZaloInboxReload")}</p>
                    </div>
                  )}

                {!initialInboxLoading &&
                  !filterFetchLoading &&
                  !accountsError &&
                  !conversationsError &&
                  filteredConversations.length === 0 && (
                    <div className="flex flex-col items-center gap-2 p-8 text-center">
                      <InboxIcon className="h-8 w-8 text-[#B8C4D9] dark:text-[#B8C7DC]" />
                      <p className="text-sm text-[#71819A] dark:text-[#A3B1C6]">
                        {conversations.length === 0
                          ? tz("noConversationsYet")
                          : tz("noMatchingConversations")}
                      </p>
                      {conversations.length === 0 &&
                        !inboxUnavailable &&
                        !isViewingOthers &&
                        connectedAccounts.length > 0 && (
                          <>
                            <p className="max-w-[260px] text-[12px] leading-5 text-[#8290A8] dark:text-[#B8C7DC]">{tz("selectSyncToLoadZaloConversationsAndMessage")}</p>
                            <button
                              type="button"
                              onClick={() => void handleSync()}
                              disabled={syncing || connectedAccounts.length === 0}
                              className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0068FF] px-4 text-[12px] font-semibold text-white transition hover:bg-[#0059DB] disabled:cursor-wait disabled:opacity-65"
                            >
                              <DownloadIcon className="h-3.5 w-3.5" />
                              {syncing ? tz("syncing") : tz("syncNow")}
                            </button>
                          </>
                        )}
                    </div>
                  )}

              <ul>
                {filteredConversations.map((conversation) => {
                  const id = conversation.conversationId;
                  const name = conversationDisplayName(conversation);
                  const member = conversation.viewedAsUserId
                    ? otherMembers.find((item) => item.userId === conversation.viewedAsUserId)?.username ?? tz("member")
                    : null;
                  const account = conversation.account.name ?? "Zalo";
                  return (
                    <ConversationRow
                      key={id}
                      id={id}
                      source="ZALO"
                      avatar={<ZaloAvatar name={name} url={conversationAvatarUrl(conversation)} fallbackUrl={conversationAvatarFallbackUrl(conversation)} />}
                      contactName={name}
                      accountLabel={member ? `${member} · ${account}` : account}
                      accountStatus={conversation.account.status}
                      isGroup={conversation.threadType === "GROUP"}
                      previewText={conversationPreview(conversation)}
                      timestamp={conversation.lastMessageAt}
                      unreadCount={conversation.unreadCount}
                      pinned={Boolean(conversation.pinnedAt)}
                      important={importantIds.has(id)}
                      selected={selectedId === id}
                      tags={conversation.tags}
                      timeLabelFn={(key, values) => t(`time.${key}`, values)}
                      labels={{
                        groupBadge: tz("group"), pinned: t("conversationList.pinned"),
                        pinToTop: tz("pinConversationToTop"), unpin: tz("unpinConversation"),
                        markRead: tz("markAsRead"), markUnread: tz("markAsUnread"),
                        important: tz("important"), offlineBadge: tz("offline"),
                      }}
                      onSelect={() => void selectConversation(conversation)}
                      onTogglePin={() => void handleTogglePin(conversation)}
                      onToggleRead={(unread) => void handleReadState(conversation, unread)}
                    />
                  );
                })}
              </ul>

                {(loadingMoreConversations || filterFetchLoading) && (
                  <div className="flex items-center justify-center gap-2 p-3 text-[12px] text-[#8290A8] dark:text-[#B8C7DC]">
                    <RefreshIcon className="h-3.5 w-3.5 animate-spin" />{tz("loadingMoreConversations")}</div>
                )}
          </ConversationListShell>
        )}
        chat={!hasNoAccount && (
            <ZaloThreadPane
              controller={thread}
              mode="standalone"
              mobileVisible={mobileView === "chat" && Boolean(selectedConversation)}
              detailOpen={detailsOpen}
              threadSearchOpen={threadSearchOpen}
              toolsOpen={toolsConversationId === selectedConversation?.conversationId}
              important={
                selectedConversation
                  ? importantIds.has(selectedConversation.conversationId)
                  : false
              }
              resolved={
                selectedConversation
                  ? resolvedIds.has(selectedConversation.conversationId)
                  : false
              }
              forwardDestinations={forwardDestinations}
              viewingMemberLabel={viewingMemberLabel}
              onBackMobile={() => {
                setSelectedId(null);
                setDetailsOpen(false);
                setMobileView("list");
              }}
              onOpenDetails={() => {
                thread.setSenderTarget(null);
                openDetailsPanel();
              }}
              onToggleDetails={() => {
                thread.setSenderTarget(null);
                setThreadSearchOpen(false);
                setToolsConversationId(null);
                setDetailsOpen(!detailsOpen);
              }}
              onToggleSearch={() => {
                setToolsConversationId(null);
                setDetailsOpen(false);
                setThreadSearchOpen((value) => !value);
              }}
              onToggleTools={() => {
                if (!selectedConversation) return;
                thread.setToolsTab("home");
                setThreadSearchOpen(false);
                setDetailsOpen(false);
                setToolsConversationId((previous) =>
                  previous === selectedConversation.conversationId
                    ? null
                    : selectedConversation.conversationId,
                );
              }}
              onOpenVoiceTool={() => {
                if (!selectedConversation) return;
                thread.setToolsTab("voice");
                setDetailsOpen(false);
                setThreadSearchOpen(false);
                setToolsConversationId(selectedConversation.conversationId);
              }}
              onToggleImportant={() => {
                if (selectedConversation) toggleImportant(selectedConversation.conversationId);
              }}
              onToggleResolved={() => {
                if (selectedConversation) toggleResolved(selectedConversation.conversationId);
              }}
            />

        )}
        detail={wide && detailPane}
        detailOpen={Boolean(wide && detailPane)}
        detailDrawerOpen={!wide && panelOpen}
        detailDrawerAriaLabel={t("omnichannel.channelDetailsTitle")}
        detailDrawerCloseLabel={t("omnichannel.closeDetails")}
        onCloseDetailDrawer={closePanel}
        detailDrawer={detailPane}
      />

      {contactSearchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tz("findByPhoneAndSendAMessage2")}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeContactSearch();
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E3E9F3] bg-white p-4 shadow-[0_24px_60px_rgba(15,35,70,0.22)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0B1628]">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[14px] font-bold text-[#17243D] dark:text-[#E6EDF7]">{tz("findByPhoneAndSendAMessage2")}</h2>
              <button
                type="button"
                onClick={closeContactSearch}
                aria-label={tz("close")}
                className="flex h-7 w-7 items-center justify-center rounded-lg text-[#B8C4D9] transition hover:bg-[#F4F7FC] hover:text-[#52627A] dark:text-[#B8C7DC] dark:hover:bg-[#111F35] dark:hover:text-[#E6EDF7]"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            {accounts.length > 1 && (
              <select
                value={contactSearchAccountId ?? ""}
                onChange={(event) => setContactSearchAccountId(event.target.value || null)}
                className="mb-2 h-9 w-full rounded-xl border border-[#DCE4F0] bg-white px-2.5 text-[12px] text-[#17243D] outline-none transition focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
              >
                <option value="">{tz("defaultAccountFirstConnectedAccount")}</option>
                {accounts.map((account) => (
                  <option
                    key={account.accountId}
                    value={account.accountId}
                    disabled={!account.connected}
                  >
                    {account.displayName ?? "Zalo"}
                    {!account.connected ? tz("disconnected") : ""}
                  </option>
                ))}
              </select>
            )}

            <div className="flex items-center gap-2">
              <input
                type="tel"
                value={contactSearchPhone}
                onChange={(event) => setContactSearchPhone(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleContactSearch();
                }}
                placeholder={tz("zaloPhoneNumber")}
                disabled={contactSearching}
                autoFocus
                className="h-9 flex-1 rounded-xl border border-[#DCE4F0] bg-white px-3 text-[12px] text-[#17243D] outline-none transition focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
              />
              <button
                type="button"
                onClick={() => void handleContactSearch()}
                disabled={contactSearching}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-[#0068FF] px-3 text-[12px] font-semibold text-white transition hover:bg-[#0054D1] disabled:cursor-wait disabled:opacity-70"
              >
                <Search className="h-3.5 w-3.5" />
                {contactSearching ? tz("searching") : tz("find")}
              </button>
            </div>

            {contactSearchError && (
              <p className="mt-2 text-[11.5px] text-red-600 dark:text-red-300">
                {contactSearchError}
              </p>
            )}

            {contactSearchResult && (
              <div className="mt-3 rounded-xl border border-[#E3E9F3] p-3 dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35]/60">
                <div className="flex items-center gap-2.5">
                  <ZaloAvatar
                    name={contactSearchResult.displayName ?? "?"}
                    url={contactSearchResult.avatarUrl}
                    size={9}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-[#17243D] dark:text-[#E6EDF7]">
                      {contactSearchResult.displayName ?? tz("zaloUser")}
                    </p>
                    <p className="text-[11px] text-[#8290A8] dark:text-[#A3B1C6]">
                      {contactSearchResult.isFriend
                        ? tz("alreadyFriends")
                        : contactSearchResult.isRequested
                          ? tz("friendRequestSent")
                          : contactSearchResult.isRequesting
                            ? tz("thisPersonSentYouAFriendRequest")
                            : tz("youCanMessageBeforeBecomingFriends")}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleMessageSearchResult()}
                  disabled={openingDirectChat}
                  className="mt-2.5 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-[#0068FF] text-[12px] font-semibold text-white transition hover:bg-[#0054D1] disabled:cursor-wait disabled:opacity-70"
                >
                  <MessageIcon className="h-3.5 w-3.5" />
                  {openingDirectChat ? tz("openingConversation") : tz("message")}
                </button>

                {!contactSearchResult.isFriend && !contactSearchResult.isRequested && (
                  <>
                    <textarea
                      value={friendRequestMessage}
                      onChange={(event) => setFriendRequestMessage(event.target.value)}
                      placeholder={tz("messageToIncludeWithTheFriendRequestOptional")}
                      rows={2}
                      disabled={sendingFriendRequest}
                      className="mt-2.5 w-full resize-none rounded-xl border border-[#DCE4F0] bg-white px-2.5 py-2 text-[12px] text-[#17243D] outline-none transition focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendFriendRequest()}
                      disabled={sendingFriendRequest}
                      className="mt-2 flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#0068FF] text-[12px] font-semibold text-[#0068FF] transition hover:bg-[#EAF2FF] disabled:cursor-wait disabled:opacity-70 dark:text-[#7CC0FF] dark:hover:bg-[#0068FF]/15"
                    >
                      <UserPlusIcon className="h-3.5 w-3.5" />
                      {sendingFriendRequest ? tz("sending") : tz("addFriend")}
                    </button>
                  </>
                )}

                {friendRequestFeedback && (
                  <p className="mt-2 text-[11.5px] text-[#354B6B] dark:text-[#A3B1C6]">
                    {friendRequestFeedback}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
