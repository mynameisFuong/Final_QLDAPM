"use client";

import { useTranslations } from "next-intl";

import { useRef, useState, type ReactNode } from "react";
import { CheckCircle2, PanelRight, Pin, Search, Settings2, Star } from "lucide-react";
import { ChatHeaderShell, groupItemsByDay } from "@/app/workspace/inbox-shared";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import {
  CheckIcon,
  CloseIcon,
  InboxIcon,
  LinkIcon,
  RefreshIcon,
  TrashIcon,
  UserPlusIcon,
} from "@/app/workspace/components/icons";
import { apiFetch } from "@/lib/api-client";
import { ZaloAddMembersDialog } from "./zalo-add-members-dialog";
import { SeenByAvatar, ZaloAvatar } from "./zalo-avatar";
import { ZaloCallCard } from "./zalo-call-card";
import { ZaloChatComposer } from "./zalo-chat-composer";
import { ZaloDayDivider } from "./zalo-day-divider";
import { ZaloFileCard } from "./zalo-file-card";
import { ZaloMessageActions, ZaloSelectionBar, canForwardMessage } from "./zalo-message-actions";
import { ZaloPinsBar } from "./zalo-phase-a";
import { ZaloThreadFriendBanner } from "./zalo-thread-friend-banner";
import { InboxDialog } from "./zalo-shared-media";
import { ZaloVoicePlayer } from "./zalo-voice-player";
import inboxStyles from "./zalo-inbox.module.css";
import type { ZaloThreadController } from "./use-zalo-thread-controller";
import {
  canAttemptSend,
  conversationAvatarFallbackUrl,
  conversationAvatarUrl,
  conversationDisplayName,
  emojiForReactionIcon,
  formatBytes,
  formatDate,
  formatMessageTime,
  formatPhoneNumber,
  groupReactions,
  isDemoZaloAccount,
  messageLinks,
  needsManualReconnect,
  readableMessageText,
  REACTION_OPTIONS,
  safeUrl,
  senderDisplayName,
  TAG_COLOR_SWATCHES,
  zaloContactCard,
  type GroupMembersResponse,
  type ZaloAttachment,
  type ZaloContactCard,
  type ZaloConversation,
  type ZaloMessage,
} from "./zalo-inbox-types";

function renderMessageText(message: ZaloMessage): ReactNode {
  const text = readableMessageText(message);
  if (!text) return null;
  const raw = message.message ?? "";
  const leadingTrim = raw.length - raw.trimStart().length;
  const mentions = (message.mentions ?? [])
    .map((mention) => ({ ...mention, pos: mention.pos - leadingTrim }))
    .filter(
      (mention) =>
        mention.pos >= 0 &&
        mention.len > 0 &&
        mention.pos + mention.len <= text.length &&
        text.charAt(mention.pos) === "@",
    )
    .sort((a, b) => a.pos - b.pos);
  if (mentions.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  mentions.forEach((mention, index) => {
    if (mention.pos < cursor) return;
    if (mention.pos > cursor) nodes.push(text.slice(cursor, mention.pos));
    nodes.push(
      <strong key={`mention-${index}`} className="font-semibold">
        {text.slice(mention.pos, mention.pos + mention.len)}
      </strong>,
    );
    cursor = mention.pos + mention.len;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function MessageLinkPreview({ url, isFromSelf }: { url: string; isFromSelf: boolean }) {
  const host = new URL(url).hostname.replace(/^www\./, "");
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`mt-2 flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition hover:-translate-y-0.5 ${
        isFromSelf
          ? "border-white/25 bg-white/12 text-white hover:bg-white/18"
          : "border-[#E3E9F3] bg-[#F4F7FC] text-[#17243D] hover:border-[#B9D2FF] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628] dark:text-[#E6EDF7]"
      }`}
    >
      <LinkIcon className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[11px] font-semibold">{host}</span>
        <span className="block truncate text-[10px] opacity-70">{url}</span>
      </span>
    </a>
  );
}

function StickerMedia({ attachment }: { attachment: ZaloAttachment }) {
  const tz = useTranslations("inbox.zalo");
  const animatedUrl = safeUrl(attachment.url ?? attachment.stickerUrl);
  const spriteUrl = safeUrl(attachment.stickerSpriteUrl);
  const [source, setSource] = useState(animatedUrl ?? spriteUrl);
  const frameCount = Math.max(1, Math.floor(attachment.totalFrames ?? 1));

  if (!source) {
    return <span className="mt-1 block text-[12px] opacity-70">[Sticker]</span>;
  }

  if (source === spriteUrl && frameCount > 1) {
    const duration = Math.min(12_000, Math.max(500, attachment.duration ?? frameCount * 100));
    const aspectRatio =
      attachment.width && attachment.height ? `${attachment.width} / ${attachment.height}` : "1 / 1";
    return (
      <span
        role="img"
        aria-label={tz("animatedZaloSticker")}
        className="mt-1 block w-40 max-w-full bg-contain bg-left bg-no-repeat [animation-name:zalo-sticker-sprite] [animation-iteration-count:infinite]"
        style={{
          aspectRatio,
          backgroundImage: `url("${source.replaceAll('"', "%22")}")`,
          backgroundSize: `${frameCount * 100}% 100%`,
          animationDuration: `${duration}ms`,
          animationTimingFunction: `steps(${Math.max(1, frameCount - 1)}, end)`,
        }}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- Zalo sticker CDN URL is dynamic
    <img
      src={source}
      alt="Sticker Zalo"
      referrerPolicy="no-referrer"
      onError={() => {
        if (spriteUrl && source !== spriteUrl) setSource(spriteUrl);
        else setSource(null);
      }}
      className="mt-1 h-auto max-h-40 w-auto max-w-40 object-contain"
    />
  );
}

function ZaloContactCardView({
  card,
  onMessageContact,
  busy,
}: {
  card: ZaloContactCard;
  onMessageContact: ((card: ZaloContactCard) => void) | null;
  busy: boolean;
}) {
  const tz = useTranslations("inbox.zalo");
  const [copied, setCopied] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [qrBroken, setQrBroken] = useState(false);
  const title = card.name ?? tz("zaloContactCard");
  const initial = /\p{L}/u.test(title.charAt(0)) ? title.charAt(0).toUpperCase() : "Z";

  return (
    <span className="mt-2 flex min-w-52 max-w-80 items-start gap-3 rounded-xl border border-current/15 bg-current/5 p-3">
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2.5">
          {card.avatarUrl && !avatarBroken ? (
            // eslint-disable-next-line @next/next/no-img-element -- Zalo CDN url, dimensions unknown
            <img
              src={card.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setAvatarBroken(true)}
              className="h-9 w-9 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-current/20 bg-current/10 text-sm font-semibold">
              {initial}
            </span>
          )}
          <span className="min-w-0 flex-1">
            <strong className="block truncate text-[13px] font-semibold">{title}</strong>
            <span className="block text-[11px] opacity-70">{tz("zaloContactCard")}</span>
          </span>
        </span>

        {card.phone && (
          <a
            href={`tel:${card.phone.replace(/[^\d+]/g, "")}`}
            className="mt-2 block text-xs font-medium hover:underline"
          >
            {formatPhoneNumber(card.phone)}
          </a>
        )}

        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          {onMessageContact && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onMessageContact(card)}
              className="rounded-md bg-current/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-current/25 disabled:cursor-wait disabled:opacity-60"
            >
              {busy ? tz("opening") : tz("message")}
            </button>
          )}
          {card.phone && (
            <button
              type="button"
              className="rounded-md border border-current/20 px-2.5 py-1 text-[11px] hover:bg-current/10"
              onClick={() => {
                navigator.clipboard
                  .writeText(card.phone!)
                  .then(() => setCopied(true))
                  .catch(() => setCopied(false));
              }}
            >
              {copied ? tz("copied") : tz("copyNumber")}
            </button>
          )}
        </span>
      </span>

      {card.qrCodeUrl && !qrBroken && (
        <a
          href={card.qrCodeUrl}
          target="_blank"
          rel="noopener noreferrer"
          title={tz("openZaloQrCode")}
          className="shrink-0"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- Zalo CDN url, dimensions unknown */}
          <img
            src={card.qrCodeUrl}
            alt={tz("zaloQrCode")}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setQrBroken(true)}
            className="h-20 w-20 rounded-lg bg-white object-contain p-1"
          />
        </a>
      )}
    </span>
  );
}

