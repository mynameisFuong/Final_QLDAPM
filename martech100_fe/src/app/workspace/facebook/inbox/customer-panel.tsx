"use client";

import { AnchoredPopover } from "@/app/components/anchored-popover";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  LuCircleCheck,
  LuEllipsis,
  LuExternalLink,
  LuFingerprint,
  LuMail,
  LuMapPin,
  LuMessageSquare,
  LuNotebookPen,
  LuPhone,
  LuPlus,
  LuTag,
  LuUserRound,
  LuX,
} from "react-icons/lu";
import {
  avatarTone,
  facebookPageUrl,
  formatRelative,
  hasPageReplied,
  initials,
  lastCustomerMessage,
  ui,
  type CustomerTag,
  type FacebookPage,
  type InboxConversation,
} from "./inbox-model";

export type CustomerPanelProps = {
  className?: string;
  /** "column" = right column on xl+, "drawer" = slide-over below xl. */
  variant: "column" | "drawer";
  conversation: InboxConversation | null;
  isResolved: boolean;
  tagging: CustomerTagging;
  /** Drawer only. */
  onClose?: () => void;
};

/** Customer tag (CRM) controls, owned by the dashboard. */
export type CustomerTagging = {
  /** This Page's tag catalogue. */
  pageTags: CustomerTag[];
  busy: boolean;
  draft: string;
  onDraftChange: (value: string) => void;
  /** Writes the customer's full tag set. */
  onApply: (customerId: string, tagIds: string[]) => void;
  /** Creates a tag on this Page and puts it straight on the customer. */
  onCreate: () => void;
};

/** Anchor for the chat header's tag button. */
export function customerTagsAnchorId(variant: CustomerPanelProps["variant"]) {
  return `inbox-customer-tags-${variant}`;
}

/* ------------------------------------------------------------------ */
/* Status                                                              */
/* ------------------------------------------------------------------ */

type ConversationStatus = { label: string; className: string; dotClassName: string };

function conversationStatus(
  conversation: InboxConversation,
  isResolved: boolean,
  t: ReturnType<typeof useTranslations>,
): ConversationStatus {
  if (isResolved) {
    return {
      label: t("status.resolved"),
      className:
        "border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-400/25 dark:bg-teal-400/10 dark:text-teal-200",
      dotClassName: "bg-teal-500 dark:bg-teal-300",
    };
  }
  if (hasPageReplied(conversation)) {
    return {
      label: t("status.replied"),
      className:
        "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-400/10 dark:text-emerald-200",
      dotClassName: "bg-emerald-500 dark:bg-emerald-400",
    };
  }
  return {
    label: t("status.awaitingReply"),
    className:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-amber-200",
    dotClassName: "bg-amber-500 dark:bg-amber-400",
  };
}

