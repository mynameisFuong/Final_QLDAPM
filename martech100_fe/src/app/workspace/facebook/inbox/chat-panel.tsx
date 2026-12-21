"use client";

import { useRef, useState, type DragEvent } from "react";
import { useTranslations } from "next-intl";
import {
  LuArrowLeft,
  LuCheck,
  LuCircleCheck,
  LuEllipsis,
  LuExternalLink,
  LuInfo,
  LuMessagesSquare,
  LuPin,
  LuStar,
  LuTag,
} from "react-icons/lu";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { ChatComposer } from "./chat-composer";
import { ChatMessages } from "./chat-messages";
import { useDismiss } from "./chat-popover";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import {
  avatarTone,
  facebookPageUrl,
  formatRelative,
  initials,
  lastCustomerMessage,
  ui,
  type InboxConversation,
} from "./inbox-model";

export type ChatPanelProps = {
  className?: string;
  conversation: InboxConversation | null;
  loading: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  /** Existing send logic; reads the current draft itself. */
  onSend: () => void;
  sending: boolean;
  sendError: string | null;
  isImportant: boolean;
  onToggleImportant: () => void;
  isResolved: boolean;
  onToggleResolved: () => void;
  /** Mobile only: return to the conversation list. */
  onBack: () => void;
  /** Below xl: open the customer drawer. */
  onOpenCustomer: () => void;
  /** Jump to the customer's tags (drawer below xl, right column on xl+). */
  onOpenTags: () => void;
  isPinned: boolean;
  onTogglePin: () => void;
  attachments: File[];
  attachmentPreviewUrls: Array<string | null>;
  onAttach: (file: File) => string | null;
  onRemoveAttachment: (index: number) => void;
  onSendSticker: (file: File) => void;
  uploading: boolean;
  canLoadOlder: boolean;
  loadingOlder: boolean;
  onLoadOlder: () => void;
};