function MessageAttachment({
  attachment,
  messageType,
  messageId,
  readOnly,
  contactCard,
  onMessageContact,
  messagingContact,
}: {
  attachment: ZaloAttachment | null;
  messageType: string | null;
  messageId: string;
  readOnly: boolean;
  contactCard: ZaloContactCard | null;
  onMessageContact: ((card: ZaloContactCard) => void) | null;
  messagingContact: boolean;
}) {
  const tz = useTranslations("inbox.zalo");
  if (contactCard) {
    return (
      <ZaloContactCardView
        card={contactCard}
        onMessageContact={readOnly ? null : onMessageContact}
        busy={messagingContact}
      />
    );
  }
  if (!attachment) return null;

  if (messageType === "chat.sticker") {
    return <StickerMedia attachment={attachment} />;
  }

  const href = safeUrl(
    attachment.href ??
      attachment.fileUrl ??
      attachment.hdUrl ??
      attachment.photoUrl ??
      attachment.url,
  );
  const thumb = safeUrl(attachment.thumb ?? attachment.thumbnailUrl);
  const name = attachment.fileName || attachment.filename || attachment.title || tz("attachment");
  const size = formatBytes(attachment.size ?? attachment.fileSize);
  const mime = attachment.contentType ?? attachment.mimeType;
  const isDocument = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|rtf|zip|rar|7z|apk)$/i.test(name);
  const preview = isDocument
    ? null
    : thumb ?? (mime?.startsWith("image/") || messageType === "chat.photo" ? href : null);
  const isVideo = Boolean(href) && (mime?.startsWith("video/") || messageType === "chat.video");

  if (attachment.pendingUpload) {
    return (
      <ZaloFileCard
        filename={name}
        size={size}
        messageId={messageId}
        confirmed={false}
        readOnly={readOnly}
      />
    );
  }

  if (isVideo && href) {
    return (
      <span className="mt-1 block overflow-hidden rounded-xl bg-black">
        <video
          src={href}
          poster={thumb ?? undefined}
          controls
          preload="metadata"
          playsInline
          className="max-h-[360px] w-auto max-w-full"
        >{tz("yourBrowserCannotPlayThisVideo")}</video>
      </span>
    );
  }

  if (preview) {
    const image = (
      // eslint-disable-next-line @next/next/no-img-element -- Zalo CDN url, dimensions unknown
      <img
        src={preview}
        alt={name}
        referrerPolicy="no-referrer"
        loading="lazy"
        className="max-h-[320px] w-auto max-w-full rounded-xl object-cover"
      />
    );
    return (
      <span className="mt-1 block">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" aria-label={name || tz("viewImage")}>
            {image}
          </a>
        ) : (
          image
        )}
      </span>
    );
  }

  return (
    <ZaloFileCard
      filename={name}
      size={size}
      href={href}
      messageId={messageId}
      confirmed={Boolean(href)}
      readOnly={readOnly}
    />
  );
}

export type ForwardDestination = {
  conversationId: string;
  account: ZaloConversation["account"];
  threadType: "USER" | "GROUP";
  threadId: string;
  name: string;
};

export type ZaloThreadPaneProps = {
  controller: ZaloThreadController;
  mode?: "standalone" | "omnichannel";
  className?: string;
  mobileVisible: boolean;
  detailOpen: boolean;
  threadSearchOpen: boolean;
  toolsOpen: boolean;
  important: boolean;
  resolved: boolean;
  isPinned?: boolean;
  forwardDestinations?: ForwardDestination[];
  viewingMemberLabel?: string | null;
  phaseAErrorBanner?: string | null;
  onBackMobile: () => void;
  onOpenDetails: () => void;
  onToggleDetails: () => void;
  onToggleSearch: () => void;
  onToggleTools: () => void;
  onOpenVoiceTool: () => void;
  onToggleImportant: () => void;
  onToggleResolved: () => void;
  onTogglePin?: () => void;
};

