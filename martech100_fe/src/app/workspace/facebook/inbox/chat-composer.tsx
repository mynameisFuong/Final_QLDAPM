"use client";

import { AnchoredPopover } from "@/app/components/anchored-popover";
import { useAutosizeTextarea } from "@/app/components/use-autosize-textarea";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useTranslations } from "next-intl";
import { LuImage, LuPaperclip, LuSend, LuSmile, LuSticker } from "react-icons/lu";
import { emojiToStickerFile, STICKERS } from "./attachment-utils";
import { AttachmentPreviewList } from "./attachment-preview";
import { useDismiss } from "./chat-popover";
import { COMPOSER_PASTE_ATTRIBUTE } from "./clipboard-image";
import { ui } from "./inbox-model";

const EMOJIS = [
  "😀", "😁", "😂", "😊", "😍", "🥰", "😘", "😉",
  "🤗", "🤔", "😅", "😢", "😮", "🙏", "👍", "👌",
  "👏", "💪", "🎉", "❤️", "💙", "🔥", "✨", "✅",
];

const LINE_HEIGHT = 22;
const VERTICAL_PADDING = 26;
const MAX_ROWS = 5;

const toolButton =
  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E3E9F3] bg-white text-[#52627A] transition hover:border-[#C9D8EE] hover:text-[#17243D] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-[#E3E9F3] disabled:hover:text-[#52627A] dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:hover:border-[rgba(120,160,220,0.32)] dark:hover:text-white dark:disabled:hover:border-[rgba(120,160,220,0.16)] dark:disabled:hover:text-[#A3B1C6]";

export function ChatComposer({
  draft,
  onDraftChange,
  onSend,
  sending,
  uploading,
  sendError,
  canReply,
  attachments,
  attachmentPreviewUrls,
  onAttach,
  onRemoveAttachment,
  onSendSticker,
}: {
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  /** True while a file is being uploaded — distinct from `sending` (plain text has nothing to upload). */
  uploading: boolean;
  sendError: string | null;
  /** False when the recipient id is unknown. */
  canReply: boolean;
  /** Staged files (from the picker, a drop, or a clipboard paste), sent with the next message. */
  attachments: File[];
  attachmentPreviewUrls: Array<string | null>;
  /** Returns a rejection reason (e.g. "too large"), or null when accepted. */
  onAttach: (file: File) => string | null;
  onRemoveAttachment: (index: number) => void;
  /** A sticker is sent the instant it's picked — no staging, no caption. */
  onSendSticker: (file: File) => void;
}) {
  const t = useTranslations("inbox.chatComposer");
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const emojiWrapRef = useRef<HTMLDivElement>(null);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const stickerWrapRef = useRef<HTMLDivElement>(null);
  const stickerButtonRef = useRef<HTMLButtonElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [sendingSticker, setSendingSticker] = useState(false);
  // `sendingSticker` (React state) only disables the popover after the next
  // render — the popover item itself isn't disabled, and pickSticker closes
  // the popover as its first line but the item can still be in the DOM for
  // that same tick, so a double-fired click (fast double-click, some touch
  // browsers) can call pickSticker twice before either state update commits,
  // sending the sticker to Facebook for real twice. This ref is checked and
  // set synchronously to make that impossible.
  const stickerInFlightRef = useRef(false);
  useDismiss(emojiOpen, setEmojiOpen, emojiWrapRef, emojiButtonRef);
  useDismiss(stickerOpen, setStickerOpen, stickerWrapRef, stickerButtonRef);

  const inputDisabled = sending || !canReply;
  // A file on its own is a valid message, so only an empty draft AND no
  // attachment disables sending.
  const sendDisabled = sending || (!draft.trim() && attachments.length === 0) || !canReply;

  // The parent clears `attachments` after a successful send; clear the native
  // inputs too so picking the same file(s) again still fires onChange.
  useEffect(() => {
    if (attachments.length > 0) return;
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (imageInputRef.current) imageInputRef.current.value = "";
  }, [attachments.length]);

  const acceptFiles = (files: FileList | File[]) => {
    const reasons: string[] = [];
    for (const file of Array.from(files)) {
      const reason = onAttach(file);
      if (reason) reasons.push(`${file.name}: ${reason}`);
    }
    setAttachError(reasons.length > 0 ? reasons.join(" · ") : null);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files?.length) acceptFiles(event.target.files);
    event.target.value = "";
  };

  const removeAttachment = (index: number) => {
    setAttachError(null);
    onRemoveAttachment(index);
  };

  const pickSticker = async (emoji: string) => {
    if (stickerInFlightRef.current) return;
    stickerInFlightRef.current = true;
    setStickerOpen(false);
    setSendingSticker(true);
    try {
      const file = await emojiToStickerFile(emoji);
      onSendSticker(file);
    } catch {
      setAttachError(t("stickerFailed"));
    } finally {
      stickerInFlightRef.current = false;
      setSendingSticker(false);
    }
  };

  useAutosizeTextarea(textareaRef, draft, LINE_HEIGHT * MAX_ROWS + VERTICAL_PADDING);

  const insertEmoji = (emoji: string) => {
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? draft.length;
    const end = textarea?.selectionEnd ?? draft.length;
    onDraftChange(`${draft.slice(0, start)}${emoji}${draft.slice(end)}`);
    const caret = start + emoji.length;
    requestAnimationFrame(() => {
      const element = textareaRef.current;
      if (!element) return;
      element.focus();
      element.setSelectionRange(caret, caret);
    });
  };

  return (
    <div className={`shrink-0 border-t px-3 py-3 sm:px-4 ${ui.divider}`}>
      {sendError && (
        <p className="mb-2 rounded-lg bg-red-50 px-3 py-1.5 text-[12px] text-red-600 dark:bg-red-500/10 dark:text-red-300" role="alert">
          {sendError}
        </p>
      )}
      {attachError && (
        <p className="mb-2 rounded-lg bg-amber-50 px-3 py-1.5 text-[12px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" role="alert">
          {attachError}
        </p>
      )}
      {!canReply && (
        <p className={`mb-2 text-[12px] ${ui.textMuted}`}>
          {t("cannotReply")}
        </p>
      )}
      {attachments.length > 0 && (
        <AttachmentPreviewList
          files={attachments}
          previewUrls={attachmentPreviewUrls}
          onRemove={removeAttachment}
        />
      )}
      <div className="flex flex-wrap items-end gap-2 @sm:flex-nowrap">
        <div className="flex w-full shrink-0 items-center gap-1.5 pb-1 @sm:w-auto sm:gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            tabIndex={-1}
            onChange={handleFileChange}
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            tabIndex={-1}
            onChange={handleFileChange}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={inputDisabled}
            title={t("attachFile")}
            aria-label={t("attachFile")}
            className={`${toolButton} ${ui.focusRing}`}
          >
            <LuPaperclip className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={inputDisabled}
            title={t("sendImage")}
            aria-label={t("sendImage")}
            className={`${toolButton} ${ui.focusRing}`}
          >
            <LuImage className="h-[18px] w-[18px]" aria-hidden="true" />
          </button>
          <div ref={stickerWrapRef} className="relative">
            <button
              ref={stickerButtonRef}
              type="button"
              disabled={inputDisabled || sendingSticker}
              onClick={() => setStickerOpen((open) => !open)}
              aria-label={t("sticker")}
              title={t("sticker")}
              aria-haspopup="true"
              aria-expanded={stickerOpen}
              className={`${toolButton} ${ui.focusRing} ${
                stickerOpen ? "border-[#1877F2]! text-[#1877F2]! dark:text-[#7FB2FF]!" : ""
              }`}
            >
              <LuSticker className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            {stickerOpen && (
              <div
                role="dialog"
                aria-label={t("sticker")}
                className="absolute bottom-full left-0 z-30 mb-2 w-[272px] rounded-2xl border border-[#E3E9F3] bg-white p-2 shadow-[0_16px_40px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1B2E] dark:shadow-[0_18px_44px_rgba(0,0,0,0.45)]"
              >
                <div className="grid grid-cols-4 gap-1">
                  {STICKERS.map((sticker) => (
                    <button
                      key={sticker}
                      type="button"
                      onClick={() => void pickSticker(sticker)}
                      aria-label={t("sendStickerNamed", { emoji: sticker })}
                      className={`flex h-14 w-14 items-center justify-center rounded-lg text-[34px] transition hover:bg-[#EEF4FF] dark:hover:bg-white/8 ${ui.focusRing}`}
                    >
                      {sticker}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div ref={emojiWrapRef} className="relative">
            <button
              ref={emojiButtonRef}
              type="button"
              disabled={inputDisabled}
              onClick={() => setEmojiOpen((open) => !open)}
              aria-label={t("insertEmoji")}
              title={t("emoji")}
              aria-haspopup="true"
              aria-expanded={emojiOpen}
              className={`${toolButton} ${ui.focusRing} ${
                emojiOpen ? "border-[#1877F2]! text-[#1877F2]! dark:text-[#7FB2FF]!" : ""
              }`}
            >
              <LuSmile className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
            {emojiOpen && (
              <AnchoredPopover anchorRef={emojiWrapRef} width={272} placement="top" align="start"
                role="dialog"
                aria-label={t("emoji")}
                className="rounded-2xl border border-[#E3E9F3] bg-white p-2 shadow-[0_16px_40px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0F1B2E] dark:shadow-[0_18px_44px_rgba(0,0,0,0.45)]"
              >
                <div className="grid grid-cols-5 gap-0.5 sm:grid-cols-8">
                  {EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => insertEmoji(emoji)}
                      aria-label={t("insertEmojiNamed", { emoji })}
                      className={`flex h-11 w-full items-center justify-center rounded-lg text-[18px] transition hover:bg-[#EEF4FF] sm:h-8 sm:w-8 dark:hover:bg-white/8 ${ui.focusRing}`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </AnchoredPopover>
            )}
          </div>
        </div>

        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onSend();
            }
          }}
          {...{ [COMPOSER_PASTE_ATTRIBUTE]: "true" }}
          disabled={inputDisabled}
          placeholder={t("messagePlaceholder")}
          aria-label={t("messageContent")}
          rows={1}
          className={`block min-h-12 min-w-0 flex-1 resize-none rounded-xl px-4 py-[13px] text-[14px] leading-[22px] outline-none transition placeholder:text-[#8290A8] focus:border-[#8DB8F8] focus:ring-4 focus:ring-[#1877F2]/10 disabled:cursor-not-allowed disabled:opacity-60 dark:placeholder:text-[#6B7A91] dark:focus:border-[rgba(91,155,255,0.55)] ${ui.inset} ${ui.textPrimary}`}
        />

        <button
          type="button"
          onClick={onSend}
          disabled={sendDisabled}
          aria-label={uploading ? t("uploading") : t("sendMessage")}
          title={uploading ? t("uploading") : t("sendMessage")}
          className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${ui.primaryButton} ${ui.focusRing}`}
        >
          {sending ? (
            <span className="h-[18px] w-[18px] animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
          ) : (
            <LuSend className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>
      {uploading && (
        <p className={`mt-1.5 text-[11.5px] ${ui.textMuted}`} role="status">
          {t("uploading")}
        </p>
      )}
    </div>
  );
}
