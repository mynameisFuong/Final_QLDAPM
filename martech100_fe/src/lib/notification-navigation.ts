"use client";

export const NOTIFICATION_NAVIGATION_EVENT = "martech100:notification-navigation";

/** Notify an already mounted inbox to leave filters/member views before routing. */
export function openNotificationLink(link: string | null, navigate: (href: string) => void) {
  if (!link) return;
  window.dispatchEvent(new CustomEvent(NOTIFICATION_NAVIGATION_EVENT, { detail: { link } }));
  navigate(link);
}
