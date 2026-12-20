"use client";

import { useMemo, useState } from "react";
import { useUrlFilterState, choiceFilterCodec, textFilterCodec } from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import { CalendarDays, MessageCircle, MessagesSquare, UserRound, UsersRound } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  StatCard,
  filterControlClass,
} from "@/app/workspace/components";
import { ZaloWorkspaceScaffold } from "../zalo-workspace-scaffold";
import { useZaloWorkspaceConversations } from "../zalo-workspace-data";

type Period = "7" | "30" | "90" | "all";
const numberFormat = new Intl.NumberFormat("vi-VN");

const ZALO_REPORT_PERIOD_CODEC = choiceFilterCodec<Period>(["7", "30", "90", "all"]);

export default function ZaloReportsPage() {
  const t = useTranslations("workspaceZaloDashboard.reports");
  return (
    <ZaloWorkspaceScaffold
      activeItem="overview"
      title={t("title")}
      description={t("description")}
      searchPlaceholder={t("searchPlaceholder")}
    >
      {(query) => <ReportsContent query={query} />}
    </ZaloWorkspaceScaffold>
  );
}

function ReportsContent({ query }: { query: string }) {
  const t = useTranslations("workspaceZaloDashboard.reports");
  const { conversations, accounts, loading, error, unavailable } =
    useZaloWorkspaceConversations();
  const [period, setPeriod] = useUrlFilterState<Period>("period", "30", ZALO_REPORT_PERIOD_CODEC);
  const [accountId, setAccountId] = useUrlFilterState("account", "all", textFilterCodec);
  const [reportNow] = useState(() => Date.now());

  const scoped = useMemo(() => {
    const cutoff =
      period === "all"
        ? null
        : reportNow - Number(period) * 24 * 60 * 60 * 1000;
    const needle = query.trim().toLowerCase();
    return conversations.filter((conversation) => {
      if (accountId !== "all" && conversation.account.accountId !== accountId) return false;
      if (
        needle &&
        !(conversation.account.name ?? t("defaultAccountName")).toLowerCase().includes(needle)
      ) {
        return false;
      }
      if (cutoff === null) return true;
      if (!conversation.lastMessageAt) return false;
      const time = Date.parse(conversation.lastMessageAt);
      return Number.isFinite(time) && time >= cutoff;
    });
  }, [accountId, conversations, period, query, reportNow]);

  const rows = useMemo(() => {
    const byAccount = new Map<
      string,
      { id: string; name: string; conversations: number; customers: number; messages: number; unread: number }
    >();
    for (const conversation of scoped) {
      const id = conversation.account.accountId;
      const row = byAccount.get(id) ?? {
        id,
        name: conversation.account.name ?? t("defaultAccountName"),
        conversations: 0,
        customers: 0,
        messages: 0,
        unread: 0,
      };
      row.conversations += 1;
      row.customers += Number(conversation.threadType === "USER");
      row.messages += conversation.messageCount;
      row.unread += conversation.unreadCount;
      byAccount.set(id, row);
    }
    return Array.from(byAccount.values()).sort(
      (left, right) => right.conversations - left.conversations,
    );
  }, [scoped]);

  if (loading) return <LoadingState title={t("loading")} />;
  if (error) return <ErrorState description={error} />;
  if (unavailable) return <ErrorState title={t("unavailableTitle")} description={t("unavailableDescription")} />;
  if (conversations.length === 0) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        description={t("emptyDescription")}
      />
    );
  }

  const customerCount = scoped.filter((item) => item.threadType === "USER").length;
  const messageCount = scoped.reduce((sum, item) => sum + item.messageCount, 0);
  const unreadCount = scoped.reduce((sum, item) => sum + item.unreadCount, 0);

  return (
    <div className="space-y-5">
      <FilterBar label={t("filterBarLabel")}>
        <label className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-[#8290A8]" aria-hidden="true" />
          <span className="sr-only">{t("periodAriaLabel")}</span>
          <select
            value={period}
            onChange={(event) => setPeriod(event.target.value as Period)}
            className={filterControlClass}
          >
            <option value="7">{t("period7")}</option>
            <option value="30">{t("period30")}</option>
            <option value="90">{t("period90")}</option>
            <option value="all">{t("periodAll")}</option>
          </select>
        </label>
        <label>
          <span className="sr-only">{t("accountAriaLabel")}</span>
          <select
            value={accountId}
            onChange={(event) => setAccountId(event.target.value)}
            className={filterControlClass}
          >
            <option value="all">{t("allAccounts")}</option>
            {accounts.map((account) => (
              <option key={account.accountId} value={account.accountId}>
                {account.name ?? t("defaultAccountName")}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">{t("staffAriaLabel")}</span>
          <select disabled className={filterControlClass} title={t("staffUnavailableTitle")}>
            <option>{t("staffNoData")}</option>
          </select>
        </label>
      </FilterBar>

      <p className="rounded-xl border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] leading-5 text-blue-800 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-200">
        {t("filterNote")}
      </p>

      <section aria-label={t("statsAriaLabel")} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={t("matchingConversations")} value={numberFormat.format(scoped.length)} icon={MessagesSquare} />
        <StatCard label={t("oneOnOneCustomers")} value={numberFormat.format(customerCount)} icon={UsersRound} />
        <StatCard label={t("savedMessages")} value={numberFormat.format(messageCount)} icon={MessageCircle} />
        <StatCard label={t("currentUnread")} value={numberFormat.format(unreadCount)} icon={UserRound} />
      </section>

      {rows.length === 0 ? (
        <EmptyState
          title={t("filteredEmptyTitle")}
          description={t("filteredEmptyDescription")}
        />
      ) : (
        <section className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white dark:border-slate-800 dark:bg-[#111827]">
          <div className="border-b border-[#E5EBF5] px-4 py-3 dark:border-slate-800 sm:px-5">
            <h2 className="text-[15px] font-bold text-[#17243D] dark:text-slate-100">{t("statsByAccountTitle")}</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left">
              <thead className="border-b border-[#E5EBF5] bg-[#F8FAFD] text-[11px] uppercase tracking-wide text-[#71819A] dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">{t("colAccount")}</th>
                  <th className="px-5 py-3 text-right font-semibold">{t("colConversations")}</th>
                  <th className="px-5 py-3 text-right font-semibold">{t("colCustomers")}</th>
                  <th className="px-5 py-3 text-right font-semibold">{t("colSavedMessages")}</th>
                  <th className="px-5 py-3 text-right font-semibold">{t("colUnread")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] dark:divide-slate-800">
                {rows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F8FAFD] dark:hover:bg-white/[0.03]">
                    <td className="px-5 py-3.5 text-[13px] font-semibold text-[#17243D] dark:text-slate-100">{row.name}</td>
                    <td className="px-5 py-3.5 text-right text-[12px] text-[#52627A] dark:text-slate-300">{numberFormat.format(row.conversations)}</td>
                    <td className="px-5 py-3.5 text-right text-[12px] text-[#52627A] dark:text-slate-300">{numberFormat.format(row.customers)}</td>
                    <td className="px-5 py-3.5 text-right text-[12px] text-[#52627A] dark:text-slate-300">{numberFormat.format(row.messages)}</td>
                    <td className="px-5 py-3.5 text-right text-[12px] font-semibold text-[#1877F2]">{numberFormat.format(row.unread)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

