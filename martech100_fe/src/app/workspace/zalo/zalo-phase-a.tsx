"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/api-client";
import { isConfirmedZaloAction } from "./zalo-inbox-state";

export type ZaloStickerSummary = {
  id: number;
  cateId: number;
  type: number;
  text: string | null;
  previewUrl: string | null;
  staticUrl: string | null;
};

const STICKER_SEARCH_DEBOUNCE_MS = 350;

export type PhaseACapabilities = {
  recallEveryone?: { supported: boolean };
  deleteOnlyMe?: { supported: boolean };
  forwardText?: { supported: boolean };
  messagePin?: { supported: boolean; mode: string };
  reply?: { supported: boolean };
  reaction?: { supported: boolean };
  reminders?: { supported: boolean };
  multiFileSend?: { supported: boolean; maxFiles: number; maxFileBytes: number; maxTotalBytes: number; allowedMimeTypes: string[] };
};

export type MessagePin = {
  pinId: string; messageId: string; message: string | null;
  sentAt: string; location: { conversationId: string; messageId: string };
};

export { ZaloMessageActions } from "./zalo-message-actions";

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

/**
 * Real Zalo sticker picker: search-as-you-type against the account's own
 * sticker lookup (Zalo has no "browse all packs" API — see
 * `getStickerCatalog`'s capabilities flag — so without a query this just
 * shows whatever stickers this nick has already seen/sent, via the same
 * endpoint). Sending goes straight to Zalo; there is no admin-as-member
 * route for it yet, so the caller hides/disables this when viewing another
 * member's inbox.
 */