export function ChatPanel({
  className = "",
  conversation,
  loading,
  draft,
  onDraftChange,
  onSend,
  sending,
  sendError,
  isImportant,
  onToggleImportant,
  isResolved,
  onToggleResolved,
  onBack,
  onOpenCustomer,
  onOpenTags,
  isPinned,
  onTogglePin,
  attachments,
  attachmentPreviewUrls,
  onAttach,
  onRemoveAttachment,
  onSendSticker,
  uploading,
  canLoadOlder,
  loadingOlder,
  onLoadOlder,
}: ChatPanelProps) {
  const t = useTranslations("inbox.chatPanel");
  const [dragOver, setDragOver] = useState(false);
  const dragCounter = useRef(0);
  const canDrop = Boolean(conversation?.customer.id);

  const handleDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!canDrop || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    dragCounter.current += 1;
    setDragOver(true);
  };
  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!canDrop || !event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
  };
  const handleDragLeave = () => {
    dragCounter.current = Math.max(0, dragCounter.current - 1);
    if (dragCounter.current === 0) setDragOver(false);
  };
  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    dragCounter.current = 0;
    setDragOver(false);
    if (!canDrop) return;
    for (const file of Array.from(event.dataTransfer.files)) onAttach(file);
  };

  return (
    <section
      aria-label={t("chatPanelAriaLabel")}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`relative ${className} @container h-[calc(100dvh-104px)] min-h-[420px] min-w-0 flex-col overflow-hidden md:h-full md:min-h-0 ${ui.panel}`}
    >
      {dragOver && (
        <div className="absolute inset-0 z-40 flex items-center justify-center border-2 border-dashed border-[#1877F2] bg-[#1877F2]/8 backdrop-blur-[1px] dark:bg-[#1877F2]/15">
          <p className="rounded-xl bg-white px-4 py-2.5 text-[14px] font-semibold text-[#1877F2] shadow-lg dark:bg-[#0F1D33] dark:text-[#7FB2FF]">
            {t("dropFilesHere")}
          </p>
        </div>
      )}
      {conversation ? (
        <>
          <ChatHeader
            key={`header-${conversation.threadId}`}
            conversation={conversation}
            isImportant={isImportant}
            onToggleImportant={onToggleImportant}
            isResolved={isResolved}
            onToggleResolved={onToggleResolved}
            onBack={onBack}
            onOpenCustomer={onOpenCustomer}
            onOpenTags={onOpenTags}
            isPinned={isPinned}
            onTogglePin={onTogglePin}
          />
          <ChatMessages
            key={`messages-${conversation.threadId}`}
            conversation={conversation}
            canLoadOlder={canLoadOlder}
            loadingOlder={loadingOlder}
            onLoadOlder={onLoadOlder}
          />
          <ChatComposer
            key={`composer-${conversation.threadId}`}
            draft={draft}
            onDraftChange={onDraftChange}
            onSend={onSend}
            sending={sending}
            uploading={uploading}
            sendError={sendError}
            canReply={Boolean(conversation.customer.id)}
            attachments={attachments}
            attachmentPreviewUrls={attachmentPreviewUrls}
            onAttach={onAttach}
            onRemoveAttachment={onRemoveAttachment}
            onSendSticker={onSendSticker}
          />
        </>
      ) : loading ? (
        <ChatSkeleton />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F1FF] text-[#1877F2] dark:bg-[#1877F2]/15 dark:text-[#5B9BFF]">
            <LuMessagesSquare className="h-6 w-6" aria-hidden="true" />
          </span>
          <div>
            <p className={`text-[15px] font-semibold ${ui.textPrimary}`}>{t("selectConversationToStart")}</p>
            <p className={`mt-1 max-w-[320px] text-[13px] leading-5 ${ui.textMuted}`}>
              {t("selectConversationHint")}
            </p>
          </div>
          <button
            type="button"
            onClick={onBack}
            className={`rounded-xl px-4 py-2 text-[13px] font-semibold md:hidden ${ui.primaryButton} ${ui.focusRing}`}
          >
            {t("viewConversationList")}
          </button>
        </div>
      )}
    </section>
  );
}

