"use client";

import { notificationSource, SourceLabel, SourcePicker, type SourceFilter } from "@/app/components/notification-source";
import { openNotificationLink } from "@/lib/notification-navigation";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { LuBell, LuCheckCheck, LuInbox, LuMessageCircle, LuUserPlus } from "react-icons/lu";
import { HubPageShell, buttonClass } from "@/app/components/ui-primitives";
import { useNotifications, type AppNotification } from "@/context/NotificationsContext";

function relativeTime(value: string, t: ReturnType<typeof useTranslations>) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return t("justNow");
  if (seconds < 3600) return t("minutesAgo", { count: Math.floor(seconds / 60) });
  if (seconds < 86400) return t("hoursAgo", { count: Math.floor(seconds / 3600) });
  return t("daysAgo", { count: Math.floor(seconds / 86400) });
}

function NotificationIcon({ type }: { type: string }) {
  const Icon = type === "INBOX_MESSAGE" ? LuMessageCircle : type.startsWith("ORG_") ? LuUserPlus : LuBell;
  return <Icon className="h-5 w-5" aria-hidden="true" />;
}

type MessageChannel = "zalo" | "facebook";

type FeedItem =
  | { kind: "notification"; notification: AppNotification }
  | {
      kind: "message-group";
      channel: MessageChannel;
      notifications: AppNotification[];
      latest: AppNotification;
    };

function messageChannel(notification: AppNotification): MessageChannel | null {
  if (notification.type !== "INBOX_MESSAGE") return null;
  const source = notificationSource(notification);
  return source === "zalo" || source === "facebook" ? source : null;
}