function StatusPill({ status, size = "md" }: { status: ConversationStatus; size?: "sm" | "md" }) {
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded-full border font-medium ${
        size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-[12px]"
      } ${status.className}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${status.dotClassName}`} aria-hidden />
      <span className="truncate">{status.label}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h3 className={`text-[16px] font-semibold tracking-[-0.01em] ${ui.textPrimary}`}>{children}</h3>
      {action}
    </div>
  );
}

const squareIconButton =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E3E9F3] bg-white text-[#52627A] transition hover:border-[#CBD6E7] hover:bg-[#EEF3FB] hover:text-[#17243D] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-[#E3E9F3] disabled:hover:bg-white disabled:hover:text-[#52627A] dark:border-[rgba(120,160,220,0.16)] dark:bg-white/[0.03] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.28)] dark:hover:bg-white/[0.07] dark:hover:text-white dark:disabled:hover:border-[rgba(120,160,220,0.16)] dark:disabled:hover:bg-white/[0.03] dark:disabled:hover:text-[#A3B1C6]";

function InfoRow({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3 py-[5px]">
      <span className={`flex h-5 w-5 shrink-0 items-center justify-center ${ui.textSecondary}`}>{icon}</span>
      <span className={`min-w-0 flex-1 truncate text-[13px] ${ui.textMuted}`}>
        {children}
      </span>
      {action}
    </div>
  );
}

function AddLink() {
  const t = useTranslations("inbox.customerPanel");
  return (
    <button
      type="button"
      disabled
      title={t("unsupportedCustomerEdit")}
      className="shrink-0 cursor-not-allowed rounded px-0.5 leading-none text-[#1877F2] no-underline opacity-75 dark:text-[#4F9BFF]"
    >
      {/* globals.css sets `button { font: inherit }` unlayered, so size the text on an inner span. */}
      <span className="text-[12.5px] font-medium leading-5">{t("addLink")}</span>
    </button>
  );
}

function ConversationMenu({ link }: { link?: string }) {
  const t = useTranslations("inbox.customerPanel");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey, true);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey, true);
    };
  }, [open]);

  if (!link) {
    return (
      <button type="button" disabled title={t("noConversationLink")} aria-label={t("moreOptions")} className={squareIconButton}>
        <LuEllipsis className="h-4 w-4" />
      </button>
    );
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={t("moreOptions")}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`${squareIconButton} ${ui.focusRing}`}
      >
        <LuEllipsis className="h-4 w-4" />
      </button>
      {open && (
        <AnchoredPopover anchorRef={ref} width={224} placement="bottom" align="end"
          role="menu"
          className="rounded-xl border border-[#E3E9F3] bg-white p-1 shadow-[0_12px_32px_rgba(15,35,70,0.14)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1D33] dark:shadow-[0_18px_40px_rgba(0,0,0,0.45)]"
        >
          <a
            role="menuitem"
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition hover:bg-[#EEF3FB] dark:hover:bg-white/[0.06] ${ui.textPrimary}`}
          >
            <LuExternalLink className="h-4 w-4 shrink-0 text-[#1877F2] dark:text-[#5AA2FF]" />
            {t("openOnFacebook")}
          </a>
        </AnchoredPopover>
      )}
    </div>
  );
}

