"use client";

import { useId, useRef, type KeyboardEvent, type Ref, type UIEventHandler, type ReactNode } from "react";
import { LuRefreshCw, LuSearch, LuX } from "react-icons/lu";
import { inboxUi } from "./inbox-tokens";

export type InboxFilterTab<T extends string = string> = {
  id: T;
  label: string;
  count?: number | string;
};

export type ConversationListShellProps<TTab extends string = string> = {
  className?: string;
  ariaLabel?: string;
  searchRef?: Ref<HTMLInputElement>;
  scrollRef?: Ref<HTMLDivElement>;
  onScroll?: UIEventHandler<HTMLDivElement>;
  query: string;
  onQueryChange: (value: string) => void;
  searchPlaceholder?: string;
  searchLabel?: string;
  clearSearchLabel?: string;
  /** Optional controls beside the search input (filter popover, sync, new group...). */
  searchAction?: ReactNode;
  /** Optional filter strip below search (channel pills, tag dropdown, account chips). */
  toolbar?: ReactNode;
  tabs?: InboxFilterTab<TTab>[];
  activeTab?: TTab;
  onTabChange?: (tab: TTab) => void;
  tabsAriaLabel?: string;
  /** Shows a subtle spinner beside tabs while refreshing in the background. */
  busy?: boolean;
  busyLabel?: string;
  /** Optional banner between tabs and list (e.g. new arrivals notice). */
  banner?: ReactNode;
  loading?: boolean;
  isEmpty?: boolean;
  emptyState?: ReactNode;
  skeleton?: ReactNode;
  children?: ReactNode;
  /** Optional footer inside the scroll region (e.g. "Tải thêm hội thoại"). */
  footer?: ReactNode;
};

export function ConversationListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-1.5 p-1" aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-start gap-3 rounded-xl px-3 py-3">
          <span className="h-11 w-11 shrink-0 animate-pulse rounded-full bg-[#E6ECF6] dark:bg-white/10" />
          <div className="min-w-0 flex-1 space-y-2 pt-0.5">
            <div className="flex items-center justify-between gap-3">
              <span className="h-3.5 w-32 animate-pulse rounded bg-[#E6ECF6] dark:bg-white/10" />
              <span className="h-3 w-10 animate-pulse rounded bg-[#E6ECF6] dark:bg-white/10" />
            </div>
            <span className="block h-3 w-4/5 animate-pulse rounded bg-[#E6ECF6] dark:bg-white/10" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Standardized Column 1 container (search bar + optional filter toolbar +
 * accessible tablist + scrollable list surface). Used by Omnichannel, Facebook,
 * and Zalo inboxes so the left rail looks and behaves identically everywhere.
 */
export function ConversationListShell<TTab extends string = string>({
  className = "",
  ariaLabel = "Danh sách hội thoại",
  searchRef,
  scrollRef,
  onScroll,
  query,
  onQueryChange,
  searchPlaceholder = "Tìm kiếm hội thoại...",
  searchLabel = "Tìm kiếm hội thoại",
  clearSearchLabel = "Xóa từ khóa",
  searchAction,
  toolbar,
  tabs,
  activeTab,
  onTabChange,
  tabsAriaLabel = "Lọc hội thoại",
  busy = false,
  busyLabel = "Đang tải lại",
  banner,
  loading = false,
  isEmpty = false,
  emptyState,
  skeleton,
  children,
  footer,
}: ConversationListShellProps<TTab>) {
  const listId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!tabs || !onTabChange) return;
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = (index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
    onTabChange(tabs[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <section
      aria-label={ariaLabel}
      className={`${inboxUi.panel} h-full min-h-0 flex-col overflow-hidden ${className}`}
    >
      {/* Search + right actions */}
      <div className="flex shrink-0 items-center gap-2.5 px-3.5 pt-3.5">
        <label
          className={`${inboxUi.inset} group flex h-[42px] min-w-0 flex-1 items-center gap-2.5 rounded-xl px-3.5 transition focus-within:border-[#1877F2]/60 focus-within:ring-2 focus-within:ring-[#1877F2]/15 dark:focus-within:border-[#1877F2]/60`}
        >
          <LuSearch className={`h-[18px] w-[18px] shrink-0 ${inboxUi.textMuted}`} aria-hidden="true" />
          <span className="sr-only">{searchLabel}</span>
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={searchPlaceholder}
            className={`h-full min-w-0 flex-1 bg-transparent text-[14px]! leading-5! outline-none placeholder:text-[#8290A8] dark:placeholder:text-[#6B7A91] [&::-webkit-search-cancel-button]:hidden ${inboxUi.textPrimary}`}
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              title={clearSearchLabel}
              aria-label={clearSearchLabel}
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition hover:bg-black/5 dark:hover:bg-white/10 ${inboxUi.textMuted} ${inboxUi.focusRing}`}
            >
              <LuX className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </label>
        {searchAction}
      </div>

      {toolbar && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 px-3.5 pt-2.5">
          {toolbar}
        </div>
      )}

      {tabs && tabs.length > 0 && onTabChange && (
        <div
          className={`mt-2 flex shrink-0 items-end border-b ${
            tabs.length >= 4 ? "px-2" : "px-3.5"
          } ${inboxUi.divider}`}
        >
          <div
            role="tablist"
            aria-label={tabsAriaLabel}
            className={`flex min-w-0 flex-1 items-end overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
              tabs.length >= 4 ? "gap-0.5" : "sm:gap-1"
            }`}
          >
            {tabs.map((item, index) => {
              const active = activeTab === item.id;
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
                  className={`relative shrink-0 whitespace-nowrap rounded-t-lg pb-2.5 pt-2 leading-5! transition ${
                    tabs.length >= 4
                      ? "px-1.5 text-[12px]!"
                      : "px-2.5 text-[13.5px]! sm:px-3"
                  } ${inboxUi.focusRing} ${
                    active
                      ? "bg-[#1877F2]/[0.08] font-semibold! text-[#17243D] after:absolute after:inset-x-0 after:bottom-0 after:h-[2px] after:rounded-full after:bg-[#1877F2] dark:bg-[#1877F2]/[0.14] dark:text-white"
                      : `font-medium! ${inboxUi.textSecondary} hover:bg-black/[0.03] hover:text-[#17243D] dark:hover:bg-white/[0.04] dark:hover:text-[#E6EDF7]`
                  }`}
                >
                  {item.count !== undefined ? `${item.label} (${item.count})` : item.label}
                </button>
              );
            })}
          </div>
          {busy && !isEmpty && (
            <span className={`mb-3 flex shrink-0 items-center ${inboxUi.textMuted}`} role="status" title={busyLabel}>
              <LuRefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span className="sr-only">{busyLabel}</span>
            </span>
          )}
        </div>
      )}

      {banner}

      <div
        ref={scrollRef}
        onScroll={onScroll}
        id={`${listId}-panel`}
        role={tabs?.length ? "tabpanel" : undefined}
        aria-labelledby={tabs?.length && activeTab ? `${listId}-tab-${activeTab}` : undefined}
        aria-busy={loading}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2 scrollbar-thin"
      >
        {loading && isEmpty ? (
          skeleton ?? <ConversationListSkeleton />
        ) : isEmpty ? (
          emptyState
        ) : (
          <>
            {children}
            {footer}
          </>
        )}
      </div>
    </section>
  );
}
