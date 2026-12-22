"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useChatViewport } from "@/app/components/use-chat-viewport";
import { useModalFocus } from "@/app/components/use-modal-focus";

export type InboxShellProps = {
  /** Mobile view switch: below `md`, list and chat are separate screens. */
  mobileView: "list" | "chat";
  /** Optional page title / KPI header (hidden on mobile while viewing chat). */
  header?: ReactNode;
  /** Optional warning / error banners above the 3-column grid. */
  banners?: ReactNode;
  /** Column 1: conversation list. */
  list: ReactNode;
  /**
   * Columns 2 & 3: either pass `chat` + `detail` separately (single-channel
   * pages) OR pass `activeThread` (an adapter Fragment rendering both the
   * center chat column and the 2xl+ right detail column directly into the grid).
   */
  chat?: ReactNode;
  detail?: ReactNode;
  activeThread?: ReactNode;
  /** When false on `2xl+`, collapses the right detail column so the chat canvas expands full width. */
  detailOpen?: boolean;
  /** Optional slide-over drawer for detail content below `2xl`. */
  detailDrawerOpen?: boolean;
  detailDrawerAriaLabel?: string;
  detailDrawerCloseLabel?: string;
  onCloseDetailDrawer?: () => void;
  detailDrawer?: ReactNode;
  /** Optional extra dialogs/modals (e.g. SendFailureDialog, group dialogs). */
  overlays?: ReactNode;
};

/**
 * Unified 3-column responsive shell shared by Facebook Inbox, Zalo Inbox, and
 * Omnichannel Unified Inbox. Enforces consistent padding, card gaps, viewport
 * height handling, mobile list/chat toggling, and 2xl right-panel behavior.
 */
export function InboxShell({
  mobileView,
  header,
  banners,
  list,
  chat,
  detail,
  activeThread,
  detailOpen = true,
  detailDrawerOpen = false,
  detailDrawerAriaLabel = "Thông tin chi tiết",
  detailDrawerCloseLabel = "Đóng bảng thông tin",
  onCloseDetailDrawer,
  detailDrawer,
  overlays,
}: InboxShellProps) {
  const viewportRef = useRef<HTMLElement>(null);
  useChatViewport(viewportRef);

  const drawerRef = useRef<HTMLDivElement>(null);
  useModalFocus(detailDrawerOpen, drawerRef);

  useEffect(() => {
    if (!detailDrawerOpen || !onCloseDetailDrawer) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseDetailDrawer();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [detailDrawerOpen, onCloseDetailDrawer]);

  const showDetailTrack = detailOpen && (Boolean(detail) || Boolean(activeThread));

  return (
    <main
      id="main-content"
      ref={viewportRef}
      className={
        mobileView === "chat"
          ? "flex h-[calc(var(--chat-viewport-height,100dvh)-68px)] min-h-0 w-full min-w-0 flex-col gap-2.5 overflow-hidden px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-3.5 md:px-4 md:pb-3 md:pt-3"
          : "flex h-[calc(var(--chat-viewport-height,100dvh)-68px)] w-full min-w-0 flex-col gap-2.5 overflow-hidden px-2.5 pb-2.5 pt-2.5 sm:px-3.5 md:px-4 md:pb-3 md:pt-3"
      }
    >
      {header && (
        <div className={mobileView === "chat" ? "hidden shrink-0 md:block" : "shrink-0"}>
          {header}
        </div>
      )}

      {banners && <div className="shrink-0 space-y-2">{banners}</div>}

      <div
        className={`grid min-h-0 flex-1 grid-cols-1 gap-2.5 md:grid-cols-[minmax(346px,376px)_minmax(0,1fr)] ${
          showDetailTrack
            ? "2xl:grid-cols-[minmax(320px,360px)_minmax(0,1fr)_minmax(290px,320px)]"
            : "2xl:grid-cols-[minmax(320px,360px)_minmax(0,1fr)]"
        }`}
      >
        {list}
        {activeThread ?? (
          <>
            {chat}
            {detail}
          </>
        )}
      </div>

      {detailDrawerOpen && detailDrawer && onCloseDetailDrawer && (
        <div
          ref={drawerRef}
          className="fixed inset-0 z-50 2xl:hidden"
          role="dialog"
          aria-modal="true"
          aria-label={detailDrawerAriaLabel}
        >
          <button
            type="button"
            aria-label={detailDrawerCloseLabel}
            onClick={onCloseDetailDrawer}
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
          />
          <div className="absolute inset-y-0 right-0 flex w-[min(92vw,360px)]">
            {detailDrawer}
          </div>
        </div>
      )}

      {overlays}
    </main>
  );
}
