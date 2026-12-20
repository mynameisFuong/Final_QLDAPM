"use client";

import type { ComponentPropsWithRef, ReactNode } from "react";
import { LuX } from "react-icons/lu";
import { inboxUi } from "./inbox-tokens";

export type DetailPanelShellProps = {
  panelProps?: ComponentPropsWithRef<"aside">;
  customContent?: boolean;
  className?: string;
  variant: "column" | "drawer";
  title?: string;
  ariaLabel?: string;
  onClose?: () => void;
  closeLabel?: string;
  headerAction?: ReactNode;
  children: ReactNode;
};

/**
 * Standardized Column 3 / Drawer container shared between Facebook's
 * CustomerPanel and Zalo's DetailPane.
 */
export function DetailPanelShell({
  panelProps,
  customContent = false,
  className = "",
  variant,
  title = "Thông tin khách hàng",
  ariaLabel,
  onClose,
  closeLabel = "Đóng",
  headerAction,
  children,
}: DetailPanelShellProps) {
  const surfaceClass =
    variant === "drawer"
      ? "h-full w-full border-l border-[#E3E9F3] bg-white shadow-2xl dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628]"
      : `${inboxUi.panel} h-full min-h-0`;

  return (
    <aside
      {...panelProps}
      aria-label={ariaLabel ?? title}
      className={`min-w-0 flex-col overflow-hidden ${surfaceClass} ${className}`}
    >
      {variant === "drawer" && (
        <header className={`flex h-16 shrink-0 items-center justify-between gap-2 border-b px-4 ${inboxUi.divider}`}>
          <h2 className={`truncate text-[15px] font-semibold ${inboxUi.textPrimary}`}>
            {title}
          </h2>
          <div className="flex items-center gap-1.5">
            {headerAction}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label={closeLabel}
                title={closeLabel}
                className={`${inboxUi.iconButton} ${inboxUi.focusRing}`}
              >
                <LuX className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </header>
      )}
      {customContent ? children : <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 scrollbar-thin">
        <div className="space-y-4">{children}</div>
      </div>}
    </aside>
  );
}

export function DetailSectionCard({
  title,
  action,
  children,
  id,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  id?: string;
}) {
  return (
    <section
      id={id}
      className={`rounded-2xl border p-4 ${inboxUi.inset}`}
    >
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className={`text-[14px] font-semibold tracking-[-0.01em] ${inboxUi.textPrimary}`}>
            {title}
          </h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
