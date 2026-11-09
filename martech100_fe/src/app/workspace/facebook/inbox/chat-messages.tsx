"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  LuCheck,
  LuDownload,
  LuExternalLink,
  LuLink2,
  LuMessageSquareDashed,
} from "react-icons/lu";
import { AttachmentTypeIcon } from "./attachment-icon";
import { formatFileSize, resolveAttachmentUrl } from "./attachment-utils";
import { ImageLightbox, type LightboxImage } from "./image-lightbox";
import {
  avatarTone,
  extractLinks,
  formatDateTime,
  formatMessageTime,
  groupMessagesByDay,
  initials,
  ui,
  type InboxConversation,
  type MessageAttachment,
  type InboxMessage,
} from "./inbox-model";

/** Distance (px) from the bottom under which new messages keep the view pinned. */
const STICK_THRESHOLD = 120;
/** Distance (px) from the top that triggers loading the previous page. */
const LOAD_OLDER_THRESHOLD = 80;

export function ChatMessages({
  conversation,
  canLoadOlder = false,
  loadingOlder = false,
  onLoadOlder,
}: {
  conversation: InboxConversation;
  /** More messages exist on the server than are loaded locally. */
  canLoadOlder?: boolean;
  loadingOlder?: boolean;
  /** Only 20 messages load by default; scrolling to the top fetches the previous page. */
  onLoadOlder?: () => void;
}) {
  const t = useTranslations("inbox.chatMessages");
  const tTime = useTranslations("inbox.time");
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  /** Set right before prepending older messages, so the viewport stays on the same message instead of jumping. */
  const pendingScrollRestoreRef = useRef<{ scrollHeight: number; scrollTop: number } | null>(null);
  const messages = conversation.messages;
  const lastMessage = messages.at(-1);
  const lastMessageId = lastMessage?.id;
  const lastFromPage = lastMessage?.isFromPage;
  const firstMessageId = messages[0]?.id;
  const isEmpty = messages.length === 0;

  // Every image/sticker in the thread is one shared gallery for the
  // lightbox's prev/next — not just the ones in the message that was clicked.
  const galleryImages = useMemo<Array<LightboxImage & { attachmentId: string }>>(
    () =>
      messages.flatMap((message) =>
        (message.attachments ?? [])
          .filter((attachment) => attachment.type === "image" || attachment.type === "sticker")
          .map((attachment) => ({
            attachmentId: attachment.id,
            url: resolveAttachmentUrl(attachment.url),
            name: attachment.name,
          })),
      ),
    [messages],
  );
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const openImage = (attachmentId: string) => {
    const index = galleryImages.findIndex((image) => image.attachmentId === attachmentId);
    if (index >= 0) setLightboxIndex(index);
  };

  // The parent keys this component by conversation id, so the first run is
  // "conversation opened" and later runs are "message added at the tail".
  // Keyed on the tail id so prepending older messages never yanks the view down.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    if (stickToBottomRef.current || lastFromPage) {
      element.scrollTop = element.scrollHeight;
      stickToBottomRef.current = true;
    }
  }, [lastMessageId, lastFromPage]);

  // After older messages are prepended, keep the same message under the
  // viewport by restoring scrollTop relative to the new, larger scrollHeight.
  useLayoutEffect(() => {
    const pending = pendingScrollRestoreRef.current;
    const element = scrollRef.current;
    if (!pending || !element) return;
    pendingScrollRestoreRef.current = null;
    element.scrollTop = element.scrollHeight - pending.scrollHeight + pending.scrollTop;
  }, [firstMessageId]);

  // A load that brought nothing back leaves no position to restore.
  useEffect(() => {
    if (!loadingOlder) pendingScrollRestoreRef.current = null;
  }, [loadingOlder]);

  // The list can mount while hidden (mobile list view) or get resized (window,
  // composer growing); keep it pinned to the bottom unless the user scrolled up.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stickToBottomRef.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [isEmpty]);

  const handleScroll = () => {
    const element = scrollRef.current;
    if (!element) return;
    stickToBottomRef.current =
      element.scrollHeight - element.scrollTop - element.clientHeight < STICK_THRESHOLD;

    if (element.scrollTop < LOAD_OLDER_THRESHOLD && canLoadOlder && !loadingOlder && onLoadOlder) {
      pendingScrollRestoreRef.current = {
        scrollHeight: element.scrollHeight,
        scrollTop: element.scrollTop,
      };
      onLoadOlder();
    }
  };

  if (isEmpty) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-[#F7F9FD] p-8 text-center dark:bg-[#081325]/60">
        <span className={`flex h-12 w-12 items-center justify-center rounded-2xl ${ui.inset} text-[#1877F2] dark:text-[#5B9BFF]`}>
          <LuMessageSquareDashed className="h-5 w-5" aria-hidden="true" />
        </span>
        <div>
          <p className={`text-[14px] font-semibold ${ui.textPrimary}`}>{t("emptyTitle")}</p>
          <p className={`mt-1 text-[13px] ${ui.textMuted}`}>{t("emptyDescription")}</p>
        </div>
      </div>
    );
  }

  const groups = groupMessagesByDay(messages, new Date(), tTime);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="min-h-0 flex-1 overflow-y-auto bg-[#F7F9FD] px-4 py-5 sm:px-6 dark:bg-[#081325]/60"
      aria-live="polite"
      aria-label={t("ariaLabel", { name: conversation.customer.name })}
    >
      <div className="flex flex-col gap-5">
        {loadingOlder && (
          <p className={`text-center text-[12px] ${ui.textMuted}`} role="status">
            {t("loadingOlder")}
          </p>
        )}
        {groups.map((group) => (
          <section key={group.key} className="flex flex-col gap-3">
            <div className="flex justify-center">
              <span
                className={`rounded-full px-3.5 py-1 text-[12px] font-medium ${ui.inset} ${ui.textSecondary}`}
              >
                {group.label}
              </span>
            </div>
            {group.messages.map((message, index) => {
              const next = group.messages[index + 1];
              const previous = group.messages[index - 1];
              return (
                <MessageRow
                  key={message.id}
                  message={message}
                  customerName={conversation.customer.name}
                  continuesRun={previous?.isFromPage === message.isFromPage}
                  lastInRun={next?.isFromPage !== message.isFromPage}
                  onOpenImage={openImage}
                />
              );
            })}
          </section>
        ))}
      </div>

      {lightboxIndex !== null && (
        <ImageLightbox
          images={galleryImages}
          index={lightboxIndex}
          onIndexChange={setLightboxIndex}
          onClose={() => setLightboxIndex(null)}
        />
      )}
    </div>
  );
}

