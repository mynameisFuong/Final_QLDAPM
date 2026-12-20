"use client";

import { useTranslations } from "next-intl";

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { DetailPanelShell } from "@/app/workspace/inbox-shared";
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
  const tz = useTranslations("inbox.zalo");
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
    <DetailPanelShell
      variant="column"
      customContent
      ariaLabel={title}
      className="flex w-full"
      panelProps={{
        ref: panel,
        ...{ "data-zalo-context-panel": "" },
        onKeyDown: (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        },
      }}
    >
      <header className={styles.header}>
        {onBack && (
          <button
            type="button"
            aria-label={tz("backToConversationManagement")}
            onClick={onBack}
          >
            <ArrowLeft size={18} />
          </button>
        )}
        <h2>{title}</h2>
        <button
          type="button"
          aria-label={tz("close2", { value1: title })}
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </header>
      {children}
    </DetailPanelShell>
  );
}
