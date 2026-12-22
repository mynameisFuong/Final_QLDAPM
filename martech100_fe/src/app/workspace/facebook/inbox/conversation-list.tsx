"use client";

import Link from "next/link";
import { FacebookPageAvatar } from "../facebook-page-avatar";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import {
  LuCheck,
  LuMail,
  LuMailOpen,
  LuLayers,
  LuListFilter,
  LuMessagesSquare,
  LuPin,
  LuRefreshCw,
  LuSearch,
  LuSearchX,
  LuStar,
  LuX,
} from "react-icons/lu";

import {
  avatarTone,
  formatDateTime,
  formatListTime,
  initials,
  latestMessage,
  ui,
  type CustomerTag,
  type FacebookPage,
  type InboxConversation,
  type InboxMessage,
  type InboxTab,
} from "./inbox-model";
import { TagFilterDropdown } from "./tag-filter-dropdown";

/** Conversation-list preview text: the message body, or an attachment label when there's no text. */
function previewText(message: InboxMessage, t: ReturnType<typeof useTranslations>) {
  const text = (message.message ?? "").trim();
  if (text) return text;
  switch (message.attachments?.[0]?.type) {
    case "image":
      return t("previewImage");
    case "video":
      return t("previewVideo");
    case "sticker":
      return t("previewSticker");
    case "audio":
      return t("previewAudio");
    case "file":
      return t("previewFile");
    default:
      return t("noTextContent");
  }
}

export type ConversationListProps = {
  className?: string;
  /** Already filtered by tab, Fanpage and search query. */
  conversations: InboxConversation[];
  totalCount: number;
  unreadCount: number;
  importantCount: number;
  tab: InboxTab;
  onTabChange: (tab: InboxTab) => void;
  query: string;
  onQueryChange: (value: string) => void;
  /** Fanpages that appear in the loaded conversations (for the filter menu). */
  pages: FacebookPage[];
  pageFilter: string | null;
  onPageFilterChange: (pageId: string | null) => void;
  selectedId: string | null;
  onSelect: (conversationId: string) => void;
  isUnread: (conversation: InboxConversation) => boolean;
  isImportant: (conversationId: string) => boolean;
  loading: boolean;
  /** Resyncs every Page's conversations with Facebook, then re-reads the database. */
  onRefresh: () => void;
  syncing: boolean;
  /** Every distinct tag on the loaded conversations, for the tag filter. */
  availableTags: CustomerTag[];
  tagFilters: string[];
  onTagFiltersChange: (tagIds: string[]) => void;
  onTogglePin: (conversation: InboxConversation) => void;
  onReadState: (conversation: InboxConversation, unread: boolean) => void;
  /** People writing in for the first time since the page loaded. */
  newArrivalCount: number;
  onDismissNewArrivals: () => void;
};