function MessageRow({
  message,
  customerName,
  continuesRun,
  lastInRun,
  onOpenImage,
}: {
  message: InboxMessage;
  customerName: string;
  continuesRun: boolean;
  lastInRun: boolean;
  onOpenImage: (attachmentId: string) => void;
}) {
  const t = useTranslations("inbox.chatMessages");
  const tTime = useTranslations("inbox.time");
  const time = formatMessageTime(message.createdTime);
  const links = dedupeLinks(extractLinks(message.message)).slice(0, 2);
  const spacing = continuesRun ? "-mt-1.5" : "";
  const attachments = message.attachments ?? [];
  const hasText = (message.message ?? "").trim().length > 0;

  if (message.isFromPage) {
    return (
      <div className={`flex justify-end ${spacing}`}>
        <div className="flex max-w-[85%] flex-col items-end gap-1.5 @md:max-w-[70%]">
          {attachments.length > 0 && (
            <AttachmentBlock attachments={attachments} onOpenImage={onOpenImage} />
          )}
          {hasText && (
            <div
              className={`whitespace-pre-wrap break-words rounded-[18px] bg-[#1877F2] bg-linear-to-br from-[#1877F2] to-[#1F6FEB] px-4 py-2 text-[14px] leading-[22px] text-white shadow-[0_6px_16px_rgba(24,119,242,0.18)] [overflow-wrap:anywhere] dark:shadow-[0_6px_18px_rgba(24,119,242,0.22)] ${
                lastInRun ? "rounded-br-[6px]" : "rounded-r-[8px]"
              }`}
            >
              {message.message}
            </div>
          )}
          {links.map((link) => (
            <LinkPreview key={link.url} url={link.url} host={link.host} />
          ))}
          {lastInRun && time && (
            <span
              className={`flex items-center gap-1 pr-1 text-[12px] ${ui.textMuted}`}
              title={t("sentAt", { time: formatDateTime(message.createdTime, tTime) })}
            >
              {time}
              <LuCheck className="h-3.5 w-3.5 text-[#1877F2] dark:text-[#5B9BFF]" aria-label={t("sent")} />
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex items-end gap-2.5 ${spacing}`}>
      {lastInRun ? (
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ring-1 ${avatarTone(customerName)}`}
          aria-hidden="true"
        >
          {initials(customerName)}
        </span>
      ) : (
        <span className="w-8 shrink-0" aria-hidden="true" />
      )}
      <div className="flex min-w-0 max-w-[85%] flex-col items-start gap-1.5 @md:max-w-[70%]">
        {attachments.length > 0 && (
          <AttachmentBlock attachments={attachments} onOpenImage={onOpenImage} />
        )}
        {hasText && (
          <div className="flex max-w-full items-end gap-2">
            <div
              className={`min-w-0 whitespace-pre-wrap break-words rounded-[18px] border border-[#E3E9F3] bg-white px-4 py-2 text-[14px] leading-[22px] text-[#17243D] shadow-[0_2px_6px_rgba(15,35,70,0.04)] [overflow-wrap:anywhere] dark:border-[rgba(120,160,220,0.14)] dark:bg-[#16243A] dark:text-[#E6EDF7] dark:shadow-none ${
                lastInRun ? "rounded-bl-[6px]" : "rounded-l-[8px]"
              }`}
            >
              {message.message}
            </div>
            {time && links.length === 0 && (
              <time
                className={`shrink-0 pb-1 text-[12px] ${ui.textMuted}`}
                dateTime={message.createdTime}
                title={formatDateTime(message.createdTime, tTime)}
              >
                {time}
              </time>
            )}
          </div>
        )}
        {links.map((link) => (
          <LinkPreview key={link.url} url={link.url} host={link.host} />
        ))}
        {time && (links.length > 0 || (!hasText && attachments.length > 0)) && (
          <time
            className={`pl-1 text-[12px] ${ui.textMuted}`}
            dateTime={message.createdTime}
            title={formatDateTime(message.createdTime, tTime)}
          >
            {time}
          </time>
        )}
      </div>
    </div>
  );
}

