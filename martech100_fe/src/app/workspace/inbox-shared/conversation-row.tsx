"use client";

import { useState, type ReactNode } from "react";
import { LuMail, LuMailOpen, LuPin, LuStar, LuUsers } from "react-icons/lu";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import {
  avatarTone,
  CHANNEL_BADGE_STYLES,
  formatDateTime,
  formatListTime,
  inboxUi,
  initials,
  type TimeLabelFn,
} from "./inbox-tokens";
import type { UnifiedInboxSource, UnifiedTag } from "./unified-inbox-types";

export type ConversationRowProps = {
  id: string;
  source?: UnifiedInboxSource;
  showChannelBadge?: boolean;
  avatar?: ReactNode;
  contactName: string;
  avatarUrl?: string | null;
  accountLabel?: string | null;
  accountStatus?: string | null;
  showAccountBadge?: boolean;
  isGroup?: boolean;
  previewText: string;
  lastMessageIsFromSelf?: boolean;
  youPrefix?: string;
  timestamp?: string | null;
  unreadCount: number;
  pinned: boolean;
  important: boolean;
  selected: boolean;
  hideDivider?: boolean;
  tags?: UnifiedTag[];
  timeLabelFn?: TimeLabelFn;
  onSelect: () => void;
  onTogglePin?: () => void;
  onToggleRead?: (markUnread: boolean) => void;
  labels?: {
    groupBadge?: string;
    pinned?: string;
    pinToTop?: string;
    unpin?: string;
    markRead?: string;
    markUnread?: string;
    important?: string;
    offlineBadge?: string;
  };
};

export function ConversationAvatar({
  name,
  avatarUrl,
  source,
  showChannelBadge = false,
  size = "md",
}: {
  name: string;
  avatarUrl?: string | null;
  source?: UnifiedInboxSource;
  showChannelBadge?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const sizeClass =
    size === "sm"
      ? "h-9 w-9 text-[12.5px]"
      : size === "lg"
        ? "h-12 w-12 text-[15px]"
        : "h-11 w-11 text-[13.5px]";

  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(avatarUrl && failedSrc !== avatarUrl);

  return (
    <span className="relative inline-flex shrink-0">
      {showImage && avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(avatarUrl)}
          className={`${sizeClass} rounded-full border border-[#E3E9F3] object-cover dark:border-[rgba(120,160,220,0.2)]`}
        />
      ) : (
        <span
          className={`flex ${sizeClass} items-center justify-center rounded-full font-semibold ring-1 ${avatarTone(name)}`}
          aria-hidden="true"
        >
          {initials(name)}
        </span>
      )}
      {showChannelBadge && source && (
        <span
          className="absolute -bottom-0.5 -right-0.5 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white p-[2px] shadow-sm ring-1 ring-[#E3E9F3] dark:bg-[#0B1628] dark:ring-[rgba(120,160,220,0.3)]"
          title={CHANNEL_BADGE_STYLES[source].label}
        >
          <PlatformIcon
            icon={source === "FACEBOOK" ? "facebook" : "zalo"}
            className="h-3.5 w-3.5"
          />
        </span>
      )}
    </span>
  );
}

/**
 * Standardized conversation list row with optional channel badge, tag chips,
 * offline account indicator, and accessible sibling hover actions for
 * read/unread & pin/unpin.
 */
