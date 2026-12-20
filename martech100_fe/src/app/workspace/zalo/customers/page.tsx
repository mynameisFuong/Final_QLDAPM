"use client";

import { useMemo } from "react";
import { useUrlFilterState, textFilterCodec, nullableTextFilterCodec } from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import { Search, Tags, UserRound } from "lucide-react";
import {
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  filterControlClass,
} from "@/app/workspace/components";
import { ZaloWorkspaceScaffold } from "../zalo-workspace-scaffold";
import {
  formatZaloDate,
  useZaloWorkspaceConversations,
  zaloConversationName,
} from "../zalo-workspace-data";

export default function ZaloCustomersPage() {
  const t = useTranslations("workspaceZaloDashboard.customers");
  return (
    <ZaloWorkspaceScaffold
      activeItem="contacts"
      title={t("title")}
      description={t("description")}
      searchPlaceholder={t("searchPlaceholder")}
    >
      {(query) => <CustomersContent query={query} />}
    </ZaloWorkspaceScaffold>
  );
}

function CustomersContent({ query }: { query: string }) {
  const t = useTranslations("workspaceZaloDashboard.customers");
  const { conversations, loading, error, unavailable } = useZaloWorkspaceConversations();
  const [tagId, setTagId] = useUrlFilterState("tag", "all", textFilterCodec);
  const [selectedId, setSelectedId] = useUrlFilterState("customer", null, nullableTextFilterCodec);

  const customers = useMemo(
    () => conversations.filter((conversation) => conversation.threadType === "USER"),
    [conversations],
  );
  const tags = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const customer of customers) {
      for (const tag of customer.tags) byId.set(tag.id, { id: tag.id, name: tag.name });
    }
    return Array.from(byId.values()).sort((left, right) => left.name.localeCompare(right.name, "vi"));
  }, [customers]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return customers.filter((customer) => {
      if (tagId !== "all" && !customer.tags.some((tag) => tag.id === tagId)) return false;
      if (!needle) return true;
      return (
        zaloConversationName(customer).toLowerCase().includes(needle) ||
        (customer.lastMessage ?? "").toLowerCase().includes(needle) ||
        (customer.account.name ?? "").toLowerCase().includes(needle) ||
        customer.tags.some((tag) => tag.name.toLowerCase().includes(needle))
      );
    });
  }, [customers, query, tagId]);
  const selected =
    filtered.find((customer) => customer.conversationId === selectedId) ?? filtered[0] ?? null;

  if (loading) return <LoadingState title={t("loading")} />;
  if (error) return <ErrorState description={error} />;
  if (unavailable) {
    return <ErrorState title={t("unavailableTitle")} description={t("unavailableDescription")} />;
  }
  if (customers.length === 0) {
    return (
      <EmptyState
        title={t("emptyTitle")}
        description={t("emptyDescription")}
      />
    );
  }

  return (
    <div className="space-y-4">
      <FilterBar label={t("filterBarLabel")}>
        <span className="flex items-center gap-2 text-[12px] font-semibold text-[#52627A] dark:text-slate-300">
          <Search className="h-4 w-4" aria-hidden="true" />
          {t("countSummary", { filtered: filtered.length, total: customers.length })}
        </span>
        <label className="relative ml-auto flex items-center gap-2">
          <Tags className="h-4 w-4 text-[#8290A8]" aria-hidden="true" />
          <span className="sr-only">{t("tagFilterAriaLabel")}</span>
          <select
            value={tagId}
            onChange={(event) => setTagId(event.target.value)}
            className={filterControlClass}
          >
            <option value="all">{t("allTags")}</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </select>
        </label>
      </FilterBar>

      {filtered.length === 0 ? (
        <EmptyState
          title={t("notFoundTitle")}
          description={t("notFoundDescription")}
        />
      ) : (
        <div className="grid min-h-[560px] gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)]">
          <section className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white dark:border-slate-800 dark:bg-[#111827]">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left">
                <thead className="border-b border-[#E5EBF5] bg-[#F8FAFD] text-[11px] uppercase tracking-wide text-[#71819A] dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{t("colCustomer")}</th>
                    <th className="px-4 py-3 font-semibold">{t("colTag")}</th>
                    <th className="px-4 py-3 font-semibold">{t("colAccount")}</th>
                    <th className="px-4 py-3 font-semibold">{t("colLastInteraction")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7] dark:divide-slate-800">
                  {filtered.map((customer) => {
                    const active = selected?.conversationId === customer.conversationId;
                    return (
                      <tr
                        key={customer.conversationId}
                        className={active ? "bg-[#EDF4FF] dark:bg-blue-500/10" : "hover:bg-[#F8FAFD] dark:hover:bg-white/[0.03]"}
                      >
                        <td className="p-0">
                          <button
                            type="button"
                            onClick={() => setSelectedId(customer.conversationId)}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#1877F2]"
                          >
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-[12px] font-bold text-[#1877F2] dark:bg-blue-500/15 dark:text-blue-300">
                              {zaloConversationName(customer).charAt(0).toUpperCase()}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                                {zaloConversationName(customer)}
                              </span>
                              <span className="mt-0.5 block max-w-[220px] truncate text-[11px] text-[#71819A] dark:text-slate-400">
                                {customer.lastMessage || t("noContent")}
                              </span>
                            </span>
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex max-w-[190px] flex-wrap gap-1">
                            {customer.tags.length > 0 ? (
                              customer.tags.map((tag) => (
                                <span
                                  key={tag.id}
                                  className="rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                                  style={{ backgroundColor: tag.color }}
                                >
                                  {tag.name}
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-[#94A3B8]">{t("noTag")}</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-[12px] text-[#52627A] dark:text-slate-300">
                          {customer.account.name ?? t("defaultAccountName")}
                        </td>
                        <td className="px-4 py-3 text-[11px] text-[#71819A] dark:text-slate-400">
                          {formatZaloDate(customer.lastMessageAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {selected && (
            <aside className="rounded-2xl border border-[#E5EBF5] bg-white p-4 dark:border-slate-800 dark:bg-[#111827] sm:p-5">
              <div className="flex items-center gap-3 border-b border-[#E9EEF6] pb-4 dark:border-slate-800">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-[#1877F2] dark:bg-blue-500/15 dark:text-blue-300">
                  <UserRound className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-[15px] font-bold text-[#17243D] dark:text-slate-100">
                    {zaloConversationName(selected)}
                  </h2>
                  <p className="mt-0.5 truncate text-[11px] text-[#71819A] dark:text-slate-400">
                    {t("viaAccount", { account: selected.account.name ?? t("defaultAccountName") })}
                  </p>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-3 py-4 text-[12px]">
                <div className="rounded-xl bg-[#F7F9FC] p-3 dark:bg-slate-900/60">
                  <dt className="text-[#71819A] dark:text-slate-400">{t("savedMessages")}</dt>
                  <dd className="mt-1 font-bold text-[#17243D] dark:text-slate-100">{selected.messageCount}</dd>
                </div>
                <div className="rounded-xl bg-[#F7F9FC] p-3 dark:bg-slate-900/60">
                  <dt className="text-[#71819A] dark:text-slate-400">{t("unread")}</dt>
                  <dd className="mt-1 font-bold text-[#17243D] dark:text-slate-100">{selected.unreadCount}</dd>
                </div>
              </dl>

              <div>
                <h3 className="text-[12px] font-bold text-[#354B6B] dark:text-slate-200">{t("customerTags")}</h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {selected.tags.length > 0 ? (
                    selected.tags.map((tag) => (
                      <span
                        key={tag.id}
                        className="rounded-full px-2.5 py-1 text-[10px] font-semibold text-white"
                        style={{ backgroundColor: tag.color }}
                      >
                        {tag.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-[#94A3B8]">{t("noTag")}</span>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <h3 className="text-[12px] font-bold text-[#354B6B] dark:text-slate-200">{t("recentHistory")}</h3>
                {selected.messages.length === 0 ? (
                  <p className="mt-2 text-[11px] text-[#94A3B8]">{t("noMessageData")}</p>
                ) : (
                  <ol className="mt-2 space-y-2">
                    {selected.messages.slice(-5).reverse().map((message) => (
                      <li key={message.id} className="rounded-xl border border-[#E9EEF6] p-3 dark:border-slate-800">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-[#8290A8] dark:text-slate-500">
                          <span>{message.isFromSelf ? t("staffLabel") : zaloConversationName(selected)}</span>
                          <time dateTime={message.sentAt}>{formatZaloDate(message.sentAt)}</time>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[12px] text-[#354B6B] dark:text-slate-300">
                          {message.undoneAt
                            ? t("undoneMessage")
                            : message.message || t("contentFallback", { type: message.messageType ?? t("contentFallbackDefault") })}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