function buildFeed(notifications: AppNotification[]): FeedItem[] {
  const sorted = [...notifications].sort(
    (left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime(),
  );
  const grouped = new Map<MessageChannel, AppNotification[]>();
  for (const notification of sorted) {
    const channel = messageChannel(notification);
    if (channel) grouped.set(channel, [...(grouped.get(channel) ?? []), notification]);
  }

  const emitted = new Set<MessageChannel>();
  return sorted.flatMap((notification): FeedItem[] => {
    const channel = messageChannel(notification);
    if (!channel) return [{ kind: "notification", notification }];
    if (emitted.has(channel)) return [];
    emitted.add(channel);
    return [{
      kind: "message-group",
      channel,
      notifications: grouped.get(channel) ?? [notification],
      latest: notification,
    }];
  });
}

export default function NotificationsPage() {
  const t = useTranslations("notifications");
  const router = useRouter();
  const [source, setSource] = useState<SourceFilter>("all");
  const { unreadCount, conversationCounts, notifications, loadingList, loadList, markRead, markAllRead } = useNotifications();
  const [filter, setFilter] = useState<"all" | "unread">("all");

  useEffect(() => {
    void loadList(100);
  }, [loadList]);

  const feed = useMemo(
    () => buildFeed(notifications.filter((n) => source === "all" || notificationSource(n) === source)),
    [notifications, source],
  );
  const visibleFeed = useMemo(() => {
    if (filter === "all") return feed;
    return feed.filter((item) =>
      item.kind === "message-group"
        ? item.notifications.some((n) => !n.readAt)
        : !item.notification.readAt,
    );
  }, [feed, filter]);

  function openNotification(notification: AppNotification) {
    if (!notification.readAt) void markRead(notification.id);
    openNotificationLink(notification.link, (href) => router.push(href));
  }

  function openMessageGroup(item: Extract<FeedItem, { kind: "message-group" }>) {
    void Promise.all(
      item.notifications.filter((notification) => !notification.readAt).map((notification) => markRead(notification.id)),
    );
    openNotificationLink(item.latest.link, (href) => router.push(href));
  }

  return (
    <HubPageShell
      activeItem="notifications"
      title={t("title")}
      description={t("subtitle")}
      icon={LuBell}
      maxWidth="max-w-[1040px]"
      actions={
        unreadCount > 0 ? (
          <button
            type="button"
            onClick={() => void markAllRead()}
            className={buttonClass("secondary", "md")}
          >
            <LuCheckCheck className="h-4 w-4" aria-hidden="true" />
            {t("markAllRead")}
          </button>
        ) : undefined
      }
    >
      <section className="overflow-hidden rounded-2xl border border-app-border bg-app-surface shadow-[0_2px_12px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-app-border px-5 py-3.5 sm:px-6">
          <div role="tablist" aria-label="Lọc thông báo" className="inline-flex items-center gap-1 rounded-xl border border-app-border bg-app-canvas p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={filter === "all"}
              onClick={() => setFilter("all")}
              className={`rounded-[10px] px-3 py-1.5 text-xs font-semibold transition ${
                filter === "all" ? "bg-app-surface text-app-ink shadow-sm" : "text-app-ink-muted hover:text-app-ink"
              }`}
            >
              {t("allNotifications")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "unread"}
              onClick={() => setFilter("unread")}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold transition ${
                filter === "unread" ? "bg-app-surface text-app-ink shadow-sm" : "text-app-ink-muted hover:text-app-ink"
              }`}
            >
              Chưa đọc
              {unreadCount > 0 && (
                <span className="rounded-full bg-app-primary px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>
          </div>
          <SourcePicker value={source} onChange={setSource} />
          <span className="rounded-full bg-app-muted px-2.5 py-1 text-xs font-medium text-app-ink-muted">
            {t("unreadCount", { count: unreadCount })}
          </span>
        </div>

        {loadingList && notifications.length === 0 ? (
          <div className="flex min-h-56 items-center justify-center text-sm text-app-ink-muted">
            {t("loading")}
          </div>
        ) : visibleFeed.length === 0 ? (
          <div className="flex min-h-60 flex-col items-center justify-center px-5 py-10 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-app-muted text-app-ink-muted">
              <LuInbox className="h-6 w-6" aria-hidden="true" />
            </span>
            <p className="mt-3 text-sm font-semibold text-app-ink">
              {filter === "unread" ? "Không có thông báo chưa đọc" : t("emptyTitle")}
            </p>
            <p className="mt-1 text-xs text-app-ink-muted">
              {filter === "unread" ? "Bạn đã xem hết mọi thông báo mới." : t("emptySubtitle")}
            </p>
            {filter === "unread" && (
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={buttonClass("secondary", "sm", "mt-4")}
              >
                Xem tất cả thông báo
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-app-border">
            {visibleFeed.map((item) => {
              if (item.kind === "message-group") {
                const channelName = item.channel === "zalo" ? t("channelZalo") : t("channelFacebook");
                const unread = item.notifications.some((notification) => !notification.readAt);
                return (
                  <li key={`messages-${item.channel}`}>
                    <button
                      type="button"
                      onClick={() => void openMessageGroup(item)}
                      className={`flex w-full items-start gap-4 px-5 py-4 text-left transition hover:bg-app-muted/60 sm:px-6 ${
                        unread ? "bg-app-primary-soft/50" : ""
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          unread ? "bg-app-primary-soft text-app-primary-ink" : "bg-app-muted text-app-ink-muted"
                        }`}
                      >
                        <LuMessageCircle className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <strong className="truncate text-sm text-app-ink">
                            {t("messageGroupTitle", { count: conversationCounts[item.channel], channel: channelName })}
                          </strong>
                          {unread && <span className="h-2 w-2 shrink-0 rounded-full bg-app-primary" />}
                        </span>
                        <span className="mt-1 block truncate text-sm leading-5 text-app-ink-muted">
                          {item.latest.body
                            ? t("messageGroupLatestWithBody", { title: item.latest.title, body: item.latest.body })
                            : t("messageGroupLatest", { title: item.latest.title })}
                        </span>
                        <span className="mt-1.5 block text-xs text-app-ink-muted">
                          {relativeTime(item.latest.createdAt, t)}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              }

              const notification = item.notification;
              return (
                <li key={notification.id}>
                  <button
                    type="button"
                    onClick={() => void openNotification(notification)}
                    className={`flex w-full items-start gap-4 px-5 py-4 text-left transition hover:bg-app-muted/60 sm:px-6 ${
                      notification.readAt ? "" : "bg-app-primary-soft/50"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        notification.readAt
                          ? "bg-app-muted text-app-ink-muted"
                          : "bg-app-primary-soft text-app-primary-ink"
                      }`}
                    >
                      <NotificationIcon type={notification.type} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <SourceLabel item={notification} />
                        <strong className="truncate text-sm text-app-ink">{notification.title}</strong>
                        {!notification.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-app-primary" />}
                      </span>
                      {notification.body && (
                        <span className="mt-1 block text-sm leading-5 text-app-ink-muted">
                          {notification.body}
                        </span>
                      )}
                      <span className="mt-1.5 block text-xs text-app-ink-muted">
                        {relativeTime(notification.createdAt, t)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </HubPageShell>
  );
}