export function ConversationList({
  className,
  conversations,
  totalCount,
  unreadCount,
  importantCount,
  tab,
  onTabChange,
  query,
  onQueryChange,
  pages,
  pageFilter,
  onPageFilterChange,
  selectedId,
  onSelect,
  isUnread,
  isImportant,
  loading,
  onRefresh,
  syncing,
  availableTags,
  tagFilters,
  onTagFiltersChange,
  onTogglePin,
  onReadState,
  newArrivalCount,
  onDismissNewArrivals,
}: ConversationListProps) {
  const t = useTranslations("inbox.conversationList");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const listId = useId();
  const TABS: Array<{ id: InboxTab; label: string }> = [
    { id: "all", label: t("tabs.all") },
    { id: "unread", label: t("tabs.unread") },
    { id: "important", label: t("tabs.important") },
  ];
  const counts: Record<InboxTab, number> = { all: totalCount, unread: unreadCount, important: importantCount };
  const activePage = pageFilter ? pages.find((page) => page.id === pageFilter) : undefined;
  const showPageBadge = pages.length > 1;
  const hasFilters = query.trim().length > 0 || Boolean(pageFilter) || tagFilters.length > 0;
  const selectedIndex = conversations.findIndex((conversation) => conversation.threadId === selectedId);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    onTabChange(TABS[next].id);
    tabRefs.current[next]?.focus();
  }

  return (
    <section
      aria-label={t("ariaLabel")}
      className={`${ui.panel} h-full min-h-0 flex-col overflow-hidden ${className ?? ""}`}
    >
      {/* Search + Fanpage filter */}
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3">
        <label className={`${ui.inset} group flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full px-3.5 transition focus-within:border-app-primary/60 focus-within:ring-2 focus-within:ring-app-primary/15`}>
          <LuSearch className={`h-4 w-4 shrink-0 ${ui.textMuted}`} aria-hidden="true" />
          <span className="sr-only">{t("searchLabel")}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={t("searchPlaceholder")}
            className={`h-full min-w-0 flex-1 bg-transparent text-[13.5px]! leading-5! outline-none placeholder:text-[#8290A8] dark:placeholder:text-[#6B7A91] [&::-webkit-search-cancel-button]:hidden ${ui.textPrimary}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              title={t("clearSearch")}
              aria-label={t("clearSearch")}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition hover:bg-black/5 dark:hover:bg-white/10 ${ui.textMuted} ${ui.focusRing}`}
            >
              <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </label>

        <FilterMenu
          pages={pages}
          pageFilter={pageFilter}
          onPageFilterChange={onPageFilterChange}
          loading={loading || syncing}
          onRefresh={onRefresh}
        />
      </div>

      {(activePage || availableTags.length > 0) && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-3.5 pt-2.5">
          {availableTags.length > 0 && (
            <TagFilterDropdown
              tags={availableTags}
              selectedTagIds={tagFilters}
              onChange={onTagFiltersChange}
            />
          )}
          {activePage && (
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-full border border-[#1877F2]/25 bg-[#1877F2]/[0.07] py-0.5 pl-1 pr-1 text-[12px] font-medium text-[#1565D8] dark:border-[#1877F2]/35 dark:bg-[#1877F2]/10 dark:text-[#8DBBFF]">
            <PageAvatar page={activePage} className="h-[18px] w-[18px] text-[8px]" />
            <span className="truncate">{activePage.name}</span>
            <button
              type="button"
              onClick={() => onPageFilterChange(null)}
              title={t("clearPageFilter")}
              aria-label={t("clearPageFilter")}
              className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full transition hover:bg-[#1877F2]/15 ${ui.focusRing}`}
            >
              <LuX className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
          )}
        </div>
      )}

      {/* Tabs — Messenger pill style */}
      <div className={`mt-2 flex shrink-0 items-center border-b px-3 pb-2 ${ui.divider}`}>
        <div
          role="tablist"
          aria-label={t("filterTabsAriaLabel")}
          className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map((item, index) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[index] = node;
                }}
                type="button"
                role="tab"
                id={`${listId}-tab-${item.id}`}
                aria-selected={active}
                aria-controls={`${listId}-panel`}
                tabIndex={active ? 0 : -1}
                onClick={() => onTabChange(item.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`relative shrink-0 whitespace-nowrap rounded-full px-2.5 py-1.5 text-[12px]! leading-4! transition ${ui.focusRing} ${
                  active
                    ? "bg-[#1877F2]/12 font-semibold! text-[#1565D8] dark:bg-[#1877F2]/22 dark:text-[#8DBBFF]"
                    : `font-medium! ${ui.textSecondary} hover:bg-app-muted hover:text-app-ink`
                }`}
              >
                {item.label} ({counts[item.id]})
              </button>
            );
          })}
        </div>
        {(loading || syncing) && conversations.length > 0 && (
          <span className={`mb-3 flex shrink-0 items-center ${ui.textMuted}`} role="status" title={t("reloading")}>
            <LuRefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span className="sr-only">{t("reloading")}</span>
          </span>
        )}
      </div>

      {newArrivalCount > 0 && (
        <button
          type="button"
          onClick={onDismissNewArrivals}
          className={`flex shrink-0 items-center justify-center gap-2 border-b border-[#1877F2]/15 bg-[#1877F2]/[0.07] px-4 py-2 text-[12.5px] font-semibold text-[#1565D8] transition hover:bg-[#1877F2]/[0.12] dark:border-[#1877F2]/25 dark:bg-[#1877F2]/10 dark:text-[#8DBBFF] dark:hover:bg-[#1877F2]/15 ${ui.focusRing}`}
        >
          <span className="h-2 w-2 animate-pulse rounded-full bg-[#1877F2]" aria-hidden="true" />
          {t("newArrivals", { count: newArrivalCount })}
        </button>
      )}

      {/* List */}
      <div
        id={`${listId}-panel`}
        role="tabpanel"
        aria-labelledby={`${listId}-tab-${tab}`}
        aria-busy={loading}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 scrollbar-thin"
      >
        {loading && conversations.length === 0 ? (
          <ListSkeleton />
        ) : conversations.length === 0 ? (
          <EmptyState
            tab={tab}
            hasQuery={query.trim().length > 0}
            hasFilters={hasFilters}
            totalCount={totalCount}
            onClearFilters={() => {
              onQueryChange("");
              onPageFilterChange(null);
              onTagFiltersChange([]);
            }}
          />
        ) : (
          <ul className="flex flex-col">
            {conversations.map((conversation, index) => {
              const selected = conversation.threadId === selectedId;
              const hideDivider =
                selected || index === selectedIndex - 1 || index === conversations.length - 1;
              const pinned = Boolean(conversation.pinnedAt);
              return (
                <li key={conversation.threadId} className="group relative">
                  <ConversationItem
                    conversation={conversation}
                    selected={selected}
                    unread={isUnread(conversation)}
                    important={isImportant(conversation.threadId)}
                    showPageBadge={showPageBadge}
                    onSelect={onSelect}
                  />
                  {/* A sibling, not a child: a button inside the row button is
                      invalid and unreachable by keyboard. */}
                  <button
                    type="button"
                    onClick={() => onTogglePin(conversation)}
                    aria-pressed={pinned}
                    title={pinned ? t("unpin") : t("pinToTop")}
                    aria-label={pinned ? t("unpin") : t("pinToTop")}
                    className={`absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E9F3] bg-white opacity-0 shadow-sm transition group-hover:opacity-100 focus-visible:opacity-100 dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1D33] ${ui.focusRing} ${
                      pinned ? "text-[#F97316]" : `${ui.textMuted} hover:text-[#17243D] dark:hover:text-white`
                    }`}
                  >
                    <LuPin className={`h-3.5 w-3.5 ${pinned ? "fill-current" : ""}`} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onReadState(conversation, !isUnread(conversation))}
                    title={isUnread(conversation) ? t("markRead") : t("markUnread")}
                    aria-label={isUnread(conversation) ? t("markRead") : t("markUnread")}
                    className={`absolute right-10 top-2 flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E9F3] bg-white text-[#1877F2] shadow-sm transition hover:bg-blue-50 dark:border-slate-700 dark:bg-[#0F1D33] ${ui.focusRing}`}
                  >
                    {isUnread(conversation) ? <LuMailOpen className="h-3.5 w-3.5" /> : <LuMail className="h-3.5 w-3.5" />}
                  </button>
                  {!hideDivider && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-3 bottom-0 h-px bg-[#E8EDF5] dark:bg-[rgba(120,160,220,0.1)]"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Conversation row                                                    */
/* ------------------------------------------------------------------ */

function ConversationItem({
  conversation,
  selected,
  unread,
  important,
  showPageBadge,
  onSelect,
}: {
  conversation: InboxConversation;
  selected: boolean;
  unread: boolean;
  important: boolean;
  showPageBadge: boolean;
  onSelect: (conversationId: string) => void;
}) {
  const t = useTranslations("inbox.conversationList");
  const tTime = useTranslations("inbox.time");
  const latest = latestMessage(conversation);
  const customerName = conversation.customer.name || t("defaultCustomerName");
  const preview = latest
    ? `${latest.isFromPage ? t("youPrefix") : ""}${previewText(latest, t)}`
    : t("noMessages");
  const time = formatListTime(conversation.updatedTime, new Date(), tTime);

  return (
    <button
      type="button"
      data-conversation-id={conversation.threadId}
      onClick={() => onSelect(conversation.threadId)}
      aria-current={selected ? "true" : undefined}
      title={`${customerName} · ${conversation.page.name}`}
      className={`flex min-h-[76px] w-full items-center gap-3 rounded-xl border px-3 py-2 pr-20 text-left transition ${ui.focusRing} ${
        selected
          ? "border-[#1877F2]/55 bg-[#EEF5FF] shadow-[0_6px_18px_rgba(24,119,242,0.12)] dark:border-[#2F7FF0] dark:bg-[#0F1D35] dark:bg-[linear-gradient(90deg,rgba(24,119,242,0.34),rgba(24,119,242,0.16))] dark:shadow-[0_0_0_1px_rgba(47,127,240,0.35),0_8px_28px_rgba(24,119,242,0.30)]"
          : "border-transparent hover:bg-[#F4F7FC] dark:hover:bg-[#101F37]"
      }`}
    >
      <span className="relative shrink-0">
        <span
          className={`flex h-12 w-12 items-center justify-center rounded-full text-[15px] font-semibold ring-1 ${avatarTone(customerName)}`}
          aria-hidden="true"
        >
          {initials(customerName)}
        </span>
        {showPageBadge && (
          <span
            className="absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-white dark:ring-[#0B1628]"
            title={t("fanpagePrefix", { name: conversation.page.name })}
          >
            <PageAvatar page={conversation.page} className="h-[18px] w-[18px] text-[8px]" />
          </span>
        )}
      </span>

      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline gap-2">
          <span
            className={`min-w-0 flex-1 truncate text-[16px] leading-6 ${
              unread
                ? "font-bold text-[#0F1B33] dark:text-white"
                : "font-semibold text-[#17243D] dark:text-[#E1E8F3]"
            }`}
          >
            {customerName}
          </span>
          {conversation.pinnedAt && (
            <LuPin
              className="h-3.5 w-3.5 shrink-0 self-center fill-current text-[#F97316]"
              aria-label={t("pinned")}
              role="img"
            />
          )}
          {time && (
            <time
              dateTime={conversation.updatedTime}
              title={formatDateTime(conversation.updatedTime, tTime)}
              className={`shrink-0 text-[12.5px] tabular-nums ${
                unread ? "font-semibold text-[#1877F2] dark:text-[#6EA8FF]" : ui.textMuted
              }`}
            >
              {time}
            </time>
          )}
        </span>
        <span className="flex items-center gap-2">
          <span
            className={`min-w-0 flex-1 truncate text-[14px] leading-5 ${
              unread ? "font-medium text-[#2A3A55] dark:text-[#C9D5E6]" : ui.textSecondary
            }`}
          >
            {preview}
          </span>
          {important && (
            <LuStar
              className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400"
              aria-label={t("important")}
              role="img"
            />
          )}
          {unread && conversation.unreadCount > 0 && (
            <span className={ui.countBadge} aria-label={t("unreadCount", { count: conversation.unreadCount })}>
              {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
            </span>
          )}
        </span>
        {(conversation.customer.tags ?? []).length > 0 && (
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {(conversation.customer.tags ?? []).map((tag) => (
              <span
                key={tag.id}
                className="max-w-[140px] truncate rounded-full px-2 py-0.5 text-[10.5px] font-semibold leading-4 text-white"
                style={{ backgroundColor: tag.color }}
              >
                {tag.name}
              </span>
            ))}
          </span>
        )}
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Fanpage filter menu                                                 */
/* ------------------------------------------------------------------ */

function FilterMenu({
  pages,
  pageFilter,
  onPageFilterChange,
  loading,
  onRefresh,
}: {
  pages: FacebookPage[];
  pageFilter: string | null;
  onPageFilterChange: (pageId: string | null) => void;
  loading: boolean;
  onRefresh: () => void;
}) {
  const t = useTranslations("inbox.conversationList");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  function choose(pageId: string | null) {
    onPageFilterChange(pageId);
    setOpen(false);
    buttonRef.current?.focus();
  }

  const itemClass = `flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px]! leading-5! transition hover:bg-[#F1F5FB] dark:hover:bg-white/[0.06] ${ui.focusRing}`;

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={pageFilter ? t("filteringByPage") : t("filterByPage")}
        aria-label={t("filterByPage")}
        className={`relative flex h-9 w-9 items-center justify-center rounded-full border transition ${ui.focusRing} ${
          pageFilter || open
            ? "border-[#1877F2]/50 bg-[#EEF5FF] text-[#1877F2] dark:border-[#1877F2]/55 dark:bg-[#13274A] dark:text-[#8DBBFF]"
            : "border-app-border bg-app-muted/65 text-app-ink-muted hover:border-blue-300 hover:text-app-ink"
        }`}
      >
        <LuListFilter className="h-[18px] w-[18px]" aria-hidden="true" />
        {pageFilter && (
          <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#1877F2] ring-2 ring-[#EEF5FF] dark:ring-[#13274A]" aria-hidden="true" />
        )}
      </button>

      {open && (
        <AnchoredPopover anchorRef={rootRef} width={272} placement="bottom" align="end"
          id={menuId}
          role="menu"
          aria-label={t("filterByPage")}
          className="rounded-2xl border border-[#E3E9F3] bg-white p-1.5 shadow-[0_16px_40px_rgba(15,35,70,0.14)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1B2E] dark:shadow-[0_20px_44px_rgba(0,0,0,0.5)]"
        >
          <p className={`px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] ${ui.textMuted}`}>
            {t("fanpage")}
          </p>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!pageFilter}
            onClick={() => choose(null)}
            className={`${itemClass} ${ui.textPrimary}`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EEF3FB] text-[#52627A] dark:bg-[#16263F] dark:text-[#A3B1C6]">
              <LuLayers className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{t("allFanpages")}</span>
            {!pageFilter && <LuCheck className="h-4 w-4 shrink-0 text-[#1877F2]" aria-hidden="true" />}
          </button>

          <div className="max-h-64 overflow-y-auto [scrollbar-width:thin]">
            {pages.map((page) => {
              const active = page.id === pageFilter;
              return (
                <button
                  key={page.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => choose(page.id)}
                  title={page.name}
                  className={`${itemClass} ${ui.textPrimary}`}
                >
                  <PageAvatar page={page} className="h-7 w-7 text-[10px]" />
                  <span className={`min-w-0 flex-1 truncate ${active ? "font-semibold" : "font-medium"}`}>{page.name}</span>
                  {active && <LuCheck className="h-4 w-4 shrink-0 text-[#1877F2]" aria-hidden="true" />}
                </button>
              );
            })}
            {pages.length === 0 && (
              <p className={`px-2.5 py-2 text-[12.5px] ${ui.textMuted}`}>{t("noFanpages")}</p>
            )}
          </div>

          <div className={`my-1.5 border-t ${ui.divider}`} />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onRefresh();
              setOpen(false);
            }}
            disabled={loading}
            className={`${itemClass} ${ui.textSecondary} disabled:cursor-wait disabled:opacity-60`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center">
              <LuRefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            </span>
            <span className="font-medium">{loading ? t("reloadingEllipsis") : t("refreshList")}</span>
          </button>
        </AnchoredPopover>
      )}
    </div>
  );
}

function PageAvatar({ page, className }: { page: FacebookPage; className: string }) {
  return (
    <FacebookPageAvatar
      pageId={page.id}
      name={page.name}
      pictureUrl={page.pictureUrl}
      className={className}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Loading + empty states                                              */
/* ------------------------------------------------------------------ */

function ListSkeleton() {
  return (
    <ul className="flex flex-col" aria-hidden="true">
      {Array.from({ length: 5 }, (_, index) => (
        <li key={index} className="flex h-[76px] items-center gap-3 px-3">
          <span className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-[#E9EEF6] dark:bg-[#15253D]" />
          <span className="flex min-w-0 flex-1 flex-col gap-2.5">
            <span className="flex items-center justify-between gap-3">
              <span className="h-3.5 w-2/5 animate-pulse rounded-full bg-[#E9EEF6] dark:bg-[#15253D]" />
              <span className="h-3 w-9 animate-pulse rounded-full bg-[#EEF2F8] dark:bg-[#132139]" />
            </span>
            <span className="h-3 w-4/5 animate-pulse rounded-full bg-[#EEF2F8] dark:bg-[#132139]" />
          </span>
        </li>
      ))}
    </ul>
  );
}

function EmptyState({
  tab,
  hasQuery,
  hasFilters,
  totalCount,
  onClearFilters,
}: {
  tab: InboxTab;
  hasQuery: boolean;
  hasFilters: boolean;
  totalCount: number;
  onClearFilters: () => void;
}) {
  const t = useTranslations("inbox.conversationList");
  let title = t("empty.defaultTitle");
  let description = t("empty.defaultDescription");
  if (hasQuery) {
    title = t("empty.noResultsTitle");
    description = t("empty.noResultsDescription");
  } else if (tab === "unread") {
    title = t("empty.noUnreadTitle");
    description = t("empty.noUnreadDescription");
  } else if (tab === "important") {
    title = t("empty.noImportantTitle");
    description = t("empty.noImportantDescription");
  } else if (hasFilters && totalCount > 0) {
    title = t("empty.noPageResultsTitle");
    description = t("empty.noPageResultsDescription");
  }
  const Icon = hasQuery ? LuSearchX : LuMessagesSquare;

  return (
    <div className="flex h-full min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E3E9F3] bg-[#F4F7FC] text-[#8290A8] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#111F35] dark:text-[#B8C7DC]">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <p className={`mt-3 text-[14px] font-semibold ${ui.textPrimary}`}>{title}</p>
      <p className={`mt-1 max-w-[260px] text-[12.5px] leading-5 ${ui.textMuted}`}>{description}</p>
      {hasFilters ? (
        <button
          type="button"
          onClick={onClearFilters}
          className={`mt-4 rounded-lg border border-[#E3E9F3] px-3 py-1.5 text-[12.5px]! font-medium! leading-5! text-[#1877F2] transition hover:bg-[#F4F7FC] dark:border-[rgba(120,160,220,0.18)] dark:text-[#8DBBFF] dark:hover:bg-white/[0.05] ${ui.focusRing}`}
        >
          {t("clearFilters")}
        </button>
      ) : !hasQuery && totalCount === 0 ? (
        <Link
          href="/platforms/connections?platform=facebook&manage=facebook"
          className={`mt-4 inline-flex h-9 items-center rounded-xl bg-app-primary px-4 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover ${ui.focusRing}`}
        >
          Kết nối Fanpage →
        </Link>
      ) : null}
    </div>
  );
}
