"use client";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import styles from "./zalo-context-panel.module.css";

/** A sibling of the chat, never a portal or modal: the timeline stays mounted. */
export function ZaloContextPanel({
  title,
  onClose,
  onBack,
  children,
}: {
  title: string;
  onClose: () => void;
  onBack?: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (
      panel.current?.querySelector<HTMLElement>("input") ??
      panel.current?.querySelector<HTMLElement>("button")
    )?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      // A confirmation/image dialog owns Escape while it is open.
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        document.querySelector('dialog[open], [role="dialog"]')
      )
        return;
      event.preventDefault();
      close.current();
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <aside
      data-zalo-context-panel
      ref={panel}
      aria-label={title}
      className={styles.panel}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}
    >
      <header className={styles.header}>
        {onBack && (
          <button
            type="button"
            aria-label="Quay lại quản lý hội thoại"
            onClick={onBack}
          >
            <ArrowLeft size={18} />
          </button>
        )}
        <h2>{title}</h2>
        <button
          type="button"
          aria-label={`Đóng ${title.toLocaleLowerCase("vi")}`}
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </header>
      {children}
    </aside>
  );
}
