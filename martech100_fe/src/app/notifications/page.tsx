"use client";

import { openNotificationLink } from "@/lib/notification-navigation";

import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { LuBell, LuCheckCheck, LuInbox, LuMessageCircle, LuUserPlus } from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { useNotifications, type AppNotification } from "@/context/NotificationsContext";

function relativeTime(value: string, t: ReturnType<typeof useTranslations>) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return t("justNow");
  if (seconds < 3600) return t("minutesAgo", { count: Math.floor(seconds / 60) });
  if (seconds < 86400) return t("hoursAgo", { count: Math.floor(seconds / 3600) });
  return t("daysAgo", { count: Math.floor(seconds / 86400) });
}

function NotificationIcon({ type }: { type: string }) {
  const Icon = type === "INBOX_MESSAGE" ? LuMessageCircle : type === "ORG_INVITE" ? LuUserPlus : LuBell;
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
  const platform = String(notification.data?.platform ?? "").toLowerCase();
  const link = notification.link?.toLowerCase() ?? "";
  if (platform.includes("zalo") || link.includes("/zalo")) return "zalo";
  if (platform.includes("facebook") || link.includes("/facebook") || link.includes("/inbox")) return "facebook";
  return null;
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
  const { unreadCount, conversationCounts, notifications, loadingList, loadList, markRead, markAllRead } = useNotifications();

  useEffect(() => {
    void loadList(100);
  }, [loadList]);

  const feed = useMemo(() => buildFeed(notifications), [notifications]);

  function openNotification(notification: AppNotification) {
    if (!notification.readAt) void markRead(notification.id);
    openNotificationLink(notification.link, href => router.push(href));
  }

  function openMessageGroup(item: Extract<FeedItem, { kind: "message-group" }>) {
    void Promise.all(
      item.notifications.filter((notification) => !notification.readAt).map((notification) => markRead(notification.id)),
    );
    openNotificationLink(item.latest.link, href => router.push(href));
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F8FAFC] text-[#17243D] dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(59,130,246,.08),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.045),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="notifications" />
        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[980px]">
            <header className="mb-7 flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-sm dark:border-blue-400/25 dark:bg-blue-500/10 dark:text-blue-300"><LuBell className="h-5 w-5" /></span>
                  <h1 className="text-[28px] font-bold tracking-[-0.035em] text-[#17243D] dark:text-white sm:text-[34px]">{t("title")}</h1>
                </div>
                <p className="mt-3 text-sm text-[#5B6B82] dark:text-slate-400">{t("subtitle")}</p>
              </div>
              {unreadCount > 0 && (
                <button type="button" onClick={() => void markAllRead()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 text-sm font-semibold text-blue-700 shadow-sm transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-400/25 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:bg-blue-500/20">
                  <LuCheckCheck className="h-4 w-4" /> {t("markAllRead")}
                </button>
              )}
            </header>

            <section className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white/90 shadow-[0_12px_36px_rgba(15,23,42,.06)] backdrop-blur-xl dark:border-sky-300/10 dark:bg-[#091426]/80 dark:shadow-[0_18px_50px_rgba(0,0,0,.18)]">
              <div className="flex items-center justify-between border-b border-[#E8EDF5] px-5 py-4 dark:border-white/[0.07] sm:px-6">
                <h2 className="font-semibold text-[#17243D] dark:text-white">{t("allNotifications")}</h2>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs text-[#64748B] dark:bg-white/[0.06] dark:text-slate-400">{t("unreadCount", { count: unreadCount })}</span>
              </div>
              {loadingList && notifications.length === 0 ? (
                <div className="flex min-h-56 items-center justify-center text-sm text-[#64748B] dark:text-slate-500">{t("loading")}</div>
              ) : notifications.length === 0 ? (
                <div className="flex min-h-64 flex-col items-center justify-center px-5 text-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-white/[0.05]"><LuInbox className="h-6 w-6" /></span>
                  <p className="mt-4 font-semibold text-[#263750] dark:text-slate-200">{t("emptyTitle")}</p>
                  <p className="mt-1 text-sm text-[#64748B] dark:text-slate-500">{t("emptySubtitle")}</p>
                </div>
              ) : (
                <ul className="divide-y divide-[#E8EDF5] dark:divide-white/[0.06]">
                  {feed.map((item) => {
                    if (item.kind === "message-group") {
                      const channelName = item.channel === "zalo" ? t("channelZalo") : t("channelFacebook");
                      const unread = item.notifications.some((notification) => !notification.readAt);
                      return (
                        <li key={`messages-${item.channel}`}>
                          <button type="button" onClick={() => void openMessageGroup(item)} className={`flex w-full items-start gap-4 px-5 py-4 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.04] sm:px-6 ${unread ? "bg-blue-50/70 dark:bg-blue-500/[0.06]" : ""}`}>
                            <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${unread ? "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300" : "bg-slate-100 text-slate-500 dark:bg-white/[0.05] dark:text-slate-400"}`}><LuMessageCircle className="h-5 w-5" /></span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2"><strong className="truncate text-sm text-[#17243D] dark:text-slate-100">{t("messageGroupTitle", { count: conversationCounts[item.channel], channel: channelName })}</strong>{unread && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500 dark:bg-blue-400" />}</span>
                              <span className="mt-1 block truncate text-sm leading-5 text-[#52627A] dark:text-slate-400">
                                {item.latest.body
                                  ? t("messageGroupLatestWithBody", { title: item.latest.title, body: item.latest.body })
                                  : t("messageGroupLatest", { title: item.latest.title })}
                              </span>
                              <span className="mt-2 block text-xs text-[#7B8AA0] dark:text-slate-600">{relativeTime(item.latest.createdAt, t)}</span>
                            </span>
                          </button>
                        </li>
                      );
                    }

                    const notification = item.notification;
                    return (
                      <li key={notification.id}>
                        <button type="button" onClick={() => void openNotification(notification)} className={`flex w-full items-start gap-4 px-5 py-4 text-left transition hover:bg-slate-50 dark:hover:bg-white/[0.04] sm:px-6 ${notification.readAt ? "" : "bg-blue-50/70 dark:bg-blue-500/[0.06]"}`}>
                          <span className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${notification.readAt ? "bg-slate-100 text-slate-500 dark:bg-white/[0.05] dark:text-slate-400" : "bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"}`}><NotificationIcon type={notification.type} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2"><strong className="truncate text-sm text-[#17243D] dark:text-slate-100">{notification.title}</strong>{!notification.readAt && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500 dark:bg-blue-400" />}</span>
                            {notification.body && <span className="mt-1 block text-sm leading-5 text-[#52627A] dark:text-slate-400">{notification.body}</span>}
                            <span className="mt-2 block text-xs text-[#7B8AA0] dark:text-slate-600">{relativeTime(notification.createdAt, t)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
