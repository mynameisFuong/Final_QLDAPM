"use client";

import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useUrlFilterState, textFilterCodec, choiceFilterCodec, jsonFilterCodec } from "@/lib/use-url-filter-state";
import { useTranslations } from "next-intl";
import Link from "next/link";
import Image from "next/image";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, BarChart3, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert, Clock3, Database, Inbox, Mail, MessageCircle, MessagesSquare, RefreshCw, Search, Trophy, UsersRound } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PageHeader } from "@/app/workspace/components/page-header";
import { apiFetch } from "@/lib/api-client";
import { zaloConversationName } from "../zalo-workspace-data";
import { completeHistoryTrend, inRange, presetRange, validRange, waitingConversations, type DateRange, type OverviewResult, type Period } from "./overview-data";
import styles from "./overview.module.css";

const numbers = new Intl.NumberFormat("vi-VN");
const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
type Icon = ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;

function rangeLabel(range: DateRange) {
  return `${dateFormat.format(new Date(range.from))} – ${dateFormat.format(new Date(range.to))}`;
}

function relativeTime(value: string, t: ReturnType<typeof useTranslations>) {
  const elapsed = Math.max(0, Date.now() - Date.parse(value));
  if (!Number.isFinite(elapsed)) return t("unknownTime");
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return t("minutesAgoShort");
  if (minutes < 60) return t("minutesAgo", { count: minutes });
  if (minutes < 1440) return t("hoursAgo", { count: Math.floor(minutes / 60) });
  return t("daysAgo", { count: Math.floor(minutes / 1440) });
}

function Avatar({ name, src, zalo = false }: { name: string; src?: string | null; zalo?: boolean }) {
  const [failed, setFailed] = useState(false);
  return <span className={`${styles.avatar} ${zalo ? styles.zaloAvatar : ""}`}>
    {src && !failed ? <Image src={src} alt="" width={38} height={38} unoptimized onError={() => setFailed(true)} /> : zalo ? "Zalo" : name.charAt(0).toUpperCase()}
  </span>;
}

