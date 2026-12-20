"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ZaloInfoSection } from "./zalo-info-section";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/api-client";
import type { CustomerContext } from "./zalo-customer-data";

const muted = "mt-2 text-[11px] leading-5 text-[#52627A] dark:text-[#A3B1C6]";
const date = (value: string) => new Date(value).toLocaleString("vi-VN");

export function ZaloCustomerContext({ conversationId, readOnly }: { conversationId: string; readOnly: boolean }) {
  const t = useTranslations("workspaceZalo.customerContext");
  const [data, setData] = useState<CustomerContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (readOnly) return;
    const controller = new AbortController();
    apiFetch<CustomerContext>(`/api/zalo/inbox/conversations/${encodeURIComponent(conversationId)}/customer`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : t("crmLoadError")); });
    return () => controller.abort();
  }, [conversationId, readOnly, retry, t]);
  if (readOnly) return <ZaloInfoSection title={t("crmProfileTitle")}><p className={muted}>{t("readOnlyNotice")}</p></ZaloInfoSection>;
  if (error || data?.errors.length) return <ZaloInfoSection title="CRM"><p role="alert">{error ?? data?.errors.join(" ")}</p><button type="button" className="mt-2 text-blue-500" onClick={() => { setData(null); setError(null); setRetry((value) => value + 1); }}>{t("retry")}</button>{data && <p className={muted}>{t("unloadedItemsNotice")}</p>}</ZaloInfoSection>;
  if (!data) return <ZaloInfoSection title="CRM"><span role="status">{t("loadingCrmProfile")}</span></ZaloInfoSection>;
  if (!data.profile) return <ZaloInfoSection title={t("crmProfileTitle")}><p className={muted}>{t("noCrmProfile")}</p></ZaloInfoSection>;
  const profile = data.profile;
  return <>
    <ZaloInfoSection title={t("crmCustomerTitle")}><p className="mt-2 font-medium [overflow-wrap:anywhere]">{profile.name}</p><p className={muted}>{t("assignedToLabel", { name: profile.assignedTo ? data.assignee ?? t("assignedNoNameInScope") : t("unassigned") })}</p>
      <h4 className="mt-4 font-semibold">{t("relatedZaloAccountsTitle")}</h4><ul className="mt-2 space-y-2">{profile.identities.filter((item) => item.channel === "ZALO").map((item) => <li key={item.id} className="[overflow-wrap:anywhere]">{item.source?.accountLabel ?? t("linkedZaloAccountFallback")}{item.source?.conversationId && <Link href={`/workspace/zalo?conversation=${encodeURIComponent(item.source.conversationId)}`} className="ml-2 text-blue-500">{t("openConversation")}</Link>}</li>)}</ul>
      <h4 className="mt-4 font-semibold">{t("crmTagsTitle")}</h4>{profile.tags.length ? <div className="mt-2 flex flex-wrap gap-1.5">{profile.tags.map((tag) => <span key={tag.id} className="max-w-full rounded-full border border-[#DCE4F0] px-2 py-1 [overflow-wrap:anywhere] dark:border-[rgba(120,160,220,0.2)]">{tag.name}</span>)}</div> : <p className={muted}>{t("noCrmTags")}</p>}
    </ZaloInfoSection>
    <ZaloInfoSection title={t("internalNotesTitle")}>{data.notes?.items.length ? <ul className="mt-3 space-y-3">{data.notes.items.map((note) => <li key={note.id}><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{note.data.content ?? t("noteContentFallback")}</p><time className={muted} dateTime={note.createdAt}>{date(note.createdAt)}</time></li>)}</ul> : <p className={muted}>{t("noInternalNotes")}</p>}{data.notes && data.notes.total > 20 && <p className={muted}>{t("showingRecentNotes", { total: data.notes.total })}</p>}</ZaloInfoSection>
    <ZaloInfoSection title={t("interactionHistoryTitle")}><p className={muted}>{t("interactionHistoryNotice")}</p>{data.interactions?.items.length ? <ul className="mt-3 max-h-64 space-y-3 overflow-y-auto overscroll-contain pr-1">{data.interactions.items.map((item) => <li key={item.key} className="border-l-2 border-blue-500/40 pl-3"><p className="text-[10px] text-slate-500">{item.channel} · {item.outgoing ? t("interactionOutgoing") : t("interactionIncoming")} · {item.accountLabel}</p><p className="mt-1 line-clamp-3 [overflow-wrap:anywhere]">{item.undoneAt ? t("messageRecalled") : item.body ?? t("attachmentContentFallback")}</p><time className={muted} dateTime={item.sentAt}>{date(item.sentAt)}</time></li>)}</ul> : <p className={muted}>{t("noSavedInteractions")}</p>}{data.interactions?.nextCursor && <p className={muted}>{t("olderHistoryNotice")}</p>}</ZaloInfoSection>
  </>;
}