function ChatHeader({
  conversation,
  isImportant,
  onToggleImportant,
  isResolved,
  onToggleResolved,
  onBack,
  onOpenCustomer,
  onOpenTags,
  isPinned,
  onTogglePin,
}: Pick<
  ChatPanelProps,
  | "isImportant"
  | "onToggleImportant"
  | "isResolved"
  | "onToggleResolved"
  | "onBack"
  | "onOpenCustomer"
  | "onOpenTags"
  | "isPinned"
  | "onTogglePin"
> & { conversation: InboxConversation }) {
  const t = useTranslations("inbox.chatPanel");
  const tTime = useTranslations("inbox.time");
  const canTag = Boolean(conversation.customer.customerId);
  const customerName = conversation.customer.name;
  const lastFromCustomer = lastCustomerMessage(conversation);
  const activity = lastFromCustomer?.createdTime
    ? formatRelative(lastFromCustomer.createdTime, new Date(), tTime)
    : null;

  return (
    <header className={`flex min-h-16 shrink-0 flex-wrap items-center gap-2 border-b px-3 py-3 @md:flex-nowrap @md:gap-2.5 @md:px-4 ${ui.divider}`}>
      <button
        type="button"
        onClick={onBack}
        aria-label={t("backToList")}
        title={t("backToList")}
        className={`md:hidden ${ui.iconButton} ${ui.focusRing}`}
      >
        <LuArrowLeft className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>

      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold ring-1 @md:h-10 @md:w-10 @md:text-[14px] ${avatarTone(customerName)}`}
        aria-hidden="true"
      >
        {initials(customerName)}
      </span>

      <div className="min-w-0 flex-1">
        <h2 className={`truncate text-[16px] font-semibold leading-6 @md:text-[18px] ${ui.textPrimary}`} title={customerName}>
          {customerName}
        </h2>
        <p
          className={`mt-0.5 flex min-w-0 items-center gap-1 text-[12.5px] ${ui.textSecondary}`}
          title={
            activity
              ? t("viaPageWithActivity", { page: conversation.page.name, activity })
              : t("viaPage", { page: conversation.page.name })
          }
        >
          <PlatformIcon icon="facebook" className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 truncate">{t("viaPage", { page: conversation.page.name })}</span>
          {activity && (
            <span className={`hidden shrink-0 whitespace-nowrap @md:inline ${ui.textMuted}`}>· {activity}</span>
          )}
        </p>
      </div>

      <div className="ml-auto flex shrink-0 items-center justify-end gap-1">
        <button
          type="button"
          onClick={onToggleResolved}
          aria-pressed={isResolved}
          title={isResolved ? t("unmarkResolved") : t("markResolved")}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[12px]! font-semibold! leading-none! transition ${ui.focusRing} ${
            isResolved
              ? "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 dark:border-emerald-400/40 dark:bg-emerald-500/85 dark:hover:bg-emerald-500"
              : "border-app-border bg-app-surface text-app-ink hover:border-blue-300 hover:bg-app-muted"
          }`}
        >
          {isResolved ? (
            <LuCircleCheck className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <LuCheck className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span className="hidden @md:inline">{isResolved ? t("resolved") : t("markResolved")}</span>
        </button>

        <MoreMenu
          conversation={conversation}
          isPinned={isPinned}
          onTogglePin={onTogglePin}
          isImportant={isImportant}
          onToggleImportant={onToggleImportant}
          canTag={canTag}
          onOpenTags={onOpenTags}
        />

        <button
          type="button"
          onClick={onOpenCustomer}
          aria-label={t("customerInfo")}
          title={t("customerInfo")}
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink ${ui.focusRing}`}
        >
          <LuInfo className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}

function MoreMenu({
  conversation,
  isPinned,
  onTogglePin,
  isImportant,
  onToggleImportant,
  canTag,
  onOpenTags,
}: {
  conversation: InboxConversation;
  isPinned: boolean;
  onTogglePin: () => void;
  isImportant: boolean;
  onToggleImportant: () => void;
  canTag: boolean;
  onOpenTags: () => void;
}) {
  const t = useTranslations("inbox.chatPanel");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useDismiss(open, setOpen, wrapRef, triggerRef);

  const itemClass = `flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition ${ui.textPrimary} ${ui.focusRing}`;

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={t("moreOptions")}
        title={t("moreOptions")}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-app-ink-muted transition hover:bg-app-muted hover:text-app-ink ${ui.focusRing} ${
          open ? "bg-app-primary-soft text-app-primary-ink" : ""
        }`}
      >
        <LuEllipsis className="h-[18px] w-[18px]" aria-hidden="true" />
      </button>

      {open && (
        <AnchoredPopover anchorRef={wrapRef} width={240} placement="bottom" align="end"
          role="menu"
          aria-label={t("conversationOptions")}
          className="rounded-xl border border-[#E3E9F3] bg-white p-1.5 shadow-[0_16px_40px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1B2E] dark:shadow-[0_18px_44px_rgba(0,0,0,0.45)]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onToggleImportant();
              setOpen(false);
            }}
            className={`${itemClass} hover:bg-[#F1F6FF] dark:hover:bg-white/6`}
          >
            <LuStar
              className={`h-4 w-4 ${isImportant ? "fill-current text-amber-500" : ui.textMuted}`}
              aria-hidden="true"
            />
            <span className="flex-1">{isImportant ? t("unmarkImportant") : t("markImportant")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!canTag}
            onClick={() => {
              onOpenTags();
              setOpen(false);
            }}
            className={`${itemClass} hover:bg-[#F1F6FF] disabled:cursor-not-allowed disabled:opacity-45 dark:hover:bg-white/6`}
          >
            <LuTag className={`h-4 w-4 ${ui.textMuted}`} aria-hidden="true" />
            <span className="flex-1">{t("tagCustomer")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onTogglePin();
              setOpen(false);
            }}
            className={`${itemClass} hover:bg-[#F1F6FF] dark:hover:bg-white/6`}
          >
            <LuPin
              className={`h-4 w-4 ${isPinned ? "fill-current text-[#F97316]" : ui.textMuted}`}
              aria-hidden="true"
            />
            <span className="flex-1">{isPinned ? t("unpinConversation") : t("pinConversationToTop")}</span>
          </button>
          {conversation.link ? (
            <a
              role="menuitem"
              href={conversation.link}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
              className={`${itemClass} hover:bg-[#F1F6FF] dark:hover:bg-white/6`}
            >
              <PlatformIcon icon="facebook" className="h-4 w-4" />
              <span className="flex-1">{t("openOnFacebook")}</span>
              <LuExternalLink className={`h-3.5 w-3.5 ${ui.textMuted}`} aria-hidden="true" />
            </a>
          ) : (
            <span
              role="menuitem"
              aria-disabled="true"
              title={t("noFacebookLink")}
              className={`${itemClass} cursor-not-allowed opacity-50`}
            >
              <PlatformIcon icon="facebook" className="h-4 w-4" />
              <span className="flex-1">{t("openOnFacebook")}</span>
            </span>
          )}
          <a
            role="menuitem"
            href={facebookPageUrl(conversation.page)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className={`${itemClass} hover:bg-[#F1F6FF] dark:hover:bg-white/6`}
          >
            <LuExternalLink className={`h-4 w-4 ${ui.textMuted}`} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{t("openFanpageNamed", { name: conversation.page.name })}</span>
          </a>
        </AnchoredPopover>
      )}
    </div>
  );
}