function Empty({ title, description, icon: IconComponent = Database }: { title: string; description?: string; icon?: Icon }) {
  return <div className={styles.empty}><IconComponent aria-hidden size={28} /><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

function Panel({ title, description, icon: IconComponent, tone = "blue", action, children, className = "" }: { title: string; description: string; icon: Icon; tone?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const heading = useId();
  return <section className={`${styles.panel} ${className}`} aria-labelledby={heading}>
    <header className={styles.panelHeader}><span className={styles.iconBadge} data-tone={tone}><IconComponent size={20} aria-hidden /></span><div className={styles.panelTitle}><h2 id={heading}>{title}</h2><p>{description}</p></div>{action}</header>
    {children}
  </section>;
}

const ZALO_OVERVIEW_PERIOD_CODEC = choiceFilterCodec<Period>(["day", "week", "month", "custom"]);
const ZALO_OVERVIEW_RANGE_CODEC = jsonFilterCodec<DateRange>();

function OverviewPeriodDropdown({
  value,
  labels,
  ariaLabel,
  onChange,
}: {
  value: Period;
  labels: Record<Period, string>;
  ariaLabel: string;
  onChange: (next: Period) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="inline-flex h-9 min-w-[152px] items-center justify-between gap-2 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3 text-[13px] font-semibold text-app-ink shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-300 hover:bg-app-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary"
      >
        <span className="inline-flex items-center gap-2">
          <CalendarDays className="h-4 w-4 shrink-0 text-[#0068FF] dark:text-[#7CC4FF]" aria-hidden="true" />
          <span>{labels[value]}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-app-ink-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-48 overflow-hidden rounded-2xl border border-[#DCE5F2] bg-white p-1.5 shadow-[0_18px_40px_rgba(15,23,42,0.14)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0D1A2E] dark:shadow-[0_18px_40px_rgba(0,0,0,0.48)]"
        >
          {(Object.entries(labels) as [Period, string][]).map(([option, label]) => {
            const active = option === value;
            return (
              <button
                key={option}
                type="button"
                role="menuitem"
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition ${
                  active
                    ? "bg-[#EBF3FF] font-semibold text-[#0068FF] dark:bg-[#0068FF]/18 dark:text-[#8DBBFF]"
                    : "text-[#334155] hover:bg-[#F4F7FC] dark:text-slate-200 dark:hover:bg-white/5"
                }`}
              >
                <span>{label}</span>
                {active && <Check className="h-4 w-4 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ZaloOverviewPage() {
  const t = useTranslations("workspaceZaloDashboard.overview");
  const labels: Record<Period, string> = { day: t("periodDay"), week: t("periodWeek"), month: t("periodMonth"), custom: t("periodCustom") };
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [period, setPeriod] = useUrlFilterState<Period>("period", "week", ZALO_OVERVIEW_PERIOD_CODEC);
  const [range, setRange] = useUrlFilterState<DateRange>("range", presetRange("week"), ZALO_OVERVIEW_RANGE_CODEC);
  const [draft, setDraft] = useState(range);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const [data, setData] = useState<OverviewResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [allWaiting, setAllWaiting] = useState(false);
  const [allRecent, setAllRecent] = useState(false);
  const chartId = useId().replace(/:/g, "");

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the request lifecycle when the applied range changes
    setLoading(true);
    setError(null);
    setData(null);
    const params = new URLSearchParams(range);
    apiFetch<OverviewResult>(`/api/zalo/overview?${params}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setData(result); })
      .catch((caught: unknown) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : t("loadError")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [range, revision]);

  function changePeriod(value: Period) {
    setPeriod(value);
    setRangeError(null);
    if (value !== "custom") {
      const next = presetRange(value);
      setRange(next);
      setDraft(next);
    }
  }

  function applyRange(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validRange(draft)) { setRangeError(t("rangeInvalid")); return; }
    setRangeError(null);
    setRange({ ...draft });
  }

  const matches = (value: string) => value.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi"));
  const rows = data?.conversations;
  const trend = rows ? completeHistoryTrend(rows, range) : null;
  const messageCount = rows?.reduce((sum, row) => sum + row.messageCount, 0) ?? null;
  const unreadCount = rows?.reduce((sum, row) => sum + row.unreadCount, 0) ?? null;
  const kpis = [
    { title: t("kpiCustomers"), value: data?.customers ?? null, hint: t("kpiCustomersHint"), icon: UsersRound, tone: "blue" },
    { title: t("kpiTotalConversations"), value: rows?.length ?? null, hint: t("kpiTotalConversationsHint"), icon: MessagesSquare, tone: "violet" },
    { title: t("kpiSavedMessages"), value: messageCount, hint: t("kpiSavedMessagesHint"), icon: Inbox, tone: "cyan" },
    { title: t("kpiUnread"), value: unreadCount, hint: t("kpiUnreadHint"), icon: Mail, tone: "violet" },
  ];
  const accountRows = data?.accounts?.map((account) => {
    const conversations = rows?.filter((row) => row.account.accountId === account.accountId);
    return { ...account, conversationCount: conversations?.length ?? null, messages: conversations?.reduce((sum, row) => sum + row.messageCount, 0) ?? null };
  }).filter((account) => matches(account.displayName ?? t("defaultAccountName")))
    .sort((a, b) => (b.conversationCount ?? 0) - (a.conversationCount ?? 0));
  const accountTotal = accountRows?.reduce((sum, account) => sum + (account.conversationCount ?? 0), 0) ?? 0;
  const waiting = rows ? waitingConversations(rows).filter((row) => matches(`${zaloConversationName(row)} ${row.lastMessage ?? ""}`)) : null;
  const employees = data?.ranking?.filter((employee) => employee.rank !== null && (employee.sent_messages > 0 || employee.handled_conversations > 0) && matches(employee.username));
  // These are actual stored incoming message events, not inferred assignment or resolution activities.
  const recent = rows?.flatMap((row) => row.messages.filter((message) => !message.isFromSelf && !message.undoneAt && inRange(message.sentAt, range)).map((message) => ({ row, message })))
    .filter(({ row, message }) => matches(`${zaloConversationName(row)} ${message.message ?? ""}`))
    .sort((a, b) => Date.parse(b.message.sentAt) - Date.parse(a.message.sentAt));
  const recentUnique = recent ? Array.from(new Map(recent.map((event) => [`${event.row.account.accountId}:${event.message.id}`, event])).values()) : null;
  const retry = () => setRevision((value) => value + 1);

  return <div className={styles.scope}>
    <DashboardShell platform="zalo" activeItem="overview" searchValue={query} onSearchChange={setQuery} searchPlaceholder={t("searchPlaceholder")} mobileTitle={t("mobileTitle")}>
      <main id="main-content" className={styles.main}>
        <PageHeader
          platform="zalo"
          className="mb-4"
          icon={<MessageCircle className="h-5 w-5" aria-hidden="true" />}
          breadcrumbs={[
            { label: t("breadcrumbHome"), href: "/platforms" },
            { label: t("breadcrumbCurrent"), href: "/workspace/zalo" },
            { label: "Tổng quan" },
          ]}
          title={t("heading")}
          description={t("headingDescription")}
          meta={
            <>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-app-border bg-app-muted/70 px-2.5 py-1 text-[11.5px] font-medium text-app-ink-muted">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                Tài khoản: Hiện tại
              </span>
              <span
                suppressHydrationWarning
                className="inline-flex items-center gap-1.5 rounded-full border border-app-border bg-app-muted/70 px-2.5 py-1 text-[11.5px] font-medium text-app-ink"
              >
                <CalendarDays className="h-3.5 w-3.5 text-[#0068FF] dark:text-[#7CC4FF]" aria-hidden="true" />
                <span>{rangeLabel(range)}</span>
              </span>
            </>
          }
          actions={
            <>
              <OverviewPeriodDropdown
                value={period}
                labels={labels}
                ariaLabel={t("periodAriaLabel")}
                onChange={changePeriod}
              />
              <button
                type="button"
                onClick={retry}
                disabled={loading}
                aria-label={t("refreshAriaLabel")}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3.5 text-[13px] font-semibold text-app-ink shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-300 hover:bg-app-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-wait disabled:opacity-60"
              >
                <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden />
                {t("refresh")}
              </button>
            </>
          }
        />
        {period === "custom" && <form onSubmit={applyRange} className={styles.customRange}><label>{t("fromDate")}<input type="date" required value={draft.from} onChange={(event) => setDraft((current) => ({ ...current, from: event.target.value }))} /></label><label>{t("toDate")}<input type="date" required value={draft.to} onChange={(event) => setDraft((current) => ({ ...current, to: event.target.value }))} /></label><button type="submit">{t("apply")}</button>{rangeError && <p role="alert">{rangeError}</p>}</form>}
        <label className={styles.mobileSearch}><Search size={17} aria-hidden /><input type="search" aria-label={t("mobileSearchAriaLabel")} placeholder={t("mobileSearchPlaceholder")} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {error && <div role="alert" className={styles.error}><CircleAlert size={18} /><span>{error}</span><button type="button" onClick={retry}>{t("retry")}</button></div>}
        {data && Object.values(data.errors).length > 0 && <div role="alert" className={styles.error}><CircleAlert size={18} /><span>{t("partialDataError", { errors: Object.values(data.errors).join(" · ") })}</span><button type="button" onClick={retry}>{t("retry")}</button></div>}
        <section className={styles.kpis} aria-label={t("kpisAriaLabel")} aria-busy={loading}>{kpis.map(({ title, value, hint, icon: IconComponent, tone }) => <article key={title} className={styles.kpi} data-tone={tone}><div className={styles.kpiLabel}><span className={styles.iconBadge} data-tone={tone}><IconComponent size={23} aria-hidden /></span><h2>{title}</h2></div>{loading ? <span className={styles.skeleton} /> : <strong>{value === null ? "—" : numbers.format(value)}</strong>}<p>{value === null && !loading ? t("kpiNoData") : hint}</p><IconComponent className={styles.watermark} size={65} aria-hidden /></article>)}</section>
        <div className={styles.middleGrid}>
          <Panel title={t("trendTitle")} description={t("trendDescription")} icon={BarChart3} className={styles.chartPanel}>
            <div className={styles.legend}><span><i />{t("legendConversations")}</span><span><i />{t("legendMessages")}</span></div>
            <div className={styles.chartEmpty}>{loading ? <ListSkeleton t={t} /> : trend ? <div className={styles.chart} role="img" aria-label={t("chartAriaLabel")}><ResponsiveContainer width="100%" height="100%"><AreaChart data={trend} margin={{ top: 12, right: 10, bottom: 6, left: -20 }}><defs><linearGradient id={`messages-${chartId}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b5cf6" stopOpacity={0.2} /><stop offset="100%" stopColor="#8b5cf6" stopOpacity={0} /></linearGradient><linearGradient id={`conversations-${chartId}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3b82f6" stopOpacity={0.2} /><stop offset="100%" stopColor="#3b82f6" stopOpacity={0} /></linearGradient></defs><CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} /><XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 11 }} minTickGap={24} axisLine={{ stroke: "var(--border)" }} tickLine={false} /><YAxis allowDecimals={false} tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", borderRadius: 10, color: "var(--ink)", fontSize: 12 }} labelFormatter={(_, payload) => payload[0]?.payload.date ?? ""} /><Area type="monotone" name={t("seriesMessages")} dataKey="messages" stroke="#8b5cf6" fill={`url(#messages-${chartId})`} strokeWidth={2} isAnimationActive={false} /><Area type="monotone" name={t("seriesConversations")} dataKey="conversations" stroke="#3b82f6" fill={`url(#conversations-${chartId})`} strokeWidth={2} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div> : <Empty title={t("trendEmptyTitle")} description={t("trendEmptyDescription")} icon={BarChart3} />}</div>
          </Panel>
          <Panel title={t("accountVolumeTitle")} description={t("accountVolumeDescription")} icon={Database} className={styles.accountPanel}>
            {loading ? <ListSkeleton t={t} /> : !accountRows ? <Empty title={t("accountsLoadError")} /> : !accountRows.length ? <Empty title={query ? t("accountsNotFound") : t("accountsEmpty")} /> : <div className={styles.accountList}>{accountRows.map((account) => {
              const percent = accountTotal ? Math.round((account.conversationCount ?? 0) / accountTotal * 100) : 0;
              const name = account.displayName ?? t("defaultAccountName");
              return <div className={styles.accountRow} key={account.accountId}><Avatar name={name} src={account.avatarUrl} zalo /><div className={styles.accountBody}><div className={styles.accountTop}><div><strong>{name}</strong><small className={styles.connection} data-connected={account.connected}><i />{account.connected ? t("connected") : t("notConnected")}</small></div><div><strong>{account.conversationCount === null ? "—" : numbers.format(account.conversationCount)}</strong><small>{t("conversationsUnit")}</small></div><div><strong>{account.messages === null ? "—" : numbers.format(account.messages)}</strong><small>{t("messagesUnit")}</small></div></div><div className={styles.progressRow}><div className={styles.progress}><span style={{ width: `${percent}%` }} /></div><span>{account.conversationCount === null ? "—" : `${percent}%`}</span></div></div></div>;
            })}</div>}
          </Panel>
        </div>
        <div className={styles.bottomGrid}>
          <Panel title={t("waitingTitle")} description={t("waitingDescription")} icon={CircleAlert} tone="rose" action={<button type="button" className={styles.allLink} onClick={() => setAllWaiting((current) => !current)} aria-expanded={allWaiting}>{allWaiting ? t("collapse") : t("viewAll")} <ArrowRight size={13} /></button>}>
            {loading ? <ListSkeleton t={t} /> : !waiting ? <Empty title={t("waitingLoadError")} /> : !waiting.length ? <Empty title={query ? t("waitingNotFound") : t("waitingEmpty")} icon={MessagesSquare} /> : <div className={`${styles.compactList} ${allWaiting ? styles.expandedList : ""}`}>{(allWaiting ? waiting : waiting.slice(0, 5)).map((row) => <Link className={styles.waitingRow} key={row.conversationId} href={`/workspace/zalo?conversationId=${encodeURIComponent(row.conversationId)}`}><Avatar name={zaloConversationName(row)} src={row.avatarUrl} /><div className={styles.rowText}><strong>{zaloConversationName(row)}</strong><p>{row.lastMessage ?? t("attachmentMessage")}</p></div><div className={styles.waitStatus}><time dateTime={row.lastMessageAt!} title={dateFormat.format(new Date(row.lastMessageAt!))}>{relativeTime(row.lastMessageAt!, t)}</time><span>{t("notReplied")}</span></div><ChevronRight size={15} aria-hidden /></Link>)}</div>}
          </Panel>
          <Panel title={t("rankingTitle")} description={t("rankingDescription")} icon={Trophy} tone="amber">
            {loading ? <ListSkeleton t={t} /> : !employees ? <Empty title={t("employeesLoadError")} /> : !employees.length ? <Empty title={query ? t("employeesNotFound") : t("employeesEmpty")} description={t("employeesEmptyDescription")} icon={Trophy} /> : <><div className={styles.compactList}>{employees.slice(0, 5).map((employee) => <div className={styles.employeeRow} key={employee.employee_id}><span className={styles.rank} data-top={employee.rank! <= 3}>{employee.rank}</span><Avatar name={employee.username} /><div className={styles.rowText}><strong>{employee.username}</strong><p>{t("sentMessagesRecorded", { count: numbers.format(employee.sent_messages) })}</p></div><div className={styles.employeeMetric}><strong>{numbers.format(employee.handled_conversations)}</strong><small>{t("handled")}</small></div><div className={styles.employeeMetric}><strong>{employee.response_samples > 0 && employee.average_response_seconds !== null ? t("averageResponseMinutes", { minutes: numbers.format(Math.round(employee.average_response_seconds / 60 * 10) / 10) }) : "—"}</strong><small>{t("averageResponse")}</small></div></div>)}</div><p className={styles.coverage}>{t("rankingCoverage")}</p></>}
          </Panel>
          <Panel title={t("recentActivityTitle")} description={t("recentActivityDescription")} icon={Clock3} action={<button type="button" className={styles.allLink} onClick={() => setAllRecent((current) => !current)} aria-expanded={allRecent}>{allRecent ? t("collapse") : t("viewAll")} <ArrowRight size={13} /></button>}>
            {loading ? <ListSkeleton t={t} /> : !recentUnique ? <Empty title={t("activityLoadError")} /> : !recentUnique.length ? <Empty title={t("activityEmpty")} description={t("activityEmptyDescription")} icon={Clock3} /> : <div className={`${styles.timeline} ${allRecent ? styles.expandedList : ""}`}>{(allRecent ? recentUnique : recentUnique.slice(0, 5)).map(({ row, message }) => <Link className={styles.activityRow} key={`${row.account.accountId}:${message.id}`} href={`/workspace/zalo?conversationId=${encodeURIComponent(row.conversationId)}`}><span className={styles.timelineIcon}><MessageCircle size={14} aria-hidden /></span><Avatar name={zaloConversationName(row)} src={row.avatarUrl} /><div className={styles.rowText}><strong>{message.from.name || zaloConversationName(row)} <span>{t("sentMessage")}</span></strong><p>{message.message ?? t("attachmentMessage")}</p></div><time dateTime={message.sentAt}>{t("timeAgoSuffix", { time: relativeTime(message.sentAt, t) })}</time></Link>)}</div>}
          </Panel>
        </div>
      </main>
    </DashboardShell>
  </div>;
}

function ListSkeleton({ t }: { t: ReturnType<typeof useTranslations> }) {
  return <div className={styles.listSkeleton} role="status" aria-label={t("loadingAriaLabel")}>{[0, 1, 2].map((item) => <div key={item}><span /><div><i /><i /></div></div>)}</div>;
}
