"use client";

import { useTranslations } from "next-intl";

import styles from "./zalo-inbox.module.css";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Forward, MoreHorizontal, Reply, Smile, Pin, Bookmark, CheckSquare, Info, ChevronRight, ChevronLeft, FileText, CalendarClock, Trash2, Undo2, X, Check } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { conversationDisplayName, type ZaloConversation } from "./zalo-inbox-types";
import { AnchoredPopover } from "@/app/components/anchored-popover";
import { InboxDialog } from "./zalo-shared-media";
import { canRecallEverywhere, isSameSourceDestination } from "./zalo-phase-a-state";
import type { PhaseACapabilities } from "./zalo-phase-a";

export type ActionMessage = {
  messageId: string; message: string | null; messageType: string | null; attachment: unknown;
  isFromSelf: boolean; undoneAt: string | null; sentAt: string; canQuote?: boolean; pending?: boolean;
};
type Destination = { conversationId: string; account: { accountId: string }; threadType: string; threadId: string; name: string };
export function canForwardMessage(message: ActionMessage, capabilities: PhaseACapabilities | null) {
  return Boolean(capabilities?.forwardText?.supported && message.message?.trim() && !message.attachment &&
    [null, "webchat", "chat.text"].includes(message.messageType) && !message.undoneAt && !message.pending);
}
const buttonClass = "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-[#F4F7FC] focus-visible:bg-[#F4F7FC] disabled:cursor-not-allowed disabled:opacity-45 dark:hover:bg-[#111F35] dark:focus-visible:bg-[#111F35]";