function AttachmentBlock({
  attachments,
  onOpenImage,
}: {
  attachments: MessageAttachment[];
  onOpenImage: (attachmentId: string) => void;
}) {
  const stickers = attachments.filter((attachment) => attachment.type === "sticker");
  const images = attachments.filter((attachment) => attachment.type === "image");
  const others = attachments.filter(
    (attachment) => attachment.type !== "sticker" && attachment.type !== "image",
  );

  return (
    <div className="flex flex-col gap-1.5">
      {stickers.map((sticker) => (
        <button
          key={sticker.id}
          type="button"
          onClick={() => onOpenImage(sticker.id)}
          className={`block h-[140px] w-[140px] rounded-lg ${ui.focusRing}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- remote/local attachment url, unknown dimensions */}
          <img src={resolveAttachmentUrl(sticker.url)} alt={sticker.name ?? "sticker"} className="h-full w-full object-contain" />
        </button>
      ))}
      {images.length > 0 && (
        <div className={`grid max-w-[280px] gap-1 ${images.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
          {images.map((image) => (
            <button
              key={image.id}
              type="button"
              onClick={() => onOpenImage(image.id)}
              className={`overflow-hidden rounded-lg border border-black/5 dark:border-white/10 ${ui.focusRing}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- remote/local attachment url, unknown dimensions */}
              <img src={resolveAttachmentUrl(image.url)} alt={image.name ?? ""} className="aspect-square w-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {others.map((attachment) => (
        <OtherAttachment key={attachment.id} attachment={attachment} />
      ))}
    </div>
  );
}

function OtherAttachment({ attachment }: { attachment: MessageAttachment }) {
  const t = useTranslations("inbox.chatMessages");
  const url = resolveAttachmentUrl(attachment.url);

  if (attachment.type === "video") {
    return <video controls className="max-w-[280px] rounded-lg" src={url} />;
  }
  if (attachment.type === "audio") {
    return <audio controls className="max-w-[260px]" src={url} />;
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      download={attachment.name}
      className={`flex w-[min(100%,280px)] items-center gap-3 rounded-xl p-2.5 ${ui.inset} ${ui.focusRing}`}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E8F1FF] text-[#1877F2] dark:bg-[#1877F2]/15 dark:text-[#5B9BFF]">
        <AttachmentTypeIcon mimeType={attachment.mimeType} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[13px] font-semibold ${ui.textPrimary}`}>
          {attachment.name ?? t("attachedFile")}
        </span>
        {attachment.size != null && (
          <span className={`block text-[11px] ${ui.textMuted}`}>{formatFileSize(attachment.size)}</span>
        )}
      </span>
      <LuDownload className={`h-4 w-4 shrink-0 ${ui.textMuted}`} aria-hidden="true" />
    </a>
  );
}

function dedupeLinks(links: Array<{ url: string; host: string }>) {
  const seen = new Set<string>();
  return links.filter((link) => {
    if (seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  });
}

function LinkPreview({ url, host }: { url: string; host: string }) {
  const t = useTranslations("inbox.chatMessages");
  return (
    <div
      className={`flex w-full min-w-0 items-center gap-3 rounded-xl p-2.5 sm:w-[min(100%,440px)] ${ui.inset}`}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#E8F1FF] text-[#1877F2] dark:bg-[#1877F2]/15 dark:text-[#5B9BFF]">
        <LuLink2 className="h-[18px] w-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block truncate text-[13px] font-semibold ${ui.textPrimary}`}>{host}</span>
        <span className={`block truncate text-[12px] ${ui.textMuted}`} title={url}>
          {url}
        </span>
      </span>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className={`flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#C9DBF7] bg-white px-2.5 text-[12px] font-semibold text-[#1877F2] transition hover:border-[#1877F2] dark:border-[rgba(91,155,255,0.35)] dark:bg-[#0B1628] dark:text-[#7FB2FF] dark:hover:border-[#5B9BFF] ${ui.focusRing}`}
      >
        {t("openLink")}
        <LuExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
      </a>
    </div>
  );
}
