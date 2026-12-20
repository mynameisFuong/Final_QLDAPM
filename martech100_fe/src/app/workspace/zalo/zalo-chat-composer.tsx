"use client";

import { ZaloFileQueue } from "./zalo-file-queue";
import { ZaloComposerTools } from "./zalo-composer-tools";
import styles from "./zalo-inbox.module.css";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import { useAutosizeTextarea } from "@/app/components/use-autosize-textarea";

import {
  type ChangeEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslations } from "next-intl";
import {
  LuFile,
  LuImage,
  LuLoaderCircle,
  LuSendHorizontal,
  LuSmile,
  LuSticker,
  LuMic,
} from "react-icons/lu";
import { AttachmentPreview } from "@/app/workspace/facebook/inbox/attachment-preview";
import { COMPOSER_PASTE_ATTRIBUTE } from "@/app/workspace/facebook/inbox/clipboard-image";
import type { QueuedZaloFile } from "./zalo-phase-a-state";
import { ZaloStickerPicker } from "./zalo-phase-a";
import { shouldSubmitZaloKey } from "./zalo-inbox-state";

const EMOJIS = [
  "😀",
  "😄",
  "😂",
  "🥰",
  "😍",
  "😘",
  "😊",
  "😉",
  "😎",
  "🤔",
  "😢",
  "😭",
  "😡",
  "👍",
  "👎",
  "👏",
  "🙏",
  "💪",
  "❤️",
  "🎉",
  "🔥",
  "✨",
  "✅",
  "💯",
] as const;

const STICKERS_BASE = [
  { emoji: "👋", labelKey: "stickerHello", keywords: ["xin chao", "chao", "hello", "hi", "👋"] },
  { emoji: "👍", labelKey: "stickerAgree", keywords: ["ok", "okay", "dong y", "duoc", "👍"] },
  { emoji: "❤️", labelKey: "stickerLove", keywords: ["yeu", "love", "tim", "❤️", "❤"] },
  { emoji: "😂", labelKey: "stickerLaugh", keywords: ["haha", "cuoi", "vui", "😂"] },
  { emoji: "🥰", labelKey: "stickerCute", keywords: ["cute", "dang yeu", "thuong", "🥰"] },
  { emoji: "😢", labelKey: "stickerSad", keywords: ["buon", "sad", "khoc", "😢"] },
  { emoji: "🙏", labelKey: "stickerThanks", keywords: ["cam on", "thanks", "thank", "🙏"] },
  { emoji: "🎉", labelKey: "stickerCongrats", keywords: ["chuc mung", "congrats", "party", "🎉"] },
] as const;

const MAX_ROWS = 5;
const LINE_HEIGHT = 22;
const VERTICAL_PADDING = 20;
const MAX_MENTION_MATCHES = 8;

export type ZaloMentionSpan = { pos: number; uid: string; len: number };
export type ZaloMentionCandidate = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
};

/**
 * Finds an in-progress "@query" ending at `caret`, the way Slack/Discord
 * trigger a mention: the "@" must start the line or follow whitespace, and
 * nothing but the query itself (no whitespace) sits between it and the caret.
 */
function findMentionTrigger(text: string, caret: number): { start: number; query: string } | null {
  let i = caret - 1;
  while (i >= 0 && text[i] !== "@" && !/\s/.test(text[i])) i -= 1;
  if (i < 0 || text[i] !== "@") return null;
  const before = text[i - 1];
  if (before !== undefined && !/\s/.test(before)) return null;
  return { start: i, query: text.slice(i + 1, caret) };
}

/**
 * Drops any mention whose recorded span no longer reads "@<that member's
 * name>" in the current text — e.g. the user deleted or edited it. Positions
 * aren't re-derived by scanning the whole string: an edit earlier in the
 * text can shift a still-intact mention out from under its old `pos`, and
 * that's treated as "no longer trustworthy" rather than guessed at — it just
 * stops being highlighted, which is a safe degradation, not a data bug.
 */