export function ZaloThreadPane({
  controller,
  mode = "standalone",
  className,
  mobileVisible,
  detailOpen,
  threadSearchOpen,
  toolsOpen,
  important,
  resolved,
  isPinned,
  forwardDestinations = [],
  viewingMemberLabel = null,
  phaseAErrorBanner = null,
  onBackMobile,
  onOpenDetails,
  onToggleDetails,
  onToggleSearch,
  onToggleTools,
  onOpenVoiceTool,
  onToggleImportant,
  onToggleResolved,
  onTogglePin,
}: ZaloThreadPaneProps) {
  const timeLabels = useTranslations("inbox.time");
  const tz = useTranslations("inbox.zalo");
  const {
    conversation,
    threadLoading,
    threadLoadError,
    retryThreadLoad,
    isViewingOthers,
    phaseA,
    phaseAError,
    refreshActiveConversation,
    draft,
    setDraft,
    draftMentions,
    setDraftMentions,
    attachment,
    attachmentPreview,
    clearAttachment,
    sending,
    sendError,
    pinsVersion,
    setPinsVersion,
    pinsState,
    setPinsState,
    phaseANotice,
    setPhaseANotice,
    fileQueues,
    fileSendingConversationId,
    queueZaloFiles,
    removeQueuedFile,
    sendFileEntries,
    checkFileStatus,
    reactingId,
    undoingId,
    reactionPickerFor,
    setReactionPickerFor,
    reactionDetailsFor,
    setReactionDetailsFor,
    setReplyTarget,
    replyPreviewLabel,
    quoteJumpingId,
    setMessageSelection,
    messageSelection,
    selectingMessages,
    selectedMessages,
    toggleMessageSelection,
    batchAction,
    setBatchAction,
    addMemberOpen,
    setAddMemberOpen,
    messagingContact,
    messageContact,
    reconnectingAccountId,
    handleReconnectAccount,
    loadingOlder,
    exhaustedThreads,
    loadOlderMessages,
    handleMessagesScroll,
    tags,
    tagDraft,
    setTagDraft,
    tagBusy,
    colorPickerTagId,
    setColorPickerTagId,
    colorPickerAnchorRef,
    tagBarRef,
    applyConversationTags,
    handleCreateTag,
    handleChangeTagColor,
    handleDeleteTag,
    membersResult,
    setMembersResult,
    openMemberProfile,
    messagesContainerRef,
    bottomRef,
    composerRef,
    focusComposer,
    jumpToMessage,
    jumpToQuotedMessage,
    onPhaseARecalled,
    handleSend,
    handleUndo,
    handleReact,
  } = controller;

  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const effectivePhaseAError = phaseAErrorBanner ?? phaseAError;

  return (
    <section
      data-zalo-chat
      className={`${inboxStyles.chat} ${
        className ?? (mobileVisible ? "flex" : "hidden md:flex")
      } relative min-h-0 min-w-0 flex-col rounded-2xl border border-[#E3E9F3] bg-[#F7F9FD] shadow-[0_8px_24px_rgba(15,35,70,0.05)] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#0B1628]/90 dark:shadow-[0_18px_40px_rgba(0,0,0,0.28)]`}
      onDragEnter={(event) => {
        if (!conversation || isViewingOthers || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        dragDepthRef.current += 1;
        setIsDraggingFile(true);
      }}
      onDragOver={(event) => {
        if (!conversation || isViewingOthers || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDraggingFile(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        dragDepthRef.current = 0;
        setIsDraggingFile(false);
        if (!conversation || isViewingOthers || !event.dataTransfer.files.length) return;
        queueZaloFiles(Array.from(event.dataTransfer.files));
      }}
    >
      {isDraggingFile && conversation && !isViewingOthers && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center rounded-2xl border-2 border-dashed border-[#0068FF] bg-[#0068FF]/8 backdrop-blur-[1px] dark:bg-[#0068FF]/15">
          <div className="rounded-xl bg-white px-5 py-3 text-center shadow-lg dark:bg-[#0F1D33]">
            <p className="text-[14px] font-semibold text-[#0068FF] dark:text-[#7CC0FF]">{tz("dropFilesToAttachThemToThisConversation")}</p>
          </div>
        </div>
      )}

      {!conversation ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          {threadLoading ? (
            <>
              <RefreshIcon className="h-7 w-7 animate-spin text-[#0068FF]" />
              <p className="text-sm text-[#52627A] dark:text-[#A3B1C6]">{tz("loadingZaloConversation")}</p>
            </>
          ) : threadLoadError ? (
            <>
              <p role="alert" className="text-sm text-red-600 dark:text-red-300">{threadLoadError}</p>
              <div className="flex gap-3">
                <button type="button" className="rounded-xl border px-3 py-2 text-sm" onClick={onBackMobile}>
                  {tz("backToConversations")}
                </button>
                <button type="button" className="rounded-xl bg-[#0068FF] px-3 py-2 text-sm text-white" onClick={retryThreadLoad}>
                  {tz("retryLoad")}
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F2FF] text-[#0068FF] dark:bg-[#0068FF]/15 dark:text-[#7CC0FF]">
                <InboxIcon className="h-6 w-6" />
              </span>
              <p className="text-[14px] font-medium text-[#52627A] dark:text-[#A3B1C6]">{tz("selectAConversationFromTheList")}</p>
            </>
          )}
        </div>
      ) : (
        <>
          <div
            className="min-h-0 max-h-[25%] shrink-0 overflow-y-auto overscroll-contain"
            aria-label={tz("conversationInformationAndTags")}
          >
            <ChatHeaderShell
              title={conversationDisplayName(conversation)}
              avatar={<ZaloAvatar name={conversationDisplayName(conversation)} url={conversationAvatarUrl(conversation)} fallbackUrl={conversationAvatarFallbackUrl(conversation)} size={9} />}
              source="ZALO"
              onBack={onBackMobile}
              backLabel={tz("backToConversations")}
              onTitleClick={onOpenDetails}
              subtitle={<span className="truncate">
                {viewingMemberLabel && <>{tz("inboxOf")} {viewingMemberLabel} · </>}
                {tz("viaAccount")} {conversation.account.name ?? "Zalo"}
                {conversation.account.status !== "connected" && !isDemoZaloAccount(conversation.account.name) &&
                  ` · ${tz(`accountStatus.${conversation.account.status}`).toLowerCase()}`}
              </span>}
              actions={<>
              <button
                type="button"
                onClick={onToggleImportant}
                title={important ? tz("unmarkAsImportant") : tz("toggleImportant")}
                aria-pressed={important}
                aria-label={tz("toggleImportant")}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                  important
                    ? "border-amber-300 bg-amber-50 text-amber-500 dark:border-amber-400/30 dark:bg-amber-400/10"
                    : "border-[#E3E9F3] bg-white text-[#52627A] hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.32)] dark:hover:text-white"
                }`}
              >
                <Star className="h-4 w-4" fill={important ? "currentColor" : "none"} />
              </button>
              <button
                type="button"
                onClick={onToggleResolved}
                title={resolved ? tz("unmarkAsResolved") : tz("markAsResolved")}
                aria-pressed={resolved}
                aria-label={tz("markAsResolved")}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                  resolved
                    ? "border-emerald-300 bg-emerald-50 text-emerald-600 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300"
                    : "border-[#E3E9F3] bg-white text-[#52627A] hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.32)] dark:hover:text-white"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
              </button>
              {onTogglePin && (
                <button
                  type="button"
                  onClick={onTogglePin}
                  title={isPinned ? tz("unpinConversation") : tz("pinConversation")}
                  aria-pressed={Boolean(isPinned)}
                  aria-label={tz("pinConversation")}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                    isPinned
                      ? "border-amber-300 bg-amber-50 text-amber-500 dark:border-amber-400/30 dark:bg-amber-400/10"
                      : "border-[#E3E9F3] bg-white text-[#52627A] hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.32)] dark:hover:text-white"
                  }`}
                >
                  <Pin className="h-4 w-4" fill={isPinned ? "currentColor" : "none"} />
                </button>
              )}
              {conversation.threadType === "GROUP" && !isViewingOthers && (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setAddMemberOpen((value) => !value)}
                    title={tz("addMembers")}
                    aria-label={tz("addMembers")}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E3E9F3] bg-white text-[#52627A] transition hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.32)] dark:hover:text-white"
                  >
                    <UserPlusIcon className="h-4 w-4" />
                  </button>
                  {addMemberOpen && (
                    <ZaloAddMembersDialog
                      key={conversation.conversationId}
                      conversationId={conversation.conversationId}
                      accountId={conversation.account.accountId}
                      groupId={conversation.threadId}
                      onClose={() => setAddMemberOpen(false)}
                      onAdded={() => {
                        void apiFetch<GroupMembersResponse>(
                          `inbox/zalo/conversations/${encodeURIComponent(conversation.conversationId)}/members`,
                        )
                          .then(setMembersResult)
                          .catch(() => {});
                      }}
                    />
                  )}
                </div>
              )}
              {!isViewingOthers && (
                <button
                  type="button"
                  className={inboxStyles.headerButton}
                  title={tz("manageConversation")}
                  aria-label={tz("manageConversation")}
                  aria-pressed={toolsOpen}
                  onClick={onToggleTools}
                >
                  <Settings2 size={18} strokeWidth={1.75} />
                </button>
              )}
              <button
                type="button"
                className={inboxStyles.headerButton}
                title={tz("searchThisConversation")}
                aria-label={tz("searchThisConversation")}
                aria-pressed={threadSearchOpen}
                onClick={onToggleSearch}
              >
                <Search size={18} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className={inboxStyles.headerButton}
                title={tz("conversationDetails")}
                aria-label={tz("conversationDetails")}
                aria-pressed={detailOpen}
                onClick={onToggleDetails}
              >
                <PanelRight size={19} strokeWidth={1.75} />
              </button>
              </>}
            />

            <div
              ref={tagBarRef}
              className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[#E8EDF5] bg-white px-4 py-2 dark:border-[rgba(120,160,220,0.12)] dark:bg-[#0B1628]/90 sm:px-5"
            >
              {conversation.tags.map((tag) => (
                <span
                  key={tag.id}
                  className="relative inline-flex items-center gap-1 rounded-full py-0.5 pl-1 pr-2 text-[10px] font-semibold text-white"
                  style={{ backgroundColor: tag.color }}
                >
                  <button
                    type="button"
                    onClick={(event) => {
                      colorPickerAnchorRef.current = event.currentTarget;
                      setColorPickerTagId((current) => (current === tag.id ? null : tag.id));
                    }}
                    disabled={tagBusy}
                    title={tz("changeTagColor")}
                    aria-label={tz("changeColorOf", { value1: tag.name })}
                    aria-haspopup="true"
                    aria-expanded={colorPickerTagId === tag.id}
                    className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ring-white/60 transition hover:ring-white"
                  />
                  {tag.name}
                  <button
                    type="button"
                    onClick={() =>
                      void applyConversationTags(
                        conversation.conversationId,
                        conversation.tags
                          .filter((item) => item.id !== tag.id)
                          .map((item) => item.id),
                      )
                    }
                    disabled={tagBusy}
                    aria-label={tz("removeTag", { value1: tag.name })}
                    className="rounded-full hover:bg-black/15"
                  >
                    <CloseIcon className="h-2.5 w-2.5" />
                  </button>

                  {colorPickerTagId === tag.id && (
                    <AnchoredPopover
                      anchorRef={colorPickerAnchorRef}
                      width={160}
                      placement="bottom"
                      align="start"
                      role="menu"
                      className={`${inboxStyles.popover} rounded-xl border border-[#E3E9F3] bg-white p-2 shadow-[0_12px_32px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33]`}
                    >
                      <div className="grid grid-cols-4 gap-1.5">
                        {TAG_COLOR_SWATCHES.map((swatch) => (
                          <button
                            key={swatch}
                            type="button"
                            role="menuitemradio"
                            aria-checked={tag.color.toLowerCase() === swatch.toLowerCase()}
                            aria-label={swatch}
                            onClick={() => void handleChangeTagColor(tag.id, swatch)}
                            className="flex h-6 w-6 items-center justify-center rounded-full transition hover:scale-110"
                            style={{ backgroundColor: swatch }}
                          >
                            {tag.color.toLowerCase() === swatch.toLowerCase() && (
                              <CheckIcon className="h-3.5 w-3.5 text-white" />
                            )}
                          </button>
                        ))}
                      </div>
                      <div className="my-1.5 h-px bg-[#E8EDF5] dark:bg-[rgba(120,160,220,0.12)]" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => void handleDeleteTag(tag)}
                        disabled={tagBusy}
                        className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-left text-[11px] font-semibold text-red-600 transition hover:bg-red-50 disabled:opacity-50 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />{tz("deleteTag")}</button>
                    </AnchoredPopover>
                  )}
                </span>
              ))}

              {tags
                .filter((tag) => !conversation.tags.some((item) => item.id === tag.id))
                .map((tag) => (
                  <span
                    key={tag.id}
                    className="inline-flex items-center gap-0.5 rounded-full border border-dashed py-0.5 pl-2 pr-0.5 text-[10px] font-semibold transition"
                    style={{ borderColor: tag.color, color: tag.color }}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        void applyConversationTags(conversation.conversationId, [
                          ...conversation.tags.map((item) => item.id),
                          tag.id,
                        ])
                      }
                      disabled={tagBusy}
                      className="transition hover:opacity-70"
                    >
                      + {tag.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteTag(tag)}
                      disabled={tagBusy}
                      title={tz("deleteTag")}
                      aria-label={tz("deleteTag2", { value1: tag.name })}
                      className="rounded-full p-0.5 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10"
                    >
                      <TrashIcon className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}

              <input
                type="text"
                value={tagDraft}
                onChange={(event) => setTagDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleCreateTag();
                }}
                placeholder={tz("newTag")}
                disabled={tagBusy}
                className="h-6 w-24 rounded-full border border-[#DCE4F0] bg-transparent px-2.5 text-[10px] text-[#17243D] outline-none transition focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:text-[#E6EDF7]"
              />
            </div>

            {!isViewingOthers && effectivePhaseAError && (
              <p
                role="alert"
                className="bg-amber-50 px-4 py-1.5 text-xs text-amber-700 dark:bg-amber-950/30 dark:text-amber-300"
              >
                {effectivePhaseAError}
              </p>
            )}
            {!isViewingOthers && phaseA?.messagePin?.supported && (
              <ZaloPinsBar
                key={`pins:${conversation.conversationId}`}
                conversationId={conversation.conversationId}
                accountId={conversation.account.accountId}
                version={pinsVersion}
                onLoaded={setPinsState}
                onJump={(messageId) => void jumpToMessage(messageId)}
              />
            )}
          </div>

          {!isViewingOthers && (
            <ZaloThreadFriendBanner
              key={`friend:${conversation.conversationId}`}
              conversation={conversation}
              readOnly={isViewingOthers}
            />
          )}

          {phaseANotice && (
            <p
              role="status"
              className="shrink-0 bg-blue-50 px-4 py-1.5 text-xs text-blue-700 dark:bg-[#111F35] dark:text-[#7CC0FF]"
            >
              {phaseANotice}
            </p>
          )}

          <div
            ref={messagesContainerRef}
            tabIndex={0}
            onScroll={handleMessagesScroll}
            aria-label={tz("messageHistory")}
            className={`${inboxStyles.timeline} min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain bg-[#F7F9FD] dark:bg-[#081325]/60`}
          >
            {!loadingOlder && !exhaustedThreads.has(conversation.conversationId) && (
              <div className="mb-2 text-center">
                <button
                  type="button"
                  onClick={() => void loadOlderMessages(conversation)}
                  className="rounded-full border border-[#E3E9F3] bg-white px-3 py-1.5 text-[11px] font-medium text-[#52627A] transition hover:border-[#C9D8EE] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35] dark:text-[#A3B1C6] dark:hover:text-[#E6EDF7]"
                >{tz("loadOlderMessages")}</button>
              </div>
            )}
            {loadingOlder && (
              <p className="py-2 text-center text-[11px] text-[#8290A8] dark:text-[#6B7A91]">{tz("loadingOlderMessages")}</p>
            )}

            {conversation.messages.length === 0 && (
              <p className="py-12 text-center text-sm text-[#71819A] dark:text-[#A3B1C6]">{tz("noMessagesInThisConversationYet")}</p>
            )}

            {(() => {
              const lastSelfMessageId = [...conversation.messages]
                .reverse()
                .find((item) => item.isFromSelf)?.id;
              const peerHasSeenLastMessage =
                Boolean(lastSelfMessageId) && lastSelfMessageId === conversation.peerSeenMessageId;
              const groupSeenBy =
                conversation.threadType === "GROUP"
                  ? (conversation.seenBy ?? []).filter(
                      (entry) => entry.seenMessageId === lastSelfMessageId,
                    )
                  : [];
              const dayGroups = groupItemsByDay(conversation.messages, (item) => item.sentAt, new Date(), timeLabels);

              return dayGroups.map((dayGroup) => (
                <section key={dayGroup.key} className="flex flex-col">
                  <ZaloDayDivider label={dayGroup.label} />
                  {dayGroup.items.map((message) => (
                    <div
                      key={message.id}
                      id={`zalo-message-${message.messageId}`}
                      data-self={message.isFromSelf}
                      data-group={conversation.threadType === "GROUP"}
                      data-media={Boolean(message.attachment) && !readableMessageText(message)}
                      tabIndex={-1}
                      className={`${inboxStyles.message} flex min-w-0 items-end gap-2 ${
                        message.isFromSelf ? "justify-end" : "justify-start"
                      }`}
                    >
                      {selectingMessages &&
                        !message.isFromSelf &&
                        !message.undoneAt &&
                        !message.pending && (
                          <input
                            type="checkbox"
                            aria-label={tz("selectMessage", { value1: message.messageId })}
                            checked={messageSelection?.ids.includes(message.messageId) ?? false}
                            onChange={() => toggleMessageSelection(message.messageId)}
                            className="h-5 w-5 shrink-0 self-center accent-[#0068FF]"
                          />
                        )}
                      {!message.isFromSelf && (
                        <button
                          type="button"
                          disabled={
                            conversation.threadType === "GROUP" &&
                            !(message.senderId ?? message.from.id)
                          }
                          aria-label={`Xem Profile ${senderDisplayName(message, conversation)}`}
                          onClick={() => {
                            if (conversation.threadType === "GROUP") {
                              openMemberProfile({
                                userId: message.senderId ?? message.from.id!,
                                displayName: senderDisplayName(message, conversation),
                                avatarUrl:
                                  message.senderAvatarUrl ??
                                  message.from.avatarUrl ??
                                  message.senderProfile?.avatarUrl ??
                                  null,
                                sourceAccountId: conversation.account.accountId,
                              });
                            } else {
                              onOpenDetails();
                            }
                          }}
                          className="shrink-0 rounded-full focus-visible:outline-2 focus-visible:outline-[#0068FF]"
                        >
                          <ZaloAvatar
                            name={senderDisplayName(message, conversation)}
                            url={
                              conversation.threadType === "USER"
                                ? conversationAvatarUrl(conversation)
                                : message.senderAvatarUrl ??
                                  message.from.avatarUrl ??
                                  message.senderProfile?.avatarUrl ??
                                  null
                            }
                            fallbackUrl={
                              conversation.threadType === "USER"
                                ? conversationAvatarFallbackUrl(conversation)
                                : null
                            }
                            size={9}
                          />
                        </button>
                      )}
                      <div
                        className={`${inboxStyles.messageBody} min-w-0 ${
                          selectingMessages ? "max-w-[calc(100%-8rem)]" : "max-w-[calc(100%-6rem)]"
                        } sm:max-w-[80%] [overflow-wrap:anywhere]`}
                      >
                        <p
                          className={`${inboxStyles.senderName} mb-1 text-[11px] text-[#8290A8] dark:text-[#6B7A91] ${
                            message.isFromSelf ? "text-right" : ""
                          }`}
                        >
                          <button
                            type="button"
                            disabled={
                              conversation.threadType === "GROUP" &&
                              !(message.senderId ?? message.from.id)
                            }
                            onClick={() => {
                              if (conversation.threadType === "GROUP") {
                                openMemberProfile({
                                  userId: message.senderId ?? message.from.id!,
                                  displayName: senderDisplayName(message, conversation),
                                  avatarUrl:
                                    message.senderAvatarUrl ??
                                    message.from.avatarUrl ??
                                    message.senderProfile?.avatarUrl ??
                                    null,
                                  sourceAccountId: conversation.account.accountId,
                                });
                              } else {
                                onOpenDetails();
                              }
                            }}
                            className="text-left hover:underline"
                          >
                            {senderDisplayName(message, conversation)}
                          </button>
                        </p>
                        {message.undoneAt ? (
                          <div
                            className={`rounded-2xl border border-dashed px-4 py-2.5 text-[13px] italic leading-6 ${
                              message.isFromSelf
                                ? "rounded-br-sm border-[#9DC6FF] text-[#71819A] dark:border-[rgba(120,160,220,0.3)] dark:text-[#A3B1C6]"
                                : "rounded-bl-sm border-[#DCE4F0] text-[#71819A] dark:border-[rgba(120,160,220,0.2)] dark:text-[#A3B1C6]"
                            }`}
                          >{tz("messageWasRecalled")}</div>
                        ) : (
                          <ZaloMessageActions
                            message={message}
                            conversationId={conversation.conversationId}
                            accountId={conversation.account.accountId}
                            connected={Boolean(conversation.account.connected)}
                            destinations={mode === "omnichannel" ? undefined : forwardDestinations}
                            capabilities={phaseA}
                            readOnly={isViewingOthers}
                            senderName={senderDisplayName(message, conversation)}
                            pinned={
                              pinsState.conversationId === conversation.conversationId &&
                              pinsState.ids.includes(message.messageId)
                            }
                            busy={sending || Boolean(message.pending)}
                            onReply={() => {
                              setReplyTarget({ conversationId: conversation.conversationId, message });
                              controller.setSendError(null);
                              focusComposer();
                            }}
                            onReaction={() => setReactionPickerFor(message.messageId)}
                            onSelect={() => toggleMessageSelection(message.messageId)}
                            onRecalled={onPhaseARecalled}
                            onPinsChanged={() => setPinsVersion((value) => value + 1)}
                            onNotice={(notice) => setPhaseANotice(notice)}
                            onDone={focusComposer}
                            className={`${
                              message.messageType === "chat.sticker" ? "" : inboxStyles.bubble
                            } group/bubble relative text-[13.5px] leading-6 ${
                              message.pending || undoingId === message.messageId ? "opacity-60" : ""
                            } ${
                              message.messageType === "chat.sticker"
                                ? "bg-transparent"
                                : message.isFromSelf
                                  ? "rounded-[18px] rounded-br-[6px] bg-[#0068FF] px-4 py-2.5 text-white shadow-[0_6px_16px_rgba(0,104,255,0.18)]"
                                  : "rounded-[18px] rounded-bl-[6px] bg-white px-4 py-2.5 text-[#17243D] shadow-sm ring-1 ring-[#E3E9F3] dark:bg-[#111F35] dark:text-[#E6EDF7] dark:ring-[rgba(120,160,220,0.16)]"
                            }`}
                          >
                            {message.quotedMessage && (
                              <button
                                type="button"
                                aria-label={tz("goToTheQuotedMessage")}
                                disabled={!message.quotedMessage.msgId || Boolean(quoteJumpingId)}
                                className="mb-2 block w-full rounded-lg border-l-2 border-current bg-black/5 p-2 text-left text-xs disabled:opacity-60 dark:bg-white/5"
                                onClick={() => void jumpToQuotedMessage(message)}
                              >
                                <span className="block font-semibold">
                                  {quoteJumpingId === message.messageId
                                    ? tz("findingOriginalMessage")
                                    : (() => {
                                        const original = conversation.messages.find(
                                          (item) => item.id === String(message.quotedMessage?.msgId),
                                        );
                                        return original
                                          ? senderDisplayName(original, conversation)
                                          : tz("quote");
                                      })()}
                                </span>
                                <span className="line-clamp-2">
                                  {typeof message.quotedMessage.content === "string"
                                    ? message.quotedMessage.content
                                    : message.quotedMessage.content?.title ?? tz("attachmentPreview")}
                                </span>
                              </button>
                            )}
                            {readableMessageText(message) && (
                              <p className="whitespace-pre-wrap break-words">{renderMessageText(message)}</p>
                            )}
                            {message.messageType === "chat.voice" ? (
                              <ZaloVoicePlayer
                                messageId={message.messageId}
                                voice={message.voice}
                                readOnly={isViewingOthers}
                              />
                            ) : message.call ? (
                              <ZaloCallCard call={message.call} />
                            ) : message.attachment || zaloContactCard(message) ? (
                              <MessageAttachment
                                messageId={message.messageId}
                                readOnly={isViewingOthers}
                                attachment={message.attachment}
                                messageType={message.messageType}
                                contactCard={zaloContactCard(message)}
                                onMessageContact={messageContact}
                                messagingContact={messagingContact}
                              />
                            ) : (
                              (!readableMessageText(message) ||
                                message.messageType === "chat.sticker") && (
                                <p className="whitespace-pre-wrap break-words opacity-70">
                                  {message.messageType === "chat.sticker"
                                    ? "[Sticker]"
                                    : tz("noTextContent")}
                                </p>
                              )
                            )}
                            {readableMessageText(message) &&
                              messageLinks(message.message).map((url) => (
                                <MessageLinkPreview
                                  key={url}
                                  url={url}
                                  isFromSelf={message.isFromSelf}
                                />
                              ))}
                            {!message.isFromSelf && (
                              <time
                                className={inboxStyles.bubbleTime}
                                dateTime={message.sentAt}
                                title={formatDate(message.sentAt)}
                              >
                                {formatMessageTime(message.sentAt)}
                              </time>
                            )}
                            {reactionPickerFor === message.messageId && (
                              <InboxDialog
                                label={tz("reactOnZalo")}
                                onClose={() => setReactionPickerFor(null)}
                              >
                                <div className="grid grid-cols-5 gap-2 sm:grid-cols-7">
                                  {REACTION_OPTIONS.map((option) => (
                                    <button
                                      key={option.icon}
                                      type="button"
                                      title={tz(`reactions.${option.icon}`)}
                                      aria-label={tz(`reactions.${option.icon}`)}
                                      disabled={
                                        reactingId === message.messageId ||
                                        !canAttemptSend(conversation.account.status)
                                      }
                                      onClick={() => void handleReact(message, option.icon)}
                                      className="flex h-11 w-11 items-center justify-center rounded-full text-base transition hover:scale-110 hover:bg-[#F4F7FC] dark:hover:bg-[#111F35]"
                                    >
                                      {option.emoji}
                                    </button>
                                  ))}
                                </div>
                              </InboxDialog>
                            )}
                            {isViewingOthers && message.isFromSelf && (
                              <button
                                type="button"
                                onClick={() => void handleUndo(message)}
                                disabled={undoingId === message.messageId}
                                aria-label={tz("recallMessage")}
                                className="mt-1 rounded-lg p-2 text-xs"
                              >{tz("recallMessage")}</button>
                            )}
                          </ZaloMessageActions>
                        )}
                        {message.reactions.length > 0 && (
                          <div
                            className={`mt-1 flex flex-wrap gap-1 ${
                              message.isFromSelf ? "justify-end" : "justify-start"
                            }`}
                          >
                            {groupReactions(message.reactions).map((group) => (
                              <button
                                key={group.icon}
                                type="button"
                                title={
                                  group.includesSelf
                                    ? tz("clickToRemoveYourReaction", { value1: group.senderNames.join(", ") })
                                    : tz("clickToAddThisReaction", { value1: group.senderNames.join(", ") })
                                }
                                disabled={
                                  reactingId === message.messageId ||
                                  !canAttemptSend(conversation.account.status)
                                }
                                onClick={() => void handleReact(message, group.icon)}
                                className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[11px] transition hover:border-[#9DC6FF] hover:bg-[#EAF2FF] disabled:cursor-wait disabled:opacity-60 dark:hover:border-[#0068FF]/50 dark:hover:bg-[#0068FF]/15 ${
                                  group.includesSelf
                                    ? "border-[#9DC6FF] bg-[#EAF2FF] dark:border-[#0068FF]/50 dark:bg-[#0068FF]/15"
                                    : "border-[#E3E9F3] bg-[#F4F7FC] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35]"
                                }`}
                              >
                                <span>{emojiForReactionIcon(group.icon)}</span>
                                <span>{group.count}</span>
                              </button>
                            ))}
                            <button
                              type="button"
                              title={tz("seeWhoReacted")}
                              aria-label={tz("seeWhoReacted")}
                              onClick={() => setReactionDetailsFor(message.messageId)}
                              className="inline-flex items-center justify-center rounded-full border border-[#E3E9F3] bg-[#F4F7FC] px-1.5 py-0.5 text-[11px] text-[#71819A] transition hover:border-[#9DC6FF] hover:text-[#17243D] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35] dark:text-[#A3B1C6] dark:hover:text-[#E6EDF7]"
                            >
                              …
                            </button>
                            {reactionDetailsFor === message.messageId && (
                              <InboxDialog
                                label={tz("peopleWhoReacted")}
                                onClose={() => setReactionDetailsFor(null)}
                              >
                                <div className="space-y-3">
                                  {groupReactions(message.reactions).map((group) => (
                                    <div key={group.icon}>
                                      <p className="mb-1 text-sm font-semibold">
                                        {emojiForReactionIcon(group.icon)} {group.count}
                                      </p>
                                      <ul className="space-y-0.5 text-sm text-[#52627A] dark:text-[#A3B1C6]">
                                        {group.senderNames.map((name, index) => (
                                          <li key={`${name}-${index}`}>{name}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  ))}
                                </div>
                              </InboxDialog>
                            )}
                          </div>
                        )}
                        <p
                          className={`${inboxStyles.messageTime} mt-1 text-[10px] text-[#8290A8] dark:text-[#6B7A91] ${
                            message.isFromSelf ? "text-right" : ""
                          }`}
                        >
                          {message.pending ? (
                            <span className="inline-flex items-center gap-1">
                              <RefreshIcon className="h-2.5 w-2.5 animate-spin" />{tz("sending2")}</span>
                          ) : undoingId === message.messageId ? (
                            <span className="inline-flex items-center gap-1">
                              <RefreshIcon className="h-2.5 w-2.5 animate-spin" />{tz("recalling")}</span>
                          ) : (
                            formatMessageTime(message.sentAt)
                          )}
                          {message.isFromSelf &&
                            message.id === lastSelfMessageId &&
                            conversation.threadType !== "GROUP" &&
                            peerHasSeenLastMessage &&
                            tz("seen")}
                        </p>
                        {message.isFromSelf &&
                          message.id === lastSelfMessageId &&
                          groupSeenBy.length > 0 && (
                            <div className="mt-1 flex items-center justify-end gap-1">
                              <div className="flex -space-x-1.5">
                                {groupSeenBy.slice(0, 5).map((entry) => (
                                  <SeenByAvatar key={entry.memberId} entry={entry} />
                                ))}
                              </div>
                              <span
                                className="text-[10px] text-[#8290A8] dark:text-[#6B7A91]"
                                title={groupSeenBy
                                  .map((entry) => entry.name ?? tz("member"))
                                  .join(", ")}
                              >{tz("seenBy")}{" "}
                                {groupSeenBy.length <= 2
                                  ? groupSeenBy.map((entry) => entry.name ?? tz("member")).join(", ")
                                  : tz("people", { value1: groupSeenBy.length })}
                              </span>
                            </div>
                          )}
                      </div>
                      {selectingMessages &&
                        message.isFromSelf &&
                        !message.undoneAt &&
                        !message.pending && (
                          <input
                            type="checkbox"
                            aria-label={tz("selectMessage", { value1: message.messageId })}
                            checked={messageSelection?.ids.includes(message.messageId) ?? false}
                            onChange={() => toggleMessageSelection(message.messageId)}
                            className="h-5 w-5 shrink-0 self-center accent-[#0068FF]"
                          />
                        )}
                    </div>
                  ))}
                </section>
              ));
            })()}
            <div ref={bottomRef} />
          </div>

          {selectingMessages && (
            <ZaloSelectionBar
              messages={selectedMessages}
              onClose={() => {
                setMessageSelection(null);
                setBatchAction(null);
              }}
              onCopy={() => {
                void navigator.clipboard
                  .writeText(selectedMessages.map((message) => message.message).join("\n\n"))
                  .then(() => setPhaseANotice(tz("selectedMessagesCopied")))
                  .catch(() => setPhaseANotice(tz("yourBrowserDidNotAllowCopying")));
              }}
              canForward={
                !isViewingOthers &&
                Boolean(conversation.account.connected) &&
                selectedMessages.every((message) => canForwardMessage(message, phaseA))
              }
              canDelete={
                !isViewingOthers &&
                Boolean(conversation.account.connected) &&
                Boolean(phaseA?.deleteOnlyMe?.supported)
              }
              onForward={() =>
                setBatchAction({
                  conversationId: conversation.conversationId,
                  type: "forward",
                  messages: selectedMessages,
                })
              }
              onDelete={() =>
                setBatchAction({
                  conversationId: conversation.conversationId,
                  type: "ONLY_ME",
                  messages: selectedMessages,
                })
              }
            />
          )}

          {batchAction?.conversationId === conversation.conversationId && batchAction.messages[0] && (
            <ZaloMessageActions
              key={`${conversation.conversationId}:${batchAction.type}:${batchAction.messages
                .map((message) => message.messageId)
                .join(",")}`}
              message={batchAction.messages[0]}
              batchMessages={batchAction.messages}
              batchAction={batchAction.type}
              conversationId={conversation.conversationId}
              accountId={conversation.account.accountId}
              connected={Boolean(conversation.account.connected)}
              destinations={mode === "omnichannel" ? undefined : forwardDestinations}
              capabilities={phaseA}
              pinned={false}
              busy={sending}
              senderName={tz("messagesSelected", { value1: batchAction.messages.length })}
              onReply={() => {}}
              onReaction={() => {}}
              onSelect={() => {}}
              onRecalled={onPhaseARecalled}
              onPinsChanged={() => {}}
              onNotice={setPhaseANotice}
              onDone={focusComposer}
              onBatchClose={() => setBatchAction(null)}
            />
          )}

          {replyPreviewLabel && (
            <div className="flex shrink-0 items-center gap-3 border-t border-[#E3E9F3] bg-[#EFF5FF] px-4 py-2 text-xs dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35]">
              <button
                type="button"
                aria-label={tz("goToTheMessageBeingRepliedTo")}
                onClick={() => {
                  if (controller.replyTarget) {
                    void jumpToMessage(controller.replyTarget.message.messageId);
                  }
                }}
                className="min-w-0 flex-1 border-l-2 border-[#0068FF] pl-2 text-left text-[#17243D] dark:text-[#E6EDF7]"
              >
                <span className="block font-semibold">{tz("reply")} {replyPreviewLabel.sender}</span>
                <span className="block truncate text-[#52627A] dark:text-[#A3B1C6]">
                  {replyPreviewLabel.text}
                </span>
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => {
                  setReplyTarget(null);
                  focusComposer();
                }}
                aria-label={tz("cancelReply")}
                className="p-2 text-[#52627A] hover:text-[#17243D] dark:text-[#A3B1C6] dark:hover:text-[#E6EDF7]"
              >
                ✕
              </button>
            </div>
          )}

          {isDemoZaloAccount(conversation.account.name) ? (
            <div className="border-t border-blue-100 bg-blue-50 px-5 py-4 text-sm text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">{tz("localSampleDataForTestingFiltersAndLinks")}</div>
          ) : (
            <ZaloChatComposer
              onVoice={isViewingOthers ? undefined : onOpenVoiceTool}
              conversationId={conversation.conversationId}
              accountId={conversation.account.accountId}
              onSent={() => {
                void refreshActiveConversation(conversation.conversationId);
              }}
              composerRef={composerRef}
              draft={draft}
              onDraftChange={setDraft}
              mentions={draftMentions}
              onMentionsChange={setDraftMentions}
              mentionCandidates={
                conversation.threadType === "GROUP" &&
                membersResult?.conversationId === conversation.conversationId
                  ? membersResult.members
                  : []
              }
              onSend={() => void handleSend()}
              onFocus={() => {
                if (
                  isViewingOthers ||
                  !needsManualReconnect(conversation.account.status) ||
                  reconnectingAccountId === conversation.account.accountId
                ) {
                  return;
                }
                composerRef.current?.blur();
                void handleReconnectAccount(conversation.account.accountId);
              }}
              sending={sending || fileSendingConversationId === conversation.conversationId}
              sendError={sendError}
              connected={conversation.account.status === "connected"}
              reconnecting={
                conversation.account.status === "reconnecting" ||
                (!isViewingOthers && reconnectingAccountId === conversation.account.accountId)
              }
              attachment={attachment}
              attachmentPreviewUrl={attachmentPreview}
              onRemoveAttachment={clearAttachment}
              queuedFiles={fileQueues[conversation.conversationId] ?? []}
              onQueueFiles={queueZaloFiles}
              onRemoveQueuedFile={removeQueuedFile}
              onRetryFile={(id) => {
                const entry = fileQueues[conversation.conversationId]?.find(
                  (item) => item.id === id && item.status === "failed" && item.retryable,
                );
                if (entry) void sendFileEntries(conversation, [entry]);
              }}
              onCheckFile={(id) => void checkFileStatus(conversation, id)}
              onSendFiles={() =>
                void sendFileEntries(
                  conversation,
                  (fileQueues[conversation.conversationId] ?? []).filter(
                    (entry) => entry.status === "pending",
                  ),
                )
              }
              maxFiles={phaseA?.multiFileSend?.maxFiles ?? 0}
              fileActionsDisabled={isViewingOthers}
              stickerAccountId={conversation.account.accountId}
              stickerConversationId={conversation.conversationId}
              stickerDisabled={isViewingOthers}
              onStickerSent={() => void refreshActiveConversation(conversation.conversationId)}
              onStickerError={(notice) => setPhaseANotice(notice)}
            />
          )}
        </>
      )}
    </section>
  );
}
