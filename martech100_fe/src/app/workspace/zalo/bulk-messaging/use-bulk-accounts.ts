"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getZaloPersonalErrorMessage,
  listZaloPersonalAccounts,
  type ZaloPersonalAccount,
} from "@/services/integrations";
import { listBulkCampaigns } from "@/services/zaloBulkMessaging";

const REFRESH_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * A campaign in one of these states keeps its nicks claimed — the backend
 * allows a nick only one live lane at a time (a paused campaign still holds
 * it, since resuming must find its nick free). A nick claimed elsewhere
 * cannot join a new campaign, so it is offered as unavailable rather than
 * letting the user pick it and hit the conflict on start.
 */
const CLAIMING_STATUSES: readonly string[] = ["RUNNING", "PAUSED", "CANCELLING"];

export function useBulkAccounts() {
  const [accounts, setAccounts] = useState<ZaloPersonalAccount[]>([]);
  /** accountId -> name of the campaign currently holding that nick. */
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const touched = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;

    async function load() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ]);
        const [result, campaigns] = await Promise.all([
          listZaloPersonalAccounts(signal),
          // Advisory only: the backend is what actually refuses a nick that
          // is already claimed. Losing this list must not break the picker.
          listBulkCampaigns(1, signal).catch(() => null),
        ]);
        if (controller.signal.aborted) return;
        const claimed: Record<string, string> = {};
        for (const campaign of campaigns?.items ?? [])
          if (CLAIMING_STATUSES.includes(campaign.status))
            for (const id of campaign.accountIds ?? [campaign.accountId])
              claimed[id] ??= campaign.name;
        setBusy((current) =>
          JSON.stringify(current) === JSON.stringify(claimed) ? current : claimed,
        );
        setAccounts((current) =>
          JSON.stringify(current) === JSON.stringify(result.accounts)
            ? current
            : result.accounts,
        );
        setError(null);
        setSelected((current) => {
          const usable = new Set(
            result.accounts
              .filter((account) => account.connected && !claimed[account.accountId])
              .map((account) => account.accountId),
          );
          const kept = current.filter((id) => usable.has(id));
          if (kept.length || touched.current || !usable.size)
            return kept.length === current.length ? current : kept;
          return [[...usable][0]];
        });
      } catch (caught) {
        if (!controller.signal.aborted)
          setError(getZaloPersonalErrorMessage(caught));
      } finally {
        pending = false;
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void load();
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    const timer = setInterval(() => void load(), REFRESH_INTERVAL_MS);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [version]);

  const reload = useCallback(() => {
    setLoading(true);
    setVersion((value) => value + 1);
  }, []);

  const toggle = useCallback((id: string) => {
    touched.current = true;
    setSelected((current) =>
      current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id],
    );
  }, []);

  const selectAll = useCallback(() => {
    touched.current = true;
    setSelected(
      accounts
        .filter((account) => account.connected && !busy[account.accountId])
        .map((account) => account.accountId),
    );
  }, [accounts, busy]);

  const clearSelection = useCallback(() => {
    touched.current = true;
    setSelected([]);
  }, []);

  return {
    accounts,
    busy,
    selected,
    toggle,
    selectAll,
    clearSelection,
    loading,
    error,
    reload,
  };
}

export type BulkAccountsState = ReturnType<typeof useBulkAccounts>;