/** Real message content is the anchor; all floating controls render outside chat overflow. */
export function ZaloMessageActions({ message, conversationId, accountId, connected, destinations: providedDestinations, capabilities, pinned, busy, readOnly = false, senderName, onReply, onReaction, onSelect, onRecalled, onPinsChanged, onNotice, onDone, children, className, batchMessages, batchAction, onBatchClose }: {
  message: ActionMessage; conversationId: string; accountId: string; connected: boolean;
  destinations?: Destination[]; capabilities: PhaseACapabilities | null; pinned: boolean; busy: boolean;
  readOnly?: boolean; senderName: string; onReply: () => void; onReaction: () => void; onSelect: () => void;
  onRecalled: (id: string, mode: "EVERYONE" | "ONLY_ME", undoneAt?: string) => void;
  onPinsChanged: () => void; onNotice: (notice: string) => void; onDone: () => void;
  children?: ReactNode; className?: string; batchMessages?: ActionMessage[];
  batchAction?: "forward" | "ONLY_ME"; onBatchClose?: () => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const anchor = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  const longPressed = useRef(false);
  const attempts = useRef(new Map<string, string>());
  const confirmed = useRef(new Set<string>());
  const [hover, setHover] = useState(false);
  const [menu, setMenu] = useState(false);
  const [submenu, setSubmenu] = useState(false);
  const [dialog, setDialog] = useState<"forward" | "ONLY_ME" | "EVERYONE" | "details" | "reminder" | null>(null);
  const [destinationIds, setDestinationIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState("");
  const [mobile, setMobile] = useState(false);
  const [reminderTitle, setReminderTitle] = useState((message.message ?? tz("zaloMessage")).slice(0, 500));
  const [startsAt, setStartsAt] = useState("");
  const sources = batchMessages ?? [message];
  const canForward = !readOnly && sources.every(item => canForwardMessage(item, capabilities));
  const canReply = !readOnly && capabilities?.reply?.supported && message.canQuote && !message.pending;
  const activeDialog = dialog ?? batchAction;
  const [remoteDestinations, setRemoteDestinations] = useState<Destination[]>([]);
  const destinations = providedDestinations ?? remoteDestinations;
  useEffect(() => {
    if (providedDestinations || activeDialog !== "forward" || readOnly) return;
    const controller = new AbortController();
    const load = async () => {
      const recipients: Destination[] = [];
      let offset = 0;
      for (;;) {
        const params = new URLSearchParams({ accountId, limit: "100", offset: String(offset) });
        const page = await apiFetch<{ conversations: ZaloConversation[]; hasMore: boolean }>(
          `inbox/zalo/conversations?${params}`, { signal: controller.signal },
        );
        for (const item of page.conversations) {
          if (isSameSourceDestination(accountId, conversationId, item)) {
            recipients.push({ ...item, name: conversationDisplayName(item) });
          }
        }
        if (!page.hasMore || !page.conversations.length) break;
        offset += page.conversations.length;
      }
      if (!controller.signal.aborted) setRemoteDestinations(recipients);
    };
    void load().catch((caught) => {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : tz("couldNotLoadRecipients"));
    });
    return () => controller.abort();
  }, [accountId, activeDialog, conversationId, providedDestinations, readOnly, tz]);
  const targets = useMemo(() => destinations.filter(item => isSameSourceDestination(accountId, conversationId, item) && item.name.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))), [destinations, accountId, conversationId, search]);
  const cancelPress = () => { if (press.current) clearTimeout(press.current.timer); press.current = null; };
  const hideHover = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => {hoverTimer.current = null; setHover(false);}, 160); };
  const keepHover = () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = null; setHover(true); };
  const closeMenu = () => { setMenu(false); setSubmenu(false); setHover(false); };
  const openDialog = (next: typeof dialog) => { closeMenu(); setError(null); setProgress(""); setDialog(next); };
  const closeDialog = () => { if (!pending) { setDialog(null); setError(null); onBatchClose?.(); } };
  const requestId = (key: string) => { if (!attempts.current.has(key)) attempts.current.set(key, crypto.randomUUID()); return attempts.current.get(key)!; };
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px), (pointer: coarse)");
    const update = () => setMobile(media.matches);
    update(); media.addEventListener("change", update);
    return () => { media.removeEventListener("change", update); if (hoverTimer.current) clearTimeout(hoverTimer.current); cancelPress(); };
  }, []);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !menuButton.current?.contains(target)) closeMenu();
    };
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); closeMenu(); menuButton.current?.focus(); }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      const nodes = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
      if (!nodes.length) return;
      event.preventDefault();
      const index = nodes.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? nodes.length - 1 : (index + (event.key === "ArrowUp" ? -1 : 1) + nodes.length) % nodes.length;
      nodes[next].focus();
    };
    document.addEventListener("pointerdown", dismiss); document.addEventListener("keydown", keyboard);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", keyboard); };
  }, [menu]);

  const copy = async () => {
    try { await navigator.clipboard.writeText(sources.map(item => item.message ?? "").join("\n\n")); closeMenu(); onNotice(tz("messageCopied")); }
    catch { closeMenu(); onNotice(tz("yourBrowserDidNotAllowCopyingSelectThe")); }
  };
  const togglePin = async () => {
    if (pending || busy || readOnly) return;
    setPending(true);
    try {
      const result = await apiFetch<{messageId: string; mode: string; pinnedAt?: string; pinned?: boolean}>(`inbox/zalo/messages/${encodeURIComponent(message.messageId)}/pin`, {method:pinned ? "DELETE" : "POST"});
      if (result.messageId !== message.messageId || result.mode !== "LOCAL" || (pinned ? result.pinned !== false : !result.pinnedAt)) throw new Error(tz("theServerHasNotConfirmedThePinStatus"));
      onPinsChanged(); closeMenu(); onNotice(pinned ? tz("unpinnedInMartech") : tz("pinnedInMartech"));
    } catch (caught) { onNotice(caught instanceof Error ? caught.message : tz("couldNotUpdateThePin")); }
    finally { setPending(false); }
  };
  const forward = async () => {
    if (!connected || pending || !canForward || !destinationIds.length) return;
    setPending(true); setError(null);
    let completed = 0;
    const total = sources.length * destinationIds.length;
    try {
      for (const source of sources) for (const destinationId of destinationIds) {
        if (!destinations.some(item => item.conversationId === destinationId && isSameSourceDestination(accountId, conversationId, item))) throw new Error(tz("theRecipientDoesNotBelongToTheSource"));
        const key = `forward:${source.messageId}:${destinationId}`;
        if (!confirmed.current.has(key)) {
          const result = await apiFetch<{forwarded: boolean; messageId: string; sourceMessageId: string; destinationConversationId: string; mode: string}>(`inbox/zalo/messages/${encodeURIComponent(source.messageId)}/forward`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:requestId(key),confirm:true,destinationConversationId:destinationId})});
          if (result.forwarded !== true || typeof result.messageId !== "string" || !result.messageId.trim() || result.sourceMessageId !== source.messageId || result.destinationConversationId !== destinationId || result.mode !== "NATIVE_TEXT") throw new Error(tz("theServerHasNotConfirmedDeliveryToThe"));
          confirmed.current.add(key);
        }
        completed++; setProgress(tz("confirmedOfForwards", { value1: completed, value2: total }));
      }
      onNotice(tz("forwardedMessagesToRecipients", { value1: sources.length, value2: destinationIds.length }));
      attempts.current.clear(); confirmed.current.clear(); setDestinationIds([]);
      setDialog(null); onBatchClose?.(); onDone();
    } catch (caught) { setError(tz("confirmedOfSuccessfulDeliveriesWillNotBeRepeated", { value1: caught instanceof Error ? caught.message : tz("forwardFailed"), value2: completed, value3: total })); }
    finally { setPending(false); }
  };
  const recall = async (mode: "ONLY_ME" | "EVERYONE") => {
    if (!connected || pending || readOnly) return;
    setPending(true); setError(null);
    let completed = 0;
    try {
      for (const source of sources) {
        const key = `recall:${source.messageId}:${mode}`;
        if (!confirmed.current.has(key)) {
          const result = await apiFetch<{mode: string; undoneAt?: string; hiddenForSelfAt?: string}>(`inbox/zalo/messages/${encodeURIComponent(source.messageId)}/recall`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:requestId(key),confirm:true,mode})});
          if (result.mode !== mode || (mode === "ONLY_ME" ? !result.hiddenForSelfAt : !result.undoneAt)) throw new Error(tz("theServerHasNotConfirmedTheAction"));
          confirmed.current.add(key); onRecalled(source.messageId, mode, result.undoneAt);
        }
        completed++;
      }
      onNotice(mode === "ONLY_ME" ? tz("deletedMessagesOnYourSideOnly", { value1: completed }) : tz("recalledTheMessageOnZalo"));
      setDialog(null); onBatchClose?.(); onDone();
    } catch (caught) { setError(tz("confirmedOf", { value1: caught instanceof Error ? caught.message : tz("theServerHasNotConfirmedTheAction"), value2: completed, value3: sources.length })); }
    finally { setPending(false); }
  };
  const createReminder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!connected || pending) return;
    const time = new Date(startsAt);
    if (!reminderTitle.trim() || !Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) { setError(tz("enterATitleAndAFutureReminderTime")); return; }
    setPending(true); setError(null);
    try {
      const result = await apiFetch<{action: string; confirmed: boolean; conversationId: string; sourceAccountId: string; reminder?: {reminderId?: string}}>(`inbox/zalo/conversations/${encodeURIComponent(conversationId)}/reminders`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:requestId(`reminder:${reminderTitle.trim()}:${time.toISOString()}`),title:reminderTitle.trim(),startsAt:time.toISOString(),repeat:0})});
      if (result.action !== "CREATE_REMINDER" || result.confirmed !== true || result.conversationId !== conversationId || result.sourceAccountId !== accountId || !result.reminder?.reminderId) throw new Error(tz("theServerHasNotConfirmedThisReminder"));
      attempts.current.delete(`reminder:${reminderTitle.trim()}:${time.toISOString()}`);
      setDialog(null); onNotice(tz("reminderCreatedOnZalo")); onDone();
    } catch (caught) { setError(caught instanceof Error ? caught.message : tz("couldNotCreateTheReminder")); }
    finally { setPending(false); }
  };
  const item = (label: string, icon: ReactNode, action: () => void, disabled = false, note?: string, danger = false) => <button type="button" role="menuitem" disabled={disabled} onClick={action} className={`${buttonClass} ${danger ? "text-red-600" : ""}`}><span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4">{icon}</span><span className="min-w-0 flex-1"><span className="block">{label}</span>{note && <span className="block text-[11px] text-[#8290A8] dark:text-[#6B7A91]">{note}</span>}</span></button>;
  const menuContent = <div ref={menuRef} className="p-1.5 text-[#17243D] dark:text-[#E6EDF7]">
    {submenu ? <>
      {item(tz("back"), <ChevronLeft/>, () => setSubmenu(false))}
      <div className="my-1 border-t border-[#E8EDF5] dark:border-[rgba(120,160,220,0.12)]"/>
      {item(tz("saveToMyDocuments"), <FileText/>, () => {}, true, tz("notSupportedYet"))}
      {!readOnly && capabilities?.reminders?.supported && item(tz("createReminder"), <CalendarClock/>, () => openDialog("reminder"), !connected || busy)}
    </> : <>
      {message.message?.trim() && item(tz("copyMessage"), <Copy/>, () => void copy())}
      {canReply && item(tz("reply"), <Reply/>, () => {closeMenu(); onReply();}, !connected || busy)}
      {canForward && item(tz("forward"), <Forward/>, () => openDialog("forward"), !connected || busy)}
      {(readOnly || capabilities?.reaction?.supported) && item(tz("react"), <Smile/>, () => {closeMenu();onReaction();}, !connected || busy)}
      {!readOnly && capabilities?.messagePin?.supported && item(pinned ? tz("unpinMessage") : tz("pinMessage"), <Pin className={pinned ? "fill-blue-100 text-blue-600" : ""}/>, () => void togglePin(), pending || busy, tz("onlyInMartech"))}
      {item(tz("bookmarkMessage"), <Bookmark/>, () => {}, true, tz("notSupportedYet"))}
      {item(tz("selectMultipleMessages"), <CheckSquare/>, () => { closeMenu(); onSelect(); })}
      {item(tz("viewDetails"), <Info/>, () => openDialog("details"))}
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={submenu} onClick={() => setSubmenu(true)} className={buttonClass}><FileText className="h-4 w-4"/><span className="flex-1">{tz("moreOptions")}</span><ChevronRight className="h-4 w-4"/></button>
      {!readOnly && <div className="my-1 border-t border-[#E8EDF5] dark:border-[rgba(120,160,220,0.12)]"/>}
      {!readOnly && canRecallEverywhere(message, connected, Boolean(capabilities?.recallEveryone?.supported)) && item(tz("recallForEveryone"), <Undo2/>, () => openDialog("EVERYONE"), pending || busy, undefined, true)}
      {!readOnly && capabilities?.deleteOnlyMe?.supported && item(tz("deleteForMe"), <Trash2/>, () => openDialog("ONLY_ME"), !connected || pending || busy, undefined, true)}
    </>}
  </div>;
  return <>
    {children && <div ref={anchor} className={className} data-self={message.isFromSelf} data-zalo-message-bubble={message.messageId}
      onMouseEnter={() => {if (!mobile) keepHover();}} onMouseLeave={hideHover}
      onMouseMove={() => {if (!mobile && !hover) keepHover();}}
      onFocusCapture={() => {if (!mobile) keepHover();}}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) hideHover(); }}
      onContextMenu={event => {event.preventDefault(); setMenu(true); setSubmenu(false);}}
      onPointerDown={event => { if (!event.isPrimary || event.pointerType === "mouse" || (event.target as HTMLElement).closest("button,a,input,video,iframe")) return; cancelPress(); longPressed.current = false; const {clientX:x,clientY:y} = event; press.current = {x,y,timer:setTimeout(() => {longPressed.current = true; setMenu(true); setSubmenu(false);}, 500)}; }}
      onPointerMove={event => {if (press.current && Math.hypot(event.clientX-press.current.x,event.clientY-press.current.y)>10) cancelPress();}}
      onPointerUp={cancelPress} onPointerCancel={cancelPress}
      onClickCapture={event => {if(longPressed.current){event.preventDefault();event.stopPropagation();longPressed.current=false;}}}>
      {children}
      {pinned && <span className="mt-1 flex items-center gap-1 text-[10px]" aria-label={tz("pinnedMessage")}><Pin className="h-3 w-3"/>{tz("pinned")}</span>}
      <button ref={menuButton} type="button" aria-label={tz("messageActions")} aria-haspopup="menu" aria-expanded={menu} onClick={() => {setMenu(value=>!value);setSubmenu(false);}}
        className={`absolute bottom-0 flex h-11 w-11 items-center justify-center rounded-full bg-white text-[#52627A] shadow-sm ring-1 ring-[#E3E9F3] transition hover:text-[#0068FF] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:ring-[rgba(120,160,220,0.2)] dark:hover:text-[#7CC0FF] md:opacity-0 md:group-hover/bubble:opacity-100 md:group-focus-within/bubble:opacity-100 [@media(pointer:coarse)]:opacity-100 ${message.isFromSelf ? "right-[calc(100%+6px)]" : "left-[calc(100%+6px)]"}`}><MoreHorizontal className="h-5 w-5"/></button>
    </div>}
    {hover && !mobile && !menu && !activeDialog && <AnchoredPopover anchorRef={anchor} width={168} placement="top" align={message.isFromSelf ? "end" : "start"} role="toolbar" aria-label={tz("messageTools")} className={`${styles.popover} flex gap-1 rounded-xl bg-white p-1 text-[#52627A] shadow-lg ring-1 ring-[#E3E9F3] motion-safe:animate-[zalo-message-tools-in_120ms_ease-out] dark:bg-[#0F1D33] dark:text-[#A3B1C6] dark:ring-[rgba(120,160,220,0.2)]`} onMouseEnter={keepHover} onMouseLeave={hideHover}>
      {canReply && <button type="button" aria-label={tz("replyToMessages")} title={tz("reply")} disabled={!connected || busy} onClick={onReply} className="rounded-lg p-2 hover:bg-blue-50 disabled:opacity-40"><Reply className="h-4 w-4"/></button>}
      {canForward && <button type="button" aria-label={tz("forwardMessage")} title={tz("forward")} disabled={!connected || busy} onClick={() => openDialog("forward")} className="rounded-lg p-2 hover:bg-blue-50 disabled:opacity-40"><Forward className="h-4 w-4"/></button>}
      {(readOnly || capabilities?.reaction?.supported) && <button type="button" aria-label={tz("react")} title={tz("react")} disabled={!connected || busy} onClick={() => {setHover(false);onReaction();}} className="rounded-lg p-2 hover:bg-blue-50 disabled:opacity-40"><Smile className="h-4 w-4"/></button>}
      <button type="button" aria-label={tz("openMessageMenu")} title={tz("add")} onClick={()=>setMenu(true)} className="rounded-lg p-2 hover:bg-blue-50"><MoreHorizontal className="h-4 w-4"/></button>
    </AnchoredPopover>}
    {menu && (mobile ? <InboxDialog label={tz("messageActions")} presentation="sheet" onClose={closeMenu}>{menuContent}</InboxDialog> : <AnchoredPopover anchorRef={menuButton} width={272} align={message.isFromSelf ? "end" : "start"} role="menu" aria-label={tz("messageActions")} className={`${styles.popover} rounded-xl bg-white shadow-xl ring-1 ring-[#E3E9F3] dark:bg-[#0B1628] dark:ring-[rgba(120,160,220,0.2)]`}>{menuContent}</AnchoredPopover>)}
    {activeDialog && <InboxDialog label={activeDialog === "forward" ? tz("forwardMessage") : activeDialog === "details" ? tz("messageDetails") : activeDialog === "reminder" ? tz("createReminder") : activeDialog === "ONLY_ME" ? tz("deleteForMe") : tz("recallForEveryone")} onClose={closeDialog}>
      {activeDialog === "details" ? <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm [&>dd]:break-words">
        <dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("sender")}</dt><dd>{senderName}</dd><dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("period")}</dt><dd>{new Date(message.sentAt).toLocaleString("vi-VN")}</dd><dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("type")}</dt><dd>{message.messageType ?? tz("text")}</dd><dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("messageId")}</dt><dd>{message.messageId}</dd><dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("content")}</dt><dd className="whitespace-pre-wrap">{message.message ?? tz("attachment")}</dd><dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("status")}</dt><dd>{message.undoneAt ? tz("recalled") : message.pending ? tz("awaitingConfirmation") : tz("inMessageHistory")}</dd><dt className="text-[#8290A8] dark:text-[#6B7A91]">{tz("martechPin")}</dt><dd>{pinned ? tz("pinned") : tz("notPinned")}</dd>
      </dl> : <>
        <div className="mb-4 max-h-40 space-y-2 overflow-auto rounded-xl border-l-4 border-[#0068FF] bg-[#EFF5FF] p-3 text-sm dark:bg-[#111F35]"><p className="text-xs font-semibold text-[#0068FF] dark:text-[#7CC0FF]">{sources.length > 1 ? tz("messagesSelected", { value1: sources.length }) : senderName}</p>{sources.map(item=><p key={item.messageId} className="whitespace-pre-wrap break-words">{item.message ?? tz("attachment")}</p>)}</div>
        {activeDialog === "forward" && <>
          <input aria-label={tz("findAPersonOrGroupToReceive")} placeholder={tz("findAPersonOrGroupOnTheSame")} value={search} onChange={event=>setSearch(event.target.value)} className="mb-3 w-full rounded-xl border border-[#E3E9F3] bg-transparent px-3 py-2.5 text-sm dark:border-[rgba(120,160,220,0.2)]"/>
          <div className="max-h-56 overflow-auto rounded-xl border border-[#E3E9F3] dark:border-[rgba(120,160,220,0.16)]">{targets.map(item=><label key={item.conversationId} className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-[#F4F7FC] dark:hover:bg-[#111F35]"><input type="checkbox" disabled={pending} checked={destinationIds.includes(item.conversationId)} onChange={()=>setDestinationIds(ids=>ids.includes(item.conversationId)?ids.filter(id=>id!==item.conversationId):[...ids,item.conversationId])} className="h-4 w-4 accent-[#0068FF]"/><span className="min-w-0 flex-1 break-words text-sm">{item.name}<span className="block text-xs text-[#8290A8] dark:text-[#6B7A91]">{item.threadType === "GROUP" ? tz("group") : tz("personal")}</span></span>{destinationIds.includes(item.conversationId)&&<Check className="h-4 w-4 text-[#0068FF]"/>}</label>)}{!targets.length&&<p className="p-4 text-sm text-[#8290A8] dark:text-[#6B7A91]">{tz("noMatchingConversationOnTheSourceAccount")}</p>}</div>
          <p className="mt-2 text-xs text-[#8290A8] dark:text-[#6B7A91]">{tz("selected")} {destinationIds.length} {tz("recipientsForwardsTheTextWithoutLinkingToThe")}</p>
        </>}
        {(activeDialog === "ONLY_ME" || activeDialog === "EVERYONE") && <p className="mb-4 text-sm text-[#52627A] dark:text-[#A3B1C6]">{activeDialog === "ONLY_ME" ? tz("deleteOnlyFromYourZaloAccountRecipientsKeep") : tz("recallThisMessageForEveryoneOnZaloThis")}</p>}
        {activeDialog === "reminder" && <form onSubmit={event=>void createReminder(event)} className="space-y-3"><label className="block text-sm">{tz("title")}<input required maxLength={500} value={reminderTitle} onChange={event=>setReminderTitle(event.target.value)} className="mt-1 w-full rounded-lg border border-[#E3E9F3] bg-transparent px-3 py-2 dark:border-[rgba(120,160,220,0.2)]"/></label><label className="block text-sm">{tz("reminderTime")}<input required type="datetime-local" value={startsAt} onChange={event=>setStartsAt(event.target.value)} className="mt-1 w-full min-w-0 rounded-lg border border-[#E3E9F3] bg-transparent px-3 py-2 dark:border-[rgba(120,160,220,0.2)]"/></label><p className="text-xs text-[#8290A8] dark:text-[#6B7A91]">{tz("createAReminderInThisZaloChatUsing")}</p><button disabled={pending||!connected} type="submit" className="rounded-lg bg-[#0068FF] px-4 py-2 text-white disabled:opacity-40">{pending ? tz("confirming") : tz("createReminder")}</button></form>}
        {progress&&<p role="status" className="mt-3 text-sm text-blue-600">{progress}</p>}
        {error&&<p role="alert" className="mt-3 break-words text-sm text-red-600">{error}</p>}
        {activeDialog !== "reminder" && <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" disabled={pending} onClick={closeDialog} className="rounded-lg border px-4 py-2.5">{tz("cancel")}</button><button type="button" disabled={pending || !connected || (activeDialog === "forward" && (!destinationIds.length || !canForward))} onClick={()=>void (activeDialog === "forward" ? forward() : recall(activeDialog as "ONLY_ME"|"EVERYONE"))} className={`rounded-lg px-4 py-2.5 text-white disabled:opacity-40 ${activeDialog === "forward" ? "bg-[#0068FF]" : "bg-red-600"}`}>{pending ? tz("confirming") : activeDialog === "forward" ? tz("confirmForward") : tz("confirm")}</button></div>}
      </>}
    </InboxDialog>}
  </>;
}

export function ZaloSelectionBar({ messages, onClose, onCopy, onForward, onDelete, canForward, canDelete }: {messages: ActionMessage[]; onClose:()=>void; onCopy:()=>void; onForward:()=>void; onDelete:()=>void; canForward:boolean; canDelete:boolean}) {
  const tz = useTranslations("inbox.zaloTools");
  return <div role="toolbar" aria-label={tz("selectedMessageActions")} className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[#E3E9F3] bg-[#EFF5FF] px-3 py-2 text-sm dark:border-[rgba(120,160,220,0.16)] dark:bg-[#111F35]"><button type="button" aria-label={tz("deselectMessages")} onClick={onClose} className="rounded-lg p-2 hover:bg-blue-100 dark:hover:bg-[#0068FF]/20"><X className="h-5 w-5"/></button><span className="flex-1 font-medium">{tz("selected")} {messages.length}</span><button type="button" disabled={!messages.length || messages.some(item=>!item.message)} onClick={onCopy} className="rounded-lg border border-[#E3E9F3] bg-white px-3 py-2 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0B1628]">Copy</button>{canForward&&<button type="button" disabled={!messages.length} onClick={onForward} className="rounded-lg bg-[#0068FF] px-3 py-2 text-white">{tz("forward")}</button>}{canDelete&&<button type="button" disabled={!messages.length} onClick={onDelete} className="rounded-lg border border-red-200 bg-white px-3 py-2 text-red-600 dark:border-red-500/30 dark:bg-[#0B1628] dark:text-red-400">{tz("deleteForMe2")}</button>}</div>;
}
