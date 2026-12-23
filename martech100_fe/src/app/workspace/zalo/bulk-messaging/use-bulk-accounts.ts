"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ZaloPersonalAccount } from "@/services/integrations";
import { useOrganization } from "@/context/OrganizationContext";
import { ApiError } from "@/lib/api-client";
import { listBulkAccounts, listBulkCampaigns } from "@/services/zaloBulkMessaging";

const REFRESH_INTERVAL_MS = 30_000;
const REQUEST_TIMEOUT_MS = 15_000;

function accountLoadError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return "Phiên đăng nhập Martech đã hết hạn. Vui lòng đăng nhập lại.";
    if (error.status === 403) return "Bạn không có quyền xem danh sách nick gửi hàng loạt.";
    if ([502, 503, 504].includes(error.status)) return "Máy chủ tạm thời chưa phản hồi. Hệ thống sẽ tự tải lại danh sách nick.";
    if (error.status === 429) return "Tải danh sách nick quá thường xuyên. Vui lòng chờ rồi thử lại.";
  }
  return "Không thể cập nhật danh sách nick gửi. Vui lòng thử lại. Lỗi này chưa xác định được trạng thái kết nối Zalo.";
}

/**
 * A campaign in one of these states keeps its nicks claimed — the backend
 * allows a nick only one live lane at a time (a paused campaign still holds
 * it, since resuming must find its nick free). A nick claimed elsewhere
 * cannot join a new campaign, so it is offered as unavailable rather than
 * letting the user pick it and hit the conflict on start.
 */
const CLAIMING_STATUSES: readonly string[] = ["RUNNING", "PAUSED", "CANCELLING"];

export function useBulkAccounts() {
  const { activeOrg } = useOrganization();
  const orgId = activeOrg?.role === "ADMIN" ? activeOrg.organization.id : undefined;
  const [accounts, setAccounts] = useState<ZaloPersonalAccount[]>([]);
  /** accountId -> name of the campaign currently holding that nick. */
  const [busy, setBusy] = useState<Record<string, string>>({});
  const busyRef = useRef<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const touched = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const retryAt = useRef(0);
  const failures = useRef(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let stopped = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    async function load() {
      if (pending || stopped || Date.now() < retryAt.current || document.hidden) return;
      pending = true;
      try {
        const signal = AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ]);
        const [result, campaigns] = await Promise.all([
          listBulkAccounts(signal, orgId),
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
        if (campaigns) {
          busyRef.current = claimed;
          setBusy((current) =>
            JSON.stringify(current) === JSON.stringify(claimed) ? current : claimed,
          );
        }
        setAccounts((current) =>
          JSON.stringify(current) === JSON.stringify(result.accounts)
            ? current
            : result.accounts,
        );
        failures.current = 0;
        retryAt.current = 0;
        setError(null);
        setSelected((current) => {
          const usable = new Set(
            result.accounts
              .filter((account) => account.connected && !(campaigns ? claimed : busyRef.current)[account.accountId])
              .map((account) => account.accountId),
          );
          const kept = current.filter((id) => usable.has(id));
          if (kept.length || touched.current || !usable.size)
            return kept.length === current.length ? current : kept;
          const own = result.accounts.find(a => !a.ownerId && usable.has(a.accountId));
          return own ? [own.accountId] : [];
        });
      } catch (caught) {
        if (controller.signal.aborted) return;
        setError(accountLoadError(caught));
        if (caught instanceof ApiError) {
          stopped = [401, 403].includes(caught.status);
          if (stopped) {
            setAccounts([]);
            setSelected([]);
          }
          if ([429, 502, 503, 504].includes(caught.status)) {
            const header = caught.retryAfter?.trim();
            const serverDelay = header && /^\d+$/.test(header)
              ? Number(header) * 1000 : Date.parse(header ?? "") - Date.now();
            const base = caught.status === 429 ? 30_000 : 5_000;
            const delay = Math.max(Number.isFinite(serverDelay) ? serverDelay : 0,
              Math.min(120_000, base * 2 ** Math.min(failures.current++, 5)));
            retryAt.current = Date.now() + delay;
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => void load(), Math.min(delay, 2_147_483_647));
          }
        }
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
      clearTimeout(retryTimer);
      clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [version, orgId]);

  const reload = useCallback(() => {
    if (Date.now() < retryAt.current) return;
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
    orgId,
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