export function ConversationRow({
  id,
  avatar,
  source,
  showChannelBadge = false,
  contactName,
  avatarUrl,
  accountLabel,
  accountStatus,
  showAccountBadge = true,
  isGroup = false,
  previewText,
  lastMessageIsFromSelf = false,
  youPrefix = "Bạn: ",
  timestamp,
  unreadCount,
  pinned,
  important,
  selected,
  hideDivider = false,
  tags = [],
  timeLabelFn,
  onSelect,
  onTogglePin,
  onToggleRead,
  labels,
}: ConversationRowProps) {
  const unread = unreadCount > 0;
  const offline =
    source === "ZALO" &&
    Boolean(accountStatus) &&
    accountStatus !== "connected" &&
    accountStatus !== "reconnecting";

  return (
    <li className="group relative" data-conversation-id={id}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        className={`relative flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition ${inboxUi.focusRing} ${
          selected
            ? "bg-[#1877F2]/[0.09] dark:bg-[#1877F2]/[0.16]"
            : "hover:bg-[#F3F7FD] dark:hover:bg-white/[0.04]"
        }`}
      >
        {avatar ?? <ConversationAvatar
          name={contactName}
          avatarUrl={avatarUrl}
          source={source}
          showChannelBadge={showChannelBadge}
        />}

        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={`truncate text-[14px] leading-5 ${
                  unread
                    ? `font-bold ${inboxUi.textPrimary}`
                    : `font-semibold ${inboxUi.textPrimary}`
                }`}
              >
                {contactName}
              </span>
              {important && (
                <LuStar
                  className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400"
                  aria-label={labels?.important ?? "Quan trọng"}
                />
              )}
            </span>
            <span
              className={`shrink-0 text-[11.5px] tabular-nums transition group-hover:opacity-0 ${
                unread ? "font-semibold text-[#1877F2] dark:text-[#6EA8FF]" : inboxUi.textMuted
              }`}
              title={formatDateTime(timestamp, timeLabelFn)}
            >
              {formatListTime(timestamp, new Date(), timeLabelFn)}
            </span>
          </span>

          <span className="mt-0.5 flex items-center justify-between gap-2">
            <span
              className={`min-w-0 flex-1 truncate text-[13px] leading-5 ${
                unread
                  ? `font-medium ${inboxUi.textPrimary}`
                  : inboxUi.textSecondary
              }`}
            >
              {lastMessageIsFromSelf && previewText ? (
                <span className={inboxUi.textMuted}>{youPrefix}</span>
              ) : null}
              {previewText}
            </span>
            {unread && (
              <span className={inboxUi.countBadge}>
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </span>

          {(showAccountBadge || isGroup || offline || tags.length > 0 || pinned) && (
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {showAccountBadge && accountLabel && (
                <span
                  className={`inline-flex max-w-[140px] items-center gap-1 truncate rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                    source
                      ? CHANNEL_BADGE_STYLES[source].pill
                      : "border-[#E3E9F3] bg-[#F4F7FC] text-[#52627A] dark:border-[rgba(120,160,220,0.16)] dark:bg-white/[0.04] dark:text-[#A3B1C6]"
                  }`}
                >
                  <span className="truncate">{accountLabel}</span>
                </span>
              )}
              {isGroup && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF3FB] px-1.5 py-0.5 text-[10.5px] font-medium text-[#52627A] dark:bg-white/[0.07] dark:text-[#A3B1C6]">
                  <LuUsers className="h-2.5 w-2.5" aria-hidden="true" />
                  {labels?.groupBadge ?? "Nhóm"}
                </span>
              )}
              {offline && (
                <span className="inline-flex items-center rounded-full border border-amber-300/60 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-300">
                  {labels?.offlineBadge ?? "Mất kết nối"}
                </span>
              )}
              {tags.slice(0, 2).map((tag) => (
                <span
                  key={tag.id}
                  className="inline-flex max-w-[100px] items-center gap-1 truncate rounded-full px-2 py-0.5 text-[10.5px] font-semibold text-white"
                  style={{ backgroundColor: tag.color }}
                >
                  <span className="truncate">{tag.name}</span>
                </span>
              ))}
              {tags.length > 2 && (
                <span className={`text-[10.5px] font-medium ${inboxUi.textMuted}`}>
                  +{tags.length - 2}
                </span>
              )}
              {pinned && (
                <LuPin
                  className="ml-auto h-3 w-3 shrink-0 text-amber-500 group-hover:opacity-0"
                  aria-label={labels?.pinned ?? "Đã ghim"}
                />
              )}
            </span>
          )}
        </span>

        {!hideDivider && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-3 bottom-0 h-px bg-[#EDF1F7] dark:bg-[rgba(120,160,220,0.08)]"
          />
        )}
      </button>

      {/* Sibling action buttons — never nested inside the row button */}
      {(onToggleRead || onTogglePin) && (
        <div className="pointer-events-none absolute right-2 top-2.5 flex items-center gap-1 opacity-0 transition focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
          {onToggleRead && (
            <button
              type="button"
              onClick={() => onToggleRead(!unread)}
              title={unread ? (labels?.markRead ?? "Đánh dấu đã đọc") : (labels?.markUnread ?? "Đánh dấu chưa đọc")}
              aria-label={unread ? (labels?.markRead ?? "Đánh dấu đã đọc") : (labels?.markUnread ?? "Đánh dấu chưa đọc")}
              className={`pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border border-[#E3E9F3] bg-white text-[#52627A] shadow-sm transition hover:border-[#1877F2]/40 hover:text-[#1877F2] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:text-[#7FB2FF] ${inboxUi.focusRing}`}
            >
              {unread ? <LuMailOpen className="h-3.5 w-3.5" /> : <LuMail className="h-3.5 w-3.5" />}
            </button>
          )}
          {onTogglePin && (
            <button
              type="button"
              onClick={onTogglePin}
              aria-pressed={pinned}
              title={pinned ? (labels?.unpin ?? "Bỏ ghim hội thoại") : (labels?.pinToTop ?? "Ghim hội thoại lên đầu")}
              aria-label={pinned ? (labels?.unpin ?? "Bỏ ghim hội thoại") : (labels?.pinToTop ?? "Ghim hội thoại lên đầu")}
              className={`pointer-events-auto flex h-7 w-7 items-center justify-center rounded-lg border shadow-sm transition ${inboxUi.focusRing} ${
                pinned
                  ? "border-amber-300 bg-amber-50 text-amber-600 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300"
                  : "border-[#E3E9F3] bg-white text-[#52627A] hover:border-[#1877F2]/40 hover:text-[#1877F2] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:text-[#7FB2FF]"
              }`}
            >
              <LuPin className={`h-3.5 w-3.5 ${pinned ? "fill-current" : ""}`} />
            </button>
          )}
        </div>
      )}
    </li>
  );
}
