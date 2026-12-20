"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUrlFilterState, choiceFilterCodec, textFilterCodec } from "@/lib/use-url-filter-state";
import {
  listBulkCampaigns,
  type BulkCampaign,
  type BulkCampaignItem,
} from "@/services/zaloBulkMessaging";
import { errorMessage } from "./bulk-utils";
import {
  ACTIVE_STATUSES,
  historyFilters,
  matchesFilter,
  mergeItems,
  type HistoryFilter,
} from "./bulk-history-model";

const REFRESH_INTERVAL_MS = 20_000;
const HISTORY_FILTER_CODEC = choiceFilterCodec<HistoryFilter>(["all", "CANCELLED", "COMPLETED", "active"]);

export function useBulkHistory() {
  const [items, setItems] = useState<BulkCampaignItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useUrlFilterState("historyStatus", "all", HISTORY_FILTER_CODEC);
  const [query, setQuery] = useUrlFilterState("historyQ", "", textFilterCodec);
  const request = useRef<AbortController | null>(null);

  const start = useCallback((nextPage: number, silent = false) => {
    if (silent && request.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    listBulkCampaigns(nextPage, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setItems((current) => mergeItems(current, result.items, nextPage));
        setTotal(result.total);
        setPage((current) => Math.max(current, nextPage));
        setError(null);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(errorMessage(caught));
      })
      .finally(() => {
        if (request.current !== controller) return;
        request.current = null;
        setLoading(false);
        setLoadingMore(false);
      });
  }, []);

  useEffect(() => {
    start(1);
    return () => request.current?.abort();
  }, [start]);

  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    start(1);
  }, [start]);

  const loadMore = useCallback(() => {
    setLoadingMore(true);
    start(page + 1);
  }, [start, page]);

  const hasActive = items.some((item) => ACTIVE_STATUSES.includes(item.status));

  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => {
      if (!document.hidden) start(1, true);
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hasActive, start]);

  const patch = useCallback((campaign: BulkCampaign) => {
    setItems((current) =>
      current.map((item) =>
        item.id === campaign.id && item.status !== campaign.status
          ? {
              ...item,
              status: campaign.status,
              total: campaign.total,
              pauseReason: campaign.pauseReason,
              completedAt: campaign.completedAt,
            }
          : item,
      ),
    );
  }, []);

  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("vi");
    return items.filter(
      (item) =>
        matchesFilter(item, filter) &&
        (!needle || item.name.toLocaleLowerCase("vi").includes(needle)),
    );
  }, [items, filter, query]);

  const counts = useMemo(
    () =>
      Object.fromEntries(
        historyFilters.map(({ id }) => [
          id,
          items.filter((item) => matchesFilter(item, id)).length,
        ]),
      ) as Record<HistoryFilter, number>,
    [items],
  );

  return {
    items,
    visible,
    counts,
    loading,
    loadingMore,
    hasMore: items.length < total,
    error,
    filter,
    setFilter,
    query,
    setQuery,
    reload,
    loadMore,
    patch,
  };
}