function PageAvatar({ page }: { page: FacebookPage }) {
  if (page.pictureUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={page.pictureUrl}
        alt=""
        className="h-12 w-12 shrink-0 rounded-xl border border-[#E3E9F3] object-cover dark:border-[rgba(120,160,220,0.16)]"
      />
    );
  }
  return (
    <span
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-[15px] font-semibold ring-1 ${avatarTone(page.name)}`}
      aria-hidden
    >
      {initials(page.name)}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Cards                                                               */
/* ------------------------------------------------------------------ */

function CustomerTags({
  conversation,
  tagging,
  anchorId,
}: {
  conversation: InboxConversation;
  tagging: CustomerTagging;
  anchorId: string;
}) {
  const t = useTranslations("inbox.customerPanel");
  const customerId = conversation.customer.customerId;
  const assignedTags = conversation.customer.tags ?? [];

  if (!customerId) {
    return (
      <div className="flex min-w-0 items-center gap-3 py-[5px]">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300">
          <LuTag className="h-3 w-3" />
        </span>
        <span className="inline-flex items-center rounded-full border border-dashed border-[#D5DEEC] px-2.5 py-0.5 text-[12px] text-[#8290A8] dark:border-[rgba(120,160,220,0.22)] dark:text-[#6B7A91]">
          {t("noTags")}
        </span>
        <button
          type="button"
          disabled
          title={t("customerNotSavedCannotTag")}
          aria-label={t("addTag")}
          className="ml-auto flex h-6 w-6 shrink-0 cursor-not-allowed items-center justify-center rounded-md text-[#8290A8] opacity-60 dark:text-[#6B7A91]"
        >
          <LuPlus className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const assigned = new Set(assignedTags.map((tag) => tag.id));
  // Tags already defined on this Page but not on this customer.
  const available = tagging.pageTags.filter((tag) => !assigned.has(tag.id));

  return (
    <div id={anchorId} className="flex min-w-0 items-start gap-3 py-[5px]">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-violet-100 text-violet-600 dark:bg-violet-500/20 dark:text-violet-300">
        <LuTag className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap gap-1.5">
          {assignedTags.length === 0 && (
            <span className="inline-flex items-center rounded-full border border-dashed border-[#D5DEEC] px-2.5 py-0.5 text-[12px] text-[#8290A8] dark:border-[rgba(120,160,220,0.22)] dark:text-[#6B7A91]">
              {t("noTags")}
            </span>
          )}
          {assignedTags.map((tag) => (
            <span
              key={tag.id}
              className="inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-[12px] font-semibold text-white"
              style={{ backgroundColor: tag.color }}
            >
              <span className="truncate">{tag.name}</span>
              <button
                type="button"
                disabled={tagging.busy}
                aria-label={t("removeTagNamed", { name: tag.name })}
                title={t("removeTagNamed", { name: tag.name })}
                onClick={() =>
                  tagging.onApply(
                    customerId,
                    assignedTags.filter((item) => item.id !== tag.id).map((item) => item.id),
                  )
                }
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition hover:bg-black/20 disabled:opacity-50"
              >
                <LuX className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>

        {available.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {available.map((tag) => (
              <button
                key={tag.id}
                type="button"
                disabled={tagging.busy}
                onClick={() => tagging.onApply(customerId, [...assigned, tag.id])}
                className="rounded-full border border-dashed px-2 py-0.5 text-[11.5px] font-medium transition hover:bg-[#F1F5FB] disabled:opacity-50 dark:hover:bg-white/5"
                style={{ borderColor: tag.color, color: tag.color }}
              >
                + {tag.name}
              </button>
            ))}
          </div>
        )}

        <div className="mt-2 flex gap-1.5">
          <input
            value={tagging.draft}
            onChange={(event) => tagging.onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                tagging.onCreate();
              }
            }}
            maxLength={60}
            placeholder={t("createTagPlaceholder")}
            aria-label={t("newTagName")}
            className={`h-8 min-w-0 flex-1 rounded-lg px-2.5 text-[12.5px] outline-none transition focus:border-[#8DB8F8] focus:ring-2 focus:ring-[#1877F2]/15 ${ui.inset} ${ui.textPrimary}`}
          />
          <button
            type="button"
            onClick={tagging.onCreate}
            disabled={tagging.busy || !tagging.draft.trim()}
            className={`h-8 shrink-0 rounded-lg px-3 text-[12.5px] font-semibold ${ui.primaryButton} ${ui.focusRing}`}
          >
            {t("add")}
          </button>
        </div>
      </div>
    </div>
  );
}

