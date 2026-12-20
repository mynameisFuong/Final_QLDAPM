"use client";

import type { ReactNode } from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAuth } from "@/context/AuthContext";
import { useVisibilityAwarePolling } from "@/app/components/use-visibility-aware-polling";
import { apiFetch } from "@/lib/api-client";

export type AppNotification = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
};

type NotificationsContextValue = {
  unreadCount: number;
  conversationCounts: { zalo: number; facebook: number };
  notifications: AppNotification[];
  loadingList: boolean;
  /** Fetches the recent-notifications list — call when the panel opens. */
  loadList: (limit?: number) => Promise<void>;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  refreshUnreadCount: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error("useNotifications phải được dùng bên trong NotificationsProvider.");
  }
  return context;
}

const POLL_INTERVAL_MS = 15_000;
const BACKGROUND_POLL_INTERVAL_MS = 60_000;

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [conversationCounts, setConversationCounts] = useState({ zalo: 0, facebook: 0 });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadingList, setLoadingList] = useState(false);

  const refreshUnreadCount = useCallback(async () => {
    if (!isAuthenticated) return;
    const [unread, conversations] = await Promise.allSettled([
      apiFetch<{ count?: number }>("notifications/unread-count"),
      apiFetch<{ zalo?: number; facebook?: number }>("notifications/conversation-counts"),
    ]);
    if (unread.status === "fulfilled") setUnreadCount(unread.value.count ?? 0);
    if (conversations.status === "fulfilled") {
      setConversationCounts({
        zalo: conversations.value.zalo ?? 0,
        facebook: conversations.value.facebook ?? 0,
      });
    }
  }, [isAuthenticated]);

  const loadList = useCallback(async (limit = 20) => {
    if (!isAuthenticated) return;
    setLoadingList(true);
    try {
      const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
      const json = await apiFetch<AppNotification[]>(`notifications?limit=${safeLimit}`);
      setNotifications(Array.isArray(json) ? json : []);
    } catch {
      // Keep whatever was already loaded.
    } finally {
      setLoadingList(false);
    }
  }, [isAuthenticated]);

  const markRead = useCallback(async (id: string) => {
    setNotifications((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item,
      ),
    );
    setUnreadCount((count) => Math.max(0, count - 1));
    try {
      await apiFetch(`notifications/${id}/read`, { method: "PATCH" });
    } catch {
      // The next poll reconciles the count either way.
    }
  }, []);

  const markAllRead = useCallback(async () => {
    const now = new Date().toISOString();
    setNotifications((previous) =>
      previous.map((item) => ({ ...item, readAt: item.readAt ?? now })),
    );
    setUnreadCount(0);
    try {
      await apiFetch("notifications/read-all", { method: "PATCH" });
    } catch {
      // The next poll reconciles the count either way.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data is loaded from the internal API after mount
    if (isAuthenticated) void refreshUnreadCount();
    else {
      setUnreadCount(0);
      setConversationCounts({ zalo: 0, facebook: 0 });
      setNotifications([]);
    }
  }, [isAuthenticated, refreshUnreadCount]);

  useVisibilityAwarePolling(refreshUnreadCount, POLL_INTERVAL_MS, isAuthenticated);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") return;
      void apiFetch<{ count?: number }>("notifications/unread-count")
        .then((res) => {
          if (active) setUnreadCount(res.count ?? 0);
        })
        .catch(() => undefined);
    }, BACKGROUND_POLL_INTERVAL_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAuthenticated]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      unreadCount,
      conversationCounts,
      notifications,
      loadingList,
      loadList,
      markRead,
      markAllRead,
      refreshUnreadCount,
    }),
    [unreadCount, conversationCounts, notifications, loadingList, loadList, markRead, markAllRead, refreshUnreadCount],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
    </NotificationsContext.Provider>
  );
}