function ChatSkeleton() {
  const t = useTranslations("inbox.chatPanel");
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy="true" aria-label={t("loadingConversation")}>
      <div className={`flex h-16 shrink-0 items-center gap-3 border-b px-4 ${ui.divider}`}>
        <span className="h-11 w-11 animate-pulse rounded-full bg-[#EAF0F8] dark:bg-white/6" />
        <span className="flex-1 space-y-2">
          <span className="block h-3.5 w-40 animate-pulse rounded-full bg-[#EAF0F8] dark:bg-white/6" />
          <span className="block h-3 w-28 animate-pulse rounded-full bg-[#EAF0F8] dark:bg-white/6" />
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 bg-[#F7F9FD] px-6 py-6 dark:bg-[#081325]/60">
        <span className="mx-auto h-6 w-20 animate-pulse rounded-full bg-[#EAF0F8] dark:bg-white/6" />
        <span className="h-10 w-[55%] animate-pulse rounded-2xl bg-[#EAF0F8] dark:bg-white/6" />
        <span className="ml-auto h-16 w-[50%] animate-pulse rounded-2xl bg-[#DDE9FC] dark:bg-[#1877F2]/15" />
        <span className="h-10 w-[40%] animate-pulse rounded-2xl bg-[#EAF0F8] dark:bg-white/6" />
        <span className="ml-auto h-10 w-[45%] animate-pulse rounded-2xl bg-[#DDE9FC] dark:bg-[#1877F2]/15" />
      </div>
      <div className={`flex shrink-0 items-center gap-2 border-t px-4 py-3 ${ui.divider}`}>
        <span className="h-10 w-10 animate-pulse rounded-xl bg-[#EAF0F8] dark:bg-white/6" />
        <span className="h-12 flex-1 animate-pulse rounded-xl bg-[#EAF0F8] dark:bg-white/6" />
        <span className="h-12 w-12 animate-pulse rounded-xl bg-[#DDE9FC] dark:bg-[#1877F2]/20" />
      </div>
    </div>
  );
}
