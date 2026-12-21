"use client";

import { useTranslations } from "next-intl";

import { useRef } from "react";
import styles from "./zalo-inbox.module.css";
import {
  MoreHorizontal,
  SmilePlus,
  X,
  Camera,
  ContactRound,
  Type,
  Zap,
  Landmark,
} from "lucide-react";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import {
  useZaloComposerTools,
  type ComposerToolsProps,
} from "./use-zalo-composer-tools";

function imageUrl(value: string | null) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

const TOOLS = [
  ["sticker", "Sticker Zalo", SmilePlus],
  ["card", "Danh thiếp", ContactRound],
  ["capture", "Chụp màn hình", Camera],
  ["format", "Định dạng", Type],
  ["template", "Tin nhắn nhanh CRM", Zap],
  ["bank", "Thông tin ngân hàng", Landmark],
] as const;

export function ZaloComposerTools(props: ComposerToolsProps) {
  const tz = useTranslations("inbox.zaloTools");
  const popupAnchor = useRef<HTMLButtonElement>(null);
  const { draft, onDraftChange, composerRef } = props;
  const {
    anchor,
    mode,
    features,
    query,
    stickers,
    selected,
    presets,
    contact,
    style,
    range,
    busy,
    loading,
    notice,
    pending,
    checking,
    unavailable,
    setMode,
    setQuery,
    setStickers,
    setSelected,
    setContact,
    setStyle,
    setLoading,
    open,
    send,
    check,
    capture,
  } = useZaloComposerTools(props);
  const buttonClass =
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3 text-xs transition hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-blue-500 disabled:opacity-40 dark:hover:bg-[#111F35]";
  const chooseTool = (value: (typeof TOOLS)[number][0]) => {
    if (value === "capture") { setMode("more"); void capture(); }
    else open(value);
  };
  return (
    <div ref={anchor} className="contents">
      {TOOLS.filter(([value]) => value === "sticker" || value === "template").map(([value, label, Icon]) => <button key={value} type="button"
        className={styles.toolButton} style={value === "sticker" ? { order: -1 } : undefined}
        title={label} aria-label={label} aria-expanded={mode === value} disabled={unavailable}
        onClick={event => { popupAnchor.current = event.currentTarget; chooseTool(value); }}>
        <Icon size={20} strokeWidth={1.7} />
      </button>)}
      <button
        type="button"
        className={`${styles.toolButton} relative`}
        title={tz("messagingTools")}
        aria-label={tz("moreComposerTools")}
        aria-expanded={mode === "more"}
        onClick={event => { popupAnchor.current = event.currentTarget; open("more"); }}
      >
        <MoreHorizontal size={20} />
        {pending && (
          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-amber-400" />
        )}
      </button>
      <span role="status" className="sr-only">
        {notice}
      </span>
      {mode && (
        <AnchoredPopover
          anchorRef={popupAnchor}
          width={mode === "more" ? 270 : 340}
          placement="top"
          align="end"
          className={`${styles.popover} max-h-[min(65dvh,520px)] overflow-y-auto p-3`}
        >
          <div data-zalo-composer-tools>
            <div className="mb-3 flex items-center justify-between">
              <strong className="text-sm">{TOOLS.find(([value]) => value === mode)?.[1] ?? tz("moreActions")}</strong>
              <button
                type="button"
                aria-label={tz("closeTools")}
                className={buttonClass}
                onClick={() => setMode(null)}
              >
                <X size={17} />
              </button>
            </div>
            {mode === "more" && <div className="flex flex-col gap-0.5">
              {TOOLS.filter(([value]) => value !== "sticker" && value !== "template").map(([value, label, Icon]) => <button key={value} type="button" disabled={unavailable}
                className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[13px] disabled:opacity-40" onClick={() => chooseTool(value)}>
                <Icon size={18} strokeWidth={1.7} />{label}
              </button>)}
            </div>}
            {mode === "sticker" && (
              <>
                <input
                  aria-label={tz("findZaloStickers")}
                  placeholder={tz("searchStickersHelloThankYou")}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setStickers([]);
                    setSelected(null);
                    setLoading(false);
                  }}
                  className="mb-2 w-full rounded-xl border border-[#DCE4F0] bg-[#F4F7FC] p-3 text-base text-[#17243D] outline-none focus:border-blue-400 dark:border-[rgba(120,160,220,0.18)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
                />
                {loading && (
                  <p role="status" className="text-xs">{tz("findingStickers")}</p>
                )}
                <div className="grid max-h-52 grid-cols-4 gap-2 overflow-y-auto">
                  {stickers.map((item) => (
                    <button
                      type="button"
                      key={`${item.cateId}:${item.id}`}
                      disabled={unavailable}
                      aria-label={item.text || `Sticker ${item.id}`}
                      aria-pressed={selected?.id === item.id}
                      onClick={() => setSelected(item)}
                      className={`rounded-xl border p-2 ${selected?.id === item.id ? "border-blue-600 bg-blue-50" : "border-transparent"}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- provider sticker asset */}
                      <img
                        alt={item.text || "Sticker"}
                        src={
                          imageUrl(item.previewUrl) ??
                          imageUrl(item.staticUrl) ??
                          imageUrl(item.webpUrl)
                        }
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="aspect-square w-full object-contain"
                      />
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={unavailable || !selected}
                  className="mt-3 min-h-11 w-full rounded-lg bg-blue-600 px-3 text-sm text-white disabled:opacity-40"
                  onClick={() =>
                    selected &&
                    void send("stickers", {
                      id: selected.id,
                      cateId: selected.cateId,
                      type: selected.type,
                    })
                  }
                >{tz("confirmStickerSend")}</button>
              </>
            )}
            {mode === "card" && (
              <>
                {features.contactCard?.supported ? (
                  <>
                    <label className="block text-xs">{tz("zaloUidOnTheContactCard")}<input
                        inputMode="numeric"
                        value={contact}
                        onChange={(event) => setContact(event.target.value)}
                        className="my-2 w-full rounded-lg border bg-transparent p-2 text-base"
                      />
                    </label>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={unavailable || !/^\d{1,64}$/.test(contact)}
                      onClick={() =>
                        void send("contact-card", { contactUserId: contact })
                      }
                    >{tz("confirmContactCardSend")}</button>
                  </>
                ) : (
                  <p className="text-xs text-[#52627A] dark:text-[#A3B1C6]">{tz("theServerDoesNotSupportSendingContactCards")}</p>
                )}
              </>
            )}
            {mode === "format" && (
              <>
                {features.richText?.supported ? (
                  <>
                    <p className="text-xs text-[#52627A] dark:text-[#A3B1C6]">{tz("selectTextBeforeOpeningTheToolWithNo")}</p>
                    <select
                      aria-label={tz("textFormat")}
                      value={style}
                      onChange={(event) => setStyle(event.target.value)}
                      className="my-2 min-h-11 w-full rounded-lg border border-[#DCE4F0] bg-transparent px-2 dark:border-[rgba(120,160,220,0.2)]"
                    >
                      {[
                        ["b", tz("bold")],
                        ["i", tz("italic")],
                        ["u", tz("underline")],
                        ["s", tz("strikethrough")],
                        ["c_db342e", tz("red")],
                        ["lst_1", tz("list")],
                      ].map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <p
                      className="max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-[#F4F7FC] p-2 text-sm dark:bg-[#111F35]"
                      style={{
                        fontWeight: style === "b" ? 700 : undefined,
                        fontStyle: style === "i" ? "italic" : undefined,
                        textDecoration:
                          style === "u"
                            ? "underline"
                            : style === "s"
                              ? "line-through"
                              : undefined,
                        color: style === "c_db342e" ? "#db342e" : undefined,
                      }}
                    >
                      {draft || tz("noContentYet")}
                    </p>
                    <button
                      type="button"
                      disabled={unavailable || !draft.trim()}
                      className={buttonClass}
                      onClick={() =>
                        void send(
                          "rich-text",
                          {
                            message: draft,
                            styles: [
                              {
                                start: range.len ? range.start : 0,
                                len: range.len || draft.length,
                                st: style,
                              },
                            ],
                          },
                          draft,
                        )
                      }
                    >{tz("confirmFormattedMessage")}</button>
                  </>
                ) : (
                  <p className="text-xs text-[#52627A] dark:text-[#A3B1C6]">{tz("theServerDoesNotSupportFormattedText")}</p>
                )}
              </>
            )}
            {(mode === "template" || mode === "bank") && (
              <div className="space-y-2">
                {presets
                  .filter((item) => item.kind === mode)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={unavailable}
                      onClick={() => {
                        onDraftChange(
                          draft ? `${draft}\n${item.text}` : item.text,
                        );
                        setMode(null);
                        composerRef.current?.focus();
                      }}
                      className="block w-full rounded-lg border border-[#E3E9F3] p-3 text-left hover:border-blue-400 disabled:opacity-40 dark:border-[rgba(120,160,220,0.16)] dark:hover:bg-[#111F35]"
                    >
                      <strong className="text-xs">{item.label}</strong>
                      <p className="mt-1 whitespace-pre-wrap break-words text-xs text-[#52627A] dark:text-[#A3B1C6]">
                        {item.text}
                      </p>
                      <span className="text-xs text-blue-600 dark:text-[#7CC0FF]">{tz("insertIntoDraft")}</span>
                    </button>
                  ))}
              </div>
            )}
            {notice && (
              <p
                role="status"
                className="mt-2 break-words rounded-lg bg-[#F4F7FC] p-2 text-xs dark:bg-[#111F35]"
              >
                {notice}
              </p>
            )}
            {pending && !busy && (
              <button
                type="button"
                disabled={checking}
                onClick={() => void check()}
                className="mt-2 min-h-11 text-xs text-blue-600"
              >
                {checking
                  ? tz("checking")
                  : tz("checkStatusWithoutResending")}
              </button>
            )}
          </div>
        </AnchoredPopover>
      )}
    </div>
  );
}
