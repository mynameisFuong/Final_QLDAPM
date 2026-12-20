"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useNotifications } from "@/context/NotificationsContext";
import { formatTabTitle } from "@/lib/notification-tab-title";

export function NotificationTabSync() {
  const { unreadCount } = useNotifications();
  const pathname = usePathname();

  useEffect(() => {
    const syncTitle = () => {
      const next = formatTabTitle(unreadCount, document.title);
      if (document.title !== next) {
        document.title = next;
      }
    };

    syncTitle();

    const titleEl = document.querySelector("title");
    if (!titleEl) return;

    const observer = new MutationObserver(syncTitle);
    observer.observe(titleEl, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [unreadCount, pathname]);

  return null;
}