function revalidateMentions(
  text: string,
  mentions: ZaloMentionSpan[],
  candidates: ZaloMentionCandidate[],
): ZaloMentionSpan[] {
  return mentions.filter((mention) => {
    const name = candidates.find((candidate) => candidate.userId === mention.uid)?.displayName;
    if (!name) return false;
    return text.slice(mention.pos, mention.pos + mention.len) === `@${name}`;
  });
}

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("vi")
    .trim();
}

function suggestionsForDraft(draft: string) {
  const normalized = normalizeSearch(draft);
  if (!normalized) return [];

  const lastWords = normalized.split(/\s+/).slice(-2).join(" ");
  return STICKERS_BASE.filter((sticker) =>
    sticker.keywords.some((keyword) => {
      const normalizedKeyword = normalizeSearch(keyword);
      return (
        normalized.endsWith(normalizedKeyword) ||
        lastWords.includes(normalizedKeyword) ||
        normalizedKeyword.startsWith(lastWords)
      );
    }),
  );
}

function ComposerButton({
  active = false,
  disabled = false,
  label,
  onClick,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  label: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={styles.toolButton}
    >
      {children}
    </button>
  );
}

export function ZaloChatComposer({
  composerRef,
  draft,
  onDraftChange,
  onSend,
  onFocus,
  sending,
  sendError,
  connected,
  reconnecting,
  attachment,
  attachmentPreviewUrl,
  onRemoveAttachment,
  queuedFiles,
  onQueueFiles,
  onRemoveQueuedFile,
  onRetryFile,
  onCheckFile,
  onSendFiles,
  maxFiles,
  fileActionsDisabled,
  conversationId,
  accountId,
  onSent,
  stickerAccountId,
  stickerConversationId,
  stickerDisabled,
  onStickerSent,
  onStickerError,
  onVoice,
  mentions,
  onMentionsChange,
  mentionCandidates,
}: {
  conversationId: string;
  accountId: string;
  onSent: () => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onFocus: () => void;
  sending: boolean;
  sendError: string | null;
  connected: boolean;
  reconnecting: boolean;
  attachment: File | null;
  attachmentPreviewUrl: string | null;
  onRemoveAttachment: () => void;
  queuedFiles: QueuedZaloFile[];
  onQueueFiles: (files: File[]) => void;
  onRemoveQueuedFile: (id: string) => void;
  onRetryFile: (id: string) => void;
  onCheckFile: (id: string) => void;
  onSendFiles: () => void;
  maxFiles: number;
  /** Sending multiple files has no admin-as-member API yet — hide the trigger rather than let it fail. */
  fileActionsDisabled?: boolean;
  stickerAccountId: string;
  stickerConversationId: string;
  /** Sticker send has no admin-as-member API yet either — same reasoning as `fileActionsDisabled`. */
  stickerDisabled?: boolean;
  onStickerSent: () => void;
  onStickerError: (message: string) => void;
  onVoice?: () => void;
  /** Spans already recorded for the current `draft` — kept in the parent so a send can read them back. */
  mentions: ZaloMentionSpan[];
  onMentionsChange: (mentions: ZaloMentionSpan[]) => void;
  /** Group members "@" can match — empty for a 1-1 thread, where Zalo has no one to mention. */
  mentionCandidates: ZaloMentionCandidate[];
}) {
  const tz = useTranslations("inbox.zaloTools");
  const t = useTranslations("workspaceZaloDashboard.composer");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);
  const emojiWrapRef = useRef<HTMLDivElement>(null);
  const stickerWrapRef = useRef<HTMLDivElement>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [toolsBlocked, setToolsBlocked] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [selectedSticker, setSelectedSticker] = useState(0);
  const [keyboardSelectingSticker, setKeyboardSelectingSticker] = useState(false);
  const matchedStickers = useMemo(() => suggestionsForDraft(draft), [draft]);
  const visibleStickers = stickerOpen ? [...STICKERS_BASE] : matchedStickers;
  const showStickerTray = visibleStickers.length > 0;

  const mentionWrapRef = useRef<HTMLDivElement>(null);
  const [mentionTrigger, setMentionTrigger] = useState<{ start: number; query: string } | null>(null);
  const [selectedMention, setSelectedMention] = useState(0);
  const mentionMatches = useMemo(() => {
    if (!mentionTrigger || mentionCandidates.length === 0) return [];
    const query = normalizeSearch(mentionTrigger.query);
    return mentionCandidates
      .filter((candidate) => normalizeSearch(candidate.displayName ?? "").includes(query))
      .slice(0, MAX_MENTION_MATCHES);
  }, [mentionCandidates, mentionTrigger]);
  const showMentionTray = mentionTrigger !== null && mentionMatches.length > 0;
  // Reconnecting happens silently in the background (see selectConversation
  // in the dashboard) — the chat screen stays usable the whole time instead
  // of blocking on a "connecting..." state; `handleSend` already retries
  // through a brief reconnect window.
  const controlsDisabled = sending || (!connected && !reconnecting);

  useAutosizeTextarea(
    composerRef,
    `${draft}:${connected}:${reconnecting}`,
    LINE_HEIGHT * MAX_ROWS + VERTICAL_PADDING,
  );

  useEffect(() => {
    if (attachment) return;
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (mediaInputRef.current) mediaInputRef.current.value = "";
  }, [attachment]);

  useEffect(() => {
    if (!emojiOpen && !stickerOpen) return;

    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (emojiWrapRef.current?.contains(target) || stickerWrapRef.current?.contains(target)) return;
      setEmojiOpen(false);
      setStickerOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setEmojiOpen(false);
      setStickerOpen(false);
      composerRef.current?.focus();
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [emojiOpen, stickerOpen, composerRef]);

  useEffect(() => {
    if (!mentionTrigger) return;
    const dismiss = (event: PointerEvent) => {
      if (mentionWrapRef.current?.contains(event.target as Node)) return;
      setMentionTrigger(null);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [mentionTrigger]);

  const focusAt = (caret: number) => {
    requestAnimationFrame(() => {
      const textarea = composerRef.current;
      if (!textarea) return;
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(caret, caret);
    });
  };

  const insertText = (value: string, closePickers = false) => {
    const textarea = composerRef.current;
    const start = textarea?.selectionStart ?? draft.length;
    const end = textarea?.selectionEnd ?? draft.length;
    const next = `${draft.slice(0, start)}${value}${draft.slice(end)}`;
    onDraftChange(next);
    if (closePickers) {
      setEmojiOpen(false);
      setStickerOpen(false);
      setKeyboardSelectingSticker(false);
    }
    focusAt(start + value.length);
  };

  const chooseSticker = (index: number) => {
    const sticker = visibleStickers[index];
    if (!sticker) return;
    insertText(`${sticker.emoji} `, true);
  };

  const chooseMention = (candidate: ZaloMentionCandidate) => {
    if (!mentionTrigger) return;
    const name = candidate.displayName ?? t("defaultUserName");
    const inserted = `@${name} `;
    const { start } = mentionTrigger;
    const end = start + 1 + mentionTrigger.query.length;
    const delta = inserted.length - (end - start);
    const next = `${draft.slice(0, start)}${inserted}${draft.slice(end)}`;
    // Earlier mentions are untouched (the replaced range starts at or after
    // the caret); anything after it shifts by however the length changed.
    const shifted = mentions
      .filter((mention) => mention.pos + mention.len <= start)
      .concat(
        mentions
          .filter((mention) => mention.pos >= end)
          .map((mention) => ({ ...mention, pos: mention.pos + delta })),
      );
    onMentionsChange(
      [...shifted, { pos: start, uid: candidate.userId, len: `@${name}`.length }].sort(
        (a, b) => a.pos - b.pos,
      ),
    );
    onDraftChange(next);
    setMentionTrigger(null);
    focusAt(start + inserted.length);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (showMentionTray && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      setSelectedMention((current) => {
        const direction = event.key === "ArrowDown" ? 1 : -1;
        return (current + direction + mentionMatches.length) % mentionMatches.length;
      });
      return;
    }

    if (
      showMentionTray &&
      (event.key === "Enter" || event.key === "Tab") &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      chooseMention(mentionMatches[selectedMention] ?? mentionMatches[0]);
      return;
    }

    if (event.key === "Escape" && mentionTrigger) {
      event.preventDefault();
      setMentionTrigger(null);
      return;
    }

    if (showStickerTray && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      setKeyboardSelectingSticker(true);
      setSelectedSticker((current) => {
        const direction = event.key === "ArrowRight" ? 1 : -1;
        return (current + direction + visibleStickers.length) % visibleStickers.length;
      });
      return;
    }

    if (event.key === "Enter" && keyboardSelectingSticker && showStickerTray && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      chooseSticker(selectedSticker % visibleStickers.length);
      return;
    }

    if (
      event.key === "Enter" &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      if (
        !toolsBlocked &&
        shouldSubmitZaloKey(
          event.key,
          event.shiftKey,
          event.nativeEvent.isComposing,
          event.repeat,
        )
      )
        onSend();
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    onQueueFiles(files);
    event.target.value = "";
    focusAt(draft.length);
  };

  return (
    <div className={`${styles.composer} relative max-h-[60%] min-w-0 shrink-0 overflow-y-auto overscroll-contain`}>
      {showMentionTray && (
        <AnchoredPopover
          anchorRef={composerRef}
          width={320}
          placement="top"
          align="start"
          role="listbox"
          aria-label={t("mentionSuggestionsAriaLabel")}
          className="rounded-xl border border-[#E3E9F3] bg-white/98 p-1.5 shadow-[0_-10px_28px_rgba(15,35,70,0.08)] backdrop-blur dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0B1628]/98"
        >
          <div ref={mentionWrapRef}>
          {mentionMatches.map((candidate, index) => (
            <button
              key={candidate.userId}
              type="button"
              role="option"
              aria-selected={selectedMention === index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseMention(candidate)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition ${
                selectedMention === index
                  ? "bg-[#E8F2FF] dark:bg-blue-500/15"
                  : "hover:bg-[#F1F5FB] dark:hover:bg-white/8"
              }`}
            >
              {candidate.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- Zalo avatar CDN URL is dynamic
                <img src={candidate.avatarUrl} alt="" className="h-6 w-6 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-[11px] font-bold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300">
                  {(candidate.displayName ?? t("defaultAvatarLetter")).charAt(0).toLocaleUpperCase("vi")}
                </span>
              )}
              <span className="truncate text-[#17243D] dark:text-[#E6EDF7]">
                {candidate.displayName ?? t("defaultUserName")}
              </span>
            </button>
          ))}
          </div>
        </AnchoredPopover>
      )}
      {showStickerTray && (
        <AnchoredPopover anchorRef={stickerWrapRef} width={480} placement="top" align="start"
          className="border-t border-[#E3E9F3] bg-white/98 px-3 py-2 shadow-[0_-10px_28px_rgba(15,35,70,0.08)] backdrop-blur dark:border-[rgba(120,160,220,0.18)] dark:bg-[#0B1628]/98"
          role="listbox"
          aria-label={stickerOpen ? t("stickerPanelAriaLabelOpen") : t("stickerPanelAriaLabelSuggested")}
        >
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <p className="text-[11px] font-semibold text-[#52627A] dark:text-[#A3B1C6]">
              {stickerOpen ? t("stickerPanelAriaLabelOpen") : t("stickerPanelAriaLabelSuggested")}
            </p>
            <p className="hidden text-[10px] text-[#8290A8] dark:text-[#6B7A91] sm:block">
              {t("stickerKeyboardHint")}
            </p>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-0.5">
            {visibleStickers.map((sticker, index) => (
              <button
                key={`${sticker.labelKey}-${index}`}
                type="button"
                role="option"
                aria-selected={keyboardSelectingSticker && selectedSticker === index}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseSticker(index)}
                className={`flex min-w-16 flex-col items-center gap-1 rounded-xl border px-2 py-1.5 transition hover:-translate-y-0.5 hover:border-[#9DC6FF] hover:bg-[#F4F8FF] focus-visible:outline-2 focus-visible:outline-[#0068FF] dark:hover:bg-[#0068FF]/15 ${
                  keyboardSelectingSticker && selectedSticker === index
                    ? "border-[#0068FF] bg-[#E8F2FF] dark:bg-[#0068FF]/20"
                    : "border-[#E3E9F3] dark:border-[rgba(120,160,220,0.16)]"
                }`}
              >
                <span className="text-[30px] leading-8" aria-hidden="true">
                  {sticker.emoji}
                </span>
                <span className="max-w-20 truncate text-[10px] text-[#52627A] dark:text-[#A3B1C6]">
                  {t(sticker.labelKey)}
                </span>
              </button>
            ))}
          </div>
        </AnchoredPopover>
      )}

      {sendError && (
        <p
          className="mx-3 mt-2 rounded-lg bg-red-50 px-3 py-1.5 text-[12px] text-red-600 dark:bg-red-500/10 dark:text-red-300 sm:mx-4"
          role="alert"
        >
          {sendError}
        </p>
      )}

      <div className={styles.composerToolbar} role="toolbar" aria-label={tz("composerTools")}>
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp,video/mp4"
          multiple
          className="hidden"
          tabIndex={-1}
          onChange={handleFileChange}
        />
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          tabIndex={-1}
          onChange={handleFileChange}
        />

        <div ref={emojiWrapRef} className="relative">
          <ComposerButton
            label={t("emojiLabel")}
            active={emojiOpen}
            disabled={controlsDisabled}
            onClick={() => {
              setEmojiOpen((open) => !open);
            }}
          >
            <LuSmile className="h-[18px] w-[18px]" aria-hidden="true" />
          </ComposerButton>
          {emojiOpen && (
            <AnchoredPopover
              anchorRef={emojiWrapRef}
              width={272}
              placement="top"
              align="start"
              className={`${styles.popover} p-2`}
            >
              <div className="grid grid-cols-5 gap-0.5 sm:grid-cols-8">
                {EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => insertText(emoji)}
                    aria-label={t("insertEmoji", { emoji })}
                    className="flex h-11 w-full items-center justify-center rounded-lg text-[18px] transition hover:bg-[#EEF4FF] sm:h-8 sm:w-8 focus-visible:outline-2 focus-visible:outline-[#0068FF] dark:hover:bg-white/8"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </AnchoredPopover>
          )}
        </div>

        <div ref={stickerWrapRef}>
          <ComposerButton
            label={t("quickStickerLabel")}
            active={stickerOpen}
            disabled={controlsDisabled}
            onClick={() => {
              setStickerOpen((open) => !open);
              setEmojiOpen(false);
              setSelectedSticker(0);
              setKeyboardSelectingSticker(false);
            }}
          >
            <LuSticker className="h-[18px] w-[18px]" aria-hidden="true" />
          </ComposerButton>
        </div>

        {!stickerDisabled && (
          <ZaloStickerPicker
            accountId={stickerAccountId}
            conversationId={stickerConversationId}
            disabled={controlsDisabled}
            onSent={onStickerSent}
            onNotice={onStickerError}
          />
        )}

        <ComposerButton
          label={fileActionsDisabled ? t("mediaDisabled") : t("mediaLabel")}
          disabled={controlsDisabled || fileActionsDisabled}
          onClick={() => mediaInputRef.current?.click()}
        >
          <LuImage className="h-[18px] w-[18px]" aria-hidden="true" />
        </ComposerButton>
        <ComposerButton
          label={fileActionsDisabled ? t("fileDisabled") : t("fileLabel")}
          disabled={controlsDisabled || fileActionsDisabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <LuFile className="h-[18px] w-[18px]" aria-hidden="true" />
        </ComposerButton>
        {onVoice && <ComposerButton label={tz("voiceMessages")} disabled={controlsDisabled || fileActionsDisabled} onClick={onVoice}><LuMic className="h-[18px] w-[18px]" aria-hidden="true" /></ComposerButton>}
        <ZaloComposerTools
          key={conversationId}
          conversationId={conversationId}
          accountId={accountId}
          disabled={controlsDisabled || Boolean(fileActionsDisabled)}
          draft={draft}
          onDraftChange={onDraftChange}
          composerRef={composerRef}
          onSent={onSent}
          onQueueFiles={onQueueFiles}
          onBlockedChange={setToolsBlocked}
        />
      </div>

      <div className={styles.composerInput}>
        <ZaloFileQueue
          entries={queuedFiles}
          maxFiles={maxFiles}
          busy={sending || toolsBlocked}
          connected={connected && !reconnecting}
          onRemove={onRemoveQueuedFile}
          onRetry={onRetryFile}
          onCheck={onCheckFile}
          onSend={onSendFiles}
          onAdd={() => fileInputRef.current?.click()}
        />
        {attachment && (
          <AttachmentPreview
            file={attachment}
            previewUrl={attachmentPreviewUrl}
            onRemove={onRemoveAttachment}
          />
        )}
        <div className="flex items-end gap-2">
          <textarea
            ref={composerRef}
            value={draft}
            onChange={(event) => {
              const next = event.target.value;
              onDraftChange(next);
              setSelectedSticker(0);
              setKeyboardSelectingSticker(false);
              const trigger =
                mentionCandidates.length > 0
                  ? findMentionTrigger(next, event.target.selectionStart ?? next.length)
                  : null;
              setMentionTrigger(trigger);
              setSelectedMention(0);
              const revalidated = revalidateMentions(next, mentions, mentionCandidates);
              if (revalidated.length !== mentions.length) onMentionsChange(revalidated);
            }}
            onFocus={onFocus}
            onKeyDown={handleKeyDown}
            {...{ [COMPOSER_PASTE_ATTRIBUTE]: "true" }}
            aria-label={t("messageAriaLabel")}
            aria-keyshortcuts="Enter Shift+Enter"
            placeholder={
              connected || reconnecting
                ? t("placeholderConnected")
                : t("placeholderDisconnected")
            }
            rows={1}
            className="block min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-[#E3E9F3] bg-[#F4F7FC] px-3.5 py-2.5 text-base sm:text-[13px] leading-[22px] text-[#17243D] outline-none transition placeholder:text-[#8290A8] focus:border-[#0068FF]/60 focus:bg-white focus:ring-4 focus:ring-[#0068FF]/10 disabled:cursor-wait disabled:opacity-60 dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35] dark:text-[#E6EDF7] dark:placeholder:text-[#6B7A91] dark:focus:border-[#0068FF]/60 dark:focus:bg-[#111F35]"
          />
          <button
            type="button"
            onClick={onSend}
            disabled={
              sending ||
              toolsBlocked ||
              (!draft.trim() && !attachment) ||
              controlsDisabled
            }
            aria-label={t("sendMessageAriaLabel")}
            title={t("sendTitle")}
            className={`${styles.sendButton} flex shrink-0 items-center justify-center transition disabled:cursor-not-allowed`}
          >
            {sending ? (
              <LuLoaderCircle
                className="h-[18px] w-[18px] animate-spin"
                aria-hidden="true"
              />
            ) : (
              <LuSendHorizontal
                className="h-[18px] w-[18px]"
                aria-hidden="true"
              />
            )}
          </button>
        </div>
        <p className={`${styles.composerHint} mt-1.5 px-1 text-[10px] text-[#8290A8] dark:text-[#6B7A91]`}>
          {t("composerHint")}
        </p>
      </div>
    </div>
  );
}