function CustomerCard({
  conversation,
  status,
  tagging,
  tagsAnchorId,
}: {
  conversation: InboxConversation;
  status: ConversationStatus;
  tagging: CustomerTagging;
  tagsAnchorId: string;
}) {
  const t = useTranslations("inbox.customerPanel");
  const { customer } = conversation;
  return (
    <section className={`${ui.panel} shrink-0 px-[18px] pb-3 pt-4`}>
      <CardTitle action={<ConversationMenu link={conversation.link} />}>{t("customer")}</CardTitle>

      <div className="mt-2.5 flex min-w-0 items-center gap-4">
        <span
          className={`flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-full text-[22px] font-semibold ring-2 ${avatarTone(customer.name)}`}
          aria-hidden
        >
          {initials(customer.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className={`truncate text-[17px] font-semibold leading-6 ${ui.textPrimary}`} title={customer.name}>
            {customer.name}
          </p>
          {customer.id && (
            <p
              className={`flex min-w-0 items-center gap-1 text-[11.5px] leading-4 ${ui.textMuted}`}
              title={t("customerIdLabel", { id: customer.id })}
            >
              <LuFingerprint className="h-3 w-3 shrink-0" aria-hidden />
              <span className="truncate">{t("customerIdShort", { id: customer.id })}</span>
            </p>
          )}
          <div className="mt-1.5">
            <StatusPill status={status} />
          </div>
        </div>
      </div>

      <div className="mt-2.5">
        <InfoRow icon={<LuPhone className="h-4 w-4" />} action={<AddLink />}>
          {t("noPhoneNumber")}
        </InfoRow>
        <InfoRow icon={<LuMail className="h-4 w-4" />} action={<AddLink />}>
          {t("noEmail")}
        </InfoRow>
        <InfoRow icon={<LuMapPin className="h-4 w-4" />} action={<AddLink />}>
          {t("noAddress")}
        </InfoRow>
        <CustomerTags conversation={conversation} tagging={tagging} anchorId={tagsAnchorId} />
      </div>
    </section>
  );
}

function FanpageCard({ page }: { page: FacebookPage }) {
  const t = useTranslations("inbox.customerPanel");
  return (
    <section className={`${ui.panel} shrink-0 px-[18px] py-3.5`}>
      <CardTitle>{t("fanpage")}</CardTitle>
      <div className="mt-2.5 flex min-w-0 items-center gap-3">
        <PageAvatar page={page} />
        <div className="min-w-0 flex-1">
          <p className={`truncate text-[14px] font-semibold ${ui.textPrimary}`} title={page.name}>
            {page.name}
          </p>
          <p className={`mt-0.5 truncate text-[12.5px] ${ui.textMuted}`} title={page.id}>
            {t("idLabel", { id: page.id })}
          </p>
        </div>
        <a
          href={facebookPageUrl(page)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={t("openFanpageOnFacebook")}
          title={t("openFanpageOnFacebook")}
          className={`${ui.iconButton} ${ui.focusRing}`}
        >
          <LuExternalLink className="h-4 w-4" />
        </a>
      </div>
    </section>
  );
}

function StatTiles({ conversation, status }: { conversation: InboxConversation; status: ConversationStatus }) {
  const t = useTranslations("inbox.customerPanel");
  const tTime = useTranslations("inbox.time");
  const lastFromCustomer = lastCustomerMessage(conversation);
  const activity = !lastFromCustomer
    ? t("noMessageFromCustomer")
    : lastFromCustomer.createdTime
      ? t("customerMessagedAt", { time: formatRelative(lastFromCustomer.createdTime, new Date(), tTime).toLowerCase() })
      : t("customerMessageTimeUnknown");

  return (
    <div className="grid shrink-0 grid-cols-2 gap-3">
      <section className={`${ui.panel} flex min-w-0 flex-col px-3.5 py-2.5`}>
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#1877F2]/10 text-[#1877F2] dark:bg-[#1877F2]/20 dark:text-[#6AAEFF]">
            <LuMessageSquare className="h-3.5 w-3.5" />
          </span>
          <span className={`truncate text-[12.5px] ${ui.textSecondary}`}>{t("totalMessages")}</span>
        </div>
        <p className={`mt-1.5 text-[22px] font-bold leading-7 tabular-nums ${ui.textPrimary}`}>
          {conversation.messageCount.toLocaleString("vi-VN")}
        </p>
        <p className={`mt-0.5 truncate text-[11.5px] ${ui.textMuted}`}>{t("inThisConversation")}</p>
      </section>

      <section className={`${ui.panel} flex min-w-0 flex-col px-3.5 py-2.5`}>
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-300">
            <LuCircleCheck className="h-3.5 w-3.5" />
          </span>
          <span className={`truncate text-[12.5px] ${ui.textSecondary}`}>{t("status.label")}</span>
        </div>
        <div className="mt-1.5 flex min-h-7 items-center">
          <StatusPill status={status} size="sm" />
        </div>
        <p className={`mt-0.5 truncate text-[11.5px] ${ui.textMuted}`} title={activity}>
          {activity}
        </p>
      </section>
    </div>
  );
}

function NotesCard() {
  const t = useTranslations("inbox.customerPanel");
  return (
    <section className={`${ui.panel} flex min-h-fit flex-1 shrink-0 flex-col px-[18px] py-3.5`}>
      <CardTitle
        action={
          <button
            type="button"
            disabled
            title={t("notesUnsupported")}
            aria-label={t("addNote")}
            className={squareIconButton}
          >
            <LuPlus className="h-4 w-4" />
          </button>
        }
      >
        {t("notes")}
      </CardTitle>
      <div className={`${ui.inset} mt-2 flex min-h-14 flex-1 items-start gap-2.5 rounded-xl px-3 py-2.5`}>
        <LuNotebookPen className={`mt-0.5 h-4 w-4 shrink-0 ${ui.textMuted}`} />
        <p className={`text-[12.5px] leading-5 ${ui.textMuted}`}>{t("noNotesForCustomer")}</p>
      </div>
      <p className={`mt-2 truncate text-[11.5px] ${ui.textMuted}`}>{t("notesFeatureUnsupported")}</p>
    </section>
  );
}

function EmptyState({ framed }: { framed: boolean }) {
  const t = useTranslations("inbox.customerPanel");
  return (
    <div
      className={`flex flex-1 flex-col items-center justify-center px-6 py-10 text-center ${framed ? ui.panel : ""}`}
    >
      <span className={`${ui.inset} flex h-14 w-14 items-center justify-center rounded-2xl`}>
        <LuUserRound className={`h-6 w-6 ${ui.textMuted}`} />
      </span>
      <p className={`mt-4 text-[14px] font-semibold ${ui.textPrimary}`}>{t("noConversationSelected")}</p>
      <p className={`mt-1 max-w-[230px] text-[12.5px] leading-5 ${ui.textMuted}`}>
        {t("selectConversationHint")}
      </p>
    </div>
  );
}

function PanelContent({
  conversation,
  isResolved,
  tagging,
  variant,
}: {
  conversation: InboxConversation;
  isResolved: boolean;
  tagging: CustomerTagging;
  variant: CustomerPanelProps["variant"];
}) {
  const t = useTranslations("inbox.customerPanel");
  const status = conversationStatus(conversation, isResolved, t);
  return (
    <>
      <CustomerCard
        conversation={conversation}
        status={status}
        tagging={tagging}
        tagsAnchorId={customerTagsAnchorId(variant)}
      />
      <FanpageCard page={conversation.page} />
      <StatTiles conversation={conversation} status={status} />
      <NotesCard />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Root                                                                */
/* ------------------------------------------------------------------ */

export function CustomerPanel({ className, variant, conversation, isResolved, tagging, onClose }: CustomerPanelProps) {
  const t = useTranslations("inbox.customerPanel");
  const tc = useTranslations("common");
  useEffect(() => {
    if (variant !== "drawer" || !onClose) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose?.();
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [variant, onClose]);

  if (variant === "drawer") {
    return (
      <aside
        aria-label={t("customerInfo")}
        className={`${className ?? ""} h-full flex-col overflow-hidden border-l border-[#E3E9F3] bg-[#F5F8FD] shadow-[-18px_0_40px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0A1424] dark:shadow-[-18px_0_48px_rgba(0,0,0,0.5)]`}
      >
        <header
          className={`sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-2 border-b bg-white/95 px-4 backdrop-blur dark:bg-[#0B1628]/95 ${ui.divider}`}
        >
          <h2 className={`text-[15px] font-semibold ${ui.textPrimary}`}>{t("customerInfo")}</h2>
          <button type="button" aria-label={tc("close")} onClick={onClose} className={`${ui.iconButton} ${ui.focusRing}`}>
            <LuX className="h-4 w-4" />
          </button>
        </header>
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto p-3.5">
          {conversation ? (
            <PanelContent conversation={conversation} isResolved={isResolved} tagging={tagging} variant={variant} />
          ) : (
            <EmptyState framed />
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label={t("customerInfo")}
      className={`${className ?? ""} h-full min-h-0 min-w-0 flex-col gap-3.5 overflow-y-auto [scrollbar-width:thin]`}
    >
      {conversation ? (
        <PanelContent conversation={conversation} isResolved={isResolved} tagging={tagging} variant={variant} />
      ) : (
        <EmptyState framed />
      )}
    </aside>
  );
}
