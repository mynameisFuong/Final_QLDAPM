"use client";

import { notificationSource, SourceLabel, SourcePicker, type SourceFilter } from "@/app/components/notification-source";
import { openNotificationLink } from "@/lib/notification-navigation";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useNotifications, type AppNotification } from "@/context/NotificationsContext";
import { BellIcon, MessageIcon, UserPlusIcon } from "./icons";

/**
 * Icon per notification `type` — the only place a brand new notification
 * kind needs a visual, and it degrades to `BellIcon` if nobody adds one.
 */
const TYPE_ICONS: Record<string, typeof BellIcon> = {
  INBOX_MESSAGE: MessageIcon,
  ORG_JOIN_REQUEST: UserPlusIcon,
  ORG_INVITE: UserPlusIcon,
};

function formatRelativeTime(
  iso: string,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return t("justNow");
  if (minutes < 60) return t("minutesAgo", { minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("hoursAgo", { hours });
  const days = Math.round(hours / 24);
  return t("daysAgo", { days });
}

function NotificationRow({
  notification,
  onClick,
}: {
  notification: AppNotification;
  onClick: () => void;
}) {
  const t = useTranslations("channels.notificationBell");
  const Icon = TYPE_ICONS[notification.type] ?? BellIcon;
  const unread = !notification.readAt;

  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-[#F1F5FB] dark:hover:bg-white/5 ${unread ? "bg-[#F5F9FF] dark:bg-blue-500/[0.06]" : ""}`}
    >
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#EAF2FF] text-[#2563EB] dark:bg-blue-500/15 dark:text-blue-300">
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[12.5px] font-semibold text-[#263956] dark:text-slate-200">
            {notification.title}
          </span>
          {unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600" />}
        </span>
        {notification.body && (
          <span className="mt-0.5 block truncate text-[11.5px] text-[#64748B] dark:text-slate-400">
            {notification.body}
          </span>
        )}
        <span className="mt-0.5 block text-[10px] text-[#94A3B8]">
          <SourceLabel item={notification} /> · {formatRelativeTime(notification.createdAt, t)}
        </span>
      </span>
    </button>
  );
}

export function NotificationBell({ buttonClassName }: { buttonClassName?: string } = {}) {
  const t = useTranslations("channels.notificationBell");
  const router = useRouter();
  const allLabel = useTranslations("notifications")("allNotifications");
  const [source, setSource] = useState<SourceFilter>("all");
  const { unreadCount, notifications, loadingList, loadList, markRead, markAllRead } =
    useNotifications();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const visible = notifications.filter((n) => source === "all" || notificationSource(n) === source);

  function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next) void loadList(100);
  }

  function handleRowClick(notification: AppNotification) {
    if (!notification.readAt) void markRead(notification.id);
    setOpen(false);
    openNotificationLink(notification.link, href => router.push(href));
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        className={
          buttonClassName ??
          "relative flex h-9 w-9 items-center justify-center rounded-lg text-[#355071] transition hover:bg-[#F1F5FB] dark:text-slate-300 dark:hover:bg-white/5"
        }
        title={t("title")}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${t("title")}${unreadCount > 0 ? t("unreadSuffix", { count: unreadCount }) : ""}`}
      >
        <BellIcon className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full border-2 border-white bg-rose-500 px-0.5 text-[9px] font-bold leading-none text-white dark:border-[#111827]">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <AnchoredPopover anchorRef={containerRef} width={340} placement="bottom" align="end" role="dialog" aria-label="Thông báo" className="overflow-hidden rounded-2xl border border-[#E5EBF5] bg-white shadow-[0_18px_45px_rgba(15,23,42,0.14)] dark:border-slate-800 dark:bg-[#111827]">
          <div className="flex items-center justify-between border-b border-[#EDF1F7] px-3.5 py-2.5 dark:border-slate-800">
            <span className="text-[12.5px] font-bold text-[#17243D] dark:text-slate-100">{t("title")}</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="text-[11px] font-semibold text-[#2563EB] hover:underline"
              >
                {t("markAllRead")}
              </button>
            )}
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-app-border px-3.5 py-2">
            <SourcePicker value={source} onChange={setSource} />
            <button type="button" className="text-xs font-semibold text-app-primary-ink" onClick={() => {
              setOpen(false);
              router.push("/notifications");
            }}>{allLabel}</button>
          </div>
          <div className="max-h-[400px] overflow-y-auto">
            {loadingList && notifications.length === 0 ? (
              <p className="px-3.5 py-6 text-center text-[11.5px] text-[#8290A8]">{t("loading")}</p>
            ) : visible.length === 0 ? (
              <p className="px-3.5 py-6 text-center text-[11.5px] text-[#8290A8]">{t("empty")}</p>
            ) : (
              <div className="divide-y divide-[#EDF1F7] dark:divide-slate-800">
                {visible.map((notification) => (
                  <NotificationRow
                    key={notification.id}
                    notification={notification}
                    onClick={() => void handleRowClick(notification)}
                  />
                ))}
              </div>
            )}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}