export function ZaloStickerPicker({
  accountId,
  conversationId,
  disabled,
  onSent,
  onNotice,
}: {
  accountId: string;
  conversationId: string;
  disabled: boolean;
  onSent: () => void;
  onNotice: (message: string) => void;
}) {
  const t = useTranslations("workspaceZalo.phaseA");
  const wrapRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<ZaloStickerSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (wrapRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ accountId, limit: "24" });
    if (query.trim()) params.set("q", query.trim());
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      apiFetch<{ items: ZaloStickerSummary[] }>(
        `inbox/zalo/stickers?${params.toString()}`,
        { signal: controller.signal },
      )
        .then((data) => setItems(data.items))
        .catch((caught) => {
          if (!controller.signal.aborted)
            setError(caught instanceof Error ? caught.message : t("stickerLoadError"));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, query.trim() ? STICKER_SEARCH_DEBOUNCE_MS : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [open, query, accountId]);

  const send = async (sticker: ZaloStickerSummary) => {
    if (sendingId !== null) return;
    setSendingId(sticker.id);
    try {
      const result = await apiFetch(
        `inbox/zalo/conversations/${encodeURIComponent(conversationId)}/stickers`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            requestId: crypto.randomUUID(),
            id: sticker.id,
            cateId: sticker.cateId,
            type: sticker.type,
          }),
        },
      );
      if (!isConfirmedZaloAction(result, "sticker")) {
        throw new Error(t("stickerNotConfirmed"));
      }
      setOpen(false);
      onSent();
    } catch (caught) {
      onNotice(caught instanceof Error ? caught.message : t("stickerSendError"));
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        aria-label={t("stickerZalo")}
        title={t("stickerZalo")}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068FF] disabled:cursor-not-allowed disabled:opacity-35 ${
          open
            ? "bg-[#E8F2FF] text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300"
            : "text-[#52627A] hover:bg-[#F4F7FC] hover:text-[#0068FF] dark:text-[#A3B1C6] dark:hover:bg-[#111F35] dark:hover:text-[#7CC0FF]"
        }`}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-[18px] w-[18px]" aria-hidden="true">
          <path d="M15 8h.01" />
          <path d="M11.9 3a1 1 0 0 0-1 1v5a2 2 0 0 1-2 2H4a1 1 0 0 0-1 1v.1A9 9 0 1 0 11.9 3Z" />
        </svg>
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-72 rounded-2xl border border-[#E3E9F3] bg-white p-2 shadow-[0_16px_40px_rgba(15,35,70,0.16)] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0B1628]">
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("stickerSearchPlaceholder")}
            aria-label={t("stickerSearchPlaceholder")}
            className="mb-2 w-full rounded-lg border border-[#DCE4F0] bg-transparent px-2.5 py-1.5 text-xs outline-none focus:border-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35]"
          />
          {error && <p role="alert" className="mb-2 text-xs text-red-600">{error}</p>}
          {!error && (
            <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto">
              {items.map((sticker) => (
                <button
                  key={sticker.id}
                  type="button"
                  disabled={sendingId !== null}
                  onClick={() => void send(sticker)}
                  title={sticker.text ?? t("stickerFallback")}
                  aria-label={sticker.text ?? t("sendStickerFallback")}
                  className="flex h-16 w-16 items-center justify-center rounded-lg transition hover:bg-[#F1F5FB] disabled:cursor-wait disabled:opacity-60 dark:hover:bg-white/8"
                >
                  {sendingId === sticker.id ? (
                    <Spinner />
                  ) : sticker.previewUrl || sticker.staticUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- Zalo sticker CDN URL is dynamic
                    <img
                      src={sticker.previewUrl ?? sticker.staticUrl ?? undefined}
                      alt={sticker.text ?? t("stickerFallback")}
                      className="h-14 w-14 object-contain"
                    />
                  ) : (
                    <span className="text-[10px] text-slate-500">[{t("stickerFallback")}]</span>
                  )}
                </button>
              ))}
            </div>
          )}
          {!loading && !error && items.length === 0 && (
            <p className="py-6 text-center text-xs text-slate-500">
              {query.trim() ? t("noMatchingSticker") : t("typeToSearchSticker")}
            </p>
          )}
          {loading && <p className="py-2 text-center text-xs text-slate-500">{t("loadingEllipsis")}</p>}
        </div>
      )}
    </div>
  );
}

export function ZaloPinsBar({ conversationId, accountId, version, onJump, onLoaded }: { conversationId: string; accountId: string; version: number; onJump: (messageId: string) => void; onLoaded: Dispatch<SetStateAction<{ conversationId: string; ids: string[] }>> }) {
  const t = useTranslations("workspaceZalo.phaseA");
  const [pins, setPins] = useState<MessagePin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    apiFetch<{ sourceAccountId: string; items: MessagePin[] }>(`inbox/zalo/conversations/${encodeURIComponent(conversationId)}/pins?limit=100`, { signal: controller.signal })
      .then((data) => { if (data.sourceAccountId !== accountId) throw new Error(t("pinSourceMismatch")); setPins(data.items); onLoaded({ conversationId, ids: data.items.map((item) => item.messageId) }); setError(null); })
      .catch((caught) => { if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : t("pinLoadError")); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [conversationId, accountId, version, onLoaded, t]);
  const unpin = async (messageId: string) => {
    try {
      await apiFetch(`inbox/zalo/messages/${encodeURIComponent(messageId)}/pin`, { method: "DELETE" });
      setPins((current) => {
        const next = current.filter((item) => item.messageId !== messageId);
        onLoaded({ conversationId, ids: next.map((item) => item.messageId) });
        return next;
      });
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("unpinError")); }
  };
  return <div className="shrink-0 border-b border-[#E8EDF5] bg-[#EFF5FF]/80 px-4 py-1.5 text-xs dark:border-[rgba(120,160,220,0.14)] dark:bg-[#111F35]/80">
    <span className="mr-2 font-semibold text-[#0068FF] dark:text-[#7CC0FF]">{t("pinnedBarLabel")}</span>
    {loading ? <span>{t("loadingDots")}</span> : error ? <span role="alert" className="text-red-600">{error}</span> : pins.length ? <span className="inline-flex max-w-full gap-1 overflow-x-auto align-middle">{pins.map((pin) => <span key={pin.pinId} className="inline-flex shrink-0 items-center rounded bg-white dark:bg-[#0B1628]"><button type="button" onClick={() => onJump(pin.location.messageId)} className="max-w-36 truncate px-2 py-1 text-left hover:text-[#0068FF] dark:hover:text-[#7CC0FF]">{pin.message || t("messageFallback")}</button><button type="button" aria-label={t("unpinLocalAria")} onClick={() => void unpin(pin.messageId)} className="px-1.5 py-1 text-[#8290A8] hover:text-red-600 dark:text-[#6B7A91]">×</button></span>)}</span> : <span className="text-[#8290A8] dark:text-[#6B7A91]">{t("noPinnedMessages")}</span>}
  </div>;
}
