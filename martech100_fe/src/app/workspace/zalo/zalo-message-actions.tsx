"use client";

import styles from "./zalo-inbox.module.css";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Copy, Forward, MoreHorizontal, Reply, Smile, Pin, Bookmark, CheckSquare, Info, ChevronRight, ChevronLeft, FileText, CalendarClock, Trash2, Undo2, X, Check } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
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
const buttonClass = "flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-blue-50 focus-visible:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-45 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800";

/** Real message content is the anchor; all floating controls render outside chat overflow. */
export function ZaloMessageActions({ message, conversationId, accountId, connected, destinations, capabilities, pinned, busy, readOnly = false, senderName, onReply, onReaction, onSelect, onRecalled, onPinsChanged, onNotice, onDone, children, className, batchMessages, batchAction, onBatchClose }: {
  message: ActionMessage; conversationId: string; accountId: string; connected: boolean;
  destinations: Destination[]; capabilities: PhaseACapabilities | null; pinned: boolean; busy: boolean;
  readOnly?: boolean; senderName: string; onReply: () => void; onReaction: () => void; onSelect: () => void;
  onRecalled: (id: string, mode: "EVERYONE" | "ONLY_ME", undoneAt?: string) => void;
  onPinsChanged: () => void; onNotice: (notice: string) => void; onDone: () => void;
  children?: ReactNode; className?: string; batchMessages?: ActionMessage[];
  batchAction?: "forward" | "ONLY_ME"; onBatchClose?: () => void;
}) {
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
  const [reminderTitle, setReminderTitle] = useState((message.message ?? "Tin nhắn Zalo").slice(0, 500));
  const [startsAt, setStartsAt] = useState("");
  const sources = batchMessages ?? [message];
  const canForward = !readOnly && sources.every(item => canForwardMessage(item, capabilities));
  const canReply = !readOnly && capabilities?.reply?.supported && message.canQuote && !message.pending;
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
    try { await navigator.clipboard.writeText(sources.map(item => item.message ?? "").join("\n\n")); closeMenu(); onNotice("Đã sao chép tin nhắn."); }
    catch { closeMenu(); onNotice("Trình duyệt chưa cho phép sao chép. Hãy chọn văn bản để sao chép."); }
  };
  const togglePin = async () => {
    if (pending || busy || readOnly) return;
    setPending(true);
    try {
      const result = await apiFetch<{messageId: string; mode: string; pinnedAt?: string; pinned?: boolean}>(`inbox/zalo/messages/${encodeURIComponent(message.messageId)}/pin`, {method:pinned ? "DELETE" : "POST"});
      if (result.messageId !== message.messageId || result.mode !== "LOCAL" || (pinned ? result.pinned !== false : !result.pinnedAt)) throw new Error("Backend chưa xác nhận trạng thái ghim.");
      onPinsChanged(); closeMenu(); onNotice(pinned ? "Đã bỏ ghim trong MARTECH." : "Đã ghim trong MARTECH.");
    } catch (caught) { onNotice(caught instanceof Error ? caught.message : "Không cập nhật được ghim tin."); }
    finally { setPending(false); }
  };
  const forward = async () => {
    if (!connected || pending || !canForward || !destinationIds.length) return;
    setPending(true); setError(null);
    let completed = 0;
    const total = sources.length * destinationIds.length;
    try {
      for (const source of sources) for (const destinationId of destinationIds) {
        if (!destinations.some(item => item.conversationId === destinationId && isSameSourceDestination(accountId, conversationId, item))) throw new Error("Người nhận không thuộc tài khoản Zalo nguồn.");
        const key = `forward:${source.messageId}:${destinationId}`;
        if (!confirmed.current.has(key)) {
          const result = await apiFetch<{forwarded: boolean; messageId: string; sourceMessageId: string; destinationConversationId: string; mode: string}>(`inbox/zalo/messages/${encodeURIComponent(source.messageId)}/forward`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:requestId(key),confirm:true,destinationConversationId:destinationId})});
          if (result.forwarded !== true || typeof result.messageId !== "string" || !result.messageId.trim() || result.sourceMessageId !== source.messageId || result.destinationConversationId !== destinationId || result.mode !== "NATIVE_TEXT") throw new Error("Backend chưa xác nhận chuyển tiếp đúng người nhận. Không tự gửi lại.");
          confirmed.current.add(key);
        }
        completed++; setProgress(`Đã xác nhận ${completed}/${total} lượt chuyển tiếp.`);
      }
      onNotice(`Đã chuyển tiếp ${sources.length} tin nhắn đến ${destinationIds.length} người nhận.`);
      attempts.current.clear(); confirmed.current.clear(); setDestinationIds([]);
      setDialog(null); onBatchClose?.(); onDone();
    } catch (caught) { setError(`${caught instanceof Error ? caught.message : "Không chuyển tiếp được."} Đã xác nhận ${completed}/${total}; các lượt thành công sẽ không gửi lại.`); }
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
          if (result.mode !== mode || (mode === "ONLY_ME" ? !result.hiddenForSelfAt : !result.undoneAt)) throw new Error("Backend chưa xác nhận thao tác.");
          confirmed.current.add(key); onRecalled(source.messageId, mode, result.undoneAt);
        }
        completed++;
      }
      onNotice(mode === "ONLY_ME" ? `Đã xóa ${completed} tin nhắn chỉ ở phía bạn.` : "Đã thu hồi tin nhắn trên Zalo.");
      setDialog(null); onBatchClose?.(); onDone();
    } catch (caught) { setError(`${caught instanceof Error ? caught.message : "Không xác nhận được thao tác."} Đã xác nhận ${completed}/${sources.length}.`); }
    finally { setPending(false); }
  };
  const createReminder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!connected || pending) return;
    const time = new Date(startsAt);
    if (!reminderTitle.trim() || !Number.isFinite(time.getTime()) || time.getTime() <= Date.now()) { setError("Nhập tiêu đề và thời gian nhắc trong tương lai."); return; }
    setPending(true); setError(null);
    try {
      const result = await apiFetch<{action: string; confirmed: boolean; conversationId: string; sourceAccountId: string; reminder?: {reminderId?: string}}>(`inbox/zalo/conversations/${encodeURIComponent(conversationId)}/reminders`, {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({requestId:requestId(`reminder:${reminderTitle.trim()}:${time.toISOString()}`),title:reminderTitle.trim(),startsAt:time.toISOString(),repeat:0})});
      if (result.action !== "CREATE_REMINDER" || result.confirmed !== true || result.conversationId !== conversationId || result.sourceAccountId !== accountId || !result.reminder?.reminderId) throw new Error("Backend chưa xác nhận nhắc hẹn trong hội thoại này.");
      attempts.current.delete(`reminder:${reminderTitle.trim()}:${time.toISOString()}`);
      setDialog(null); onNotice("Đã tạo nhắc hẹn trên Zalo."); onDone();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Không tạo được nhắc hẹn."); }
    finally { setPending(false); }
  };
  const item = (label: string, icon: ReactNode, action: () => void, disabled = false, note?: string, danger = false) => <button type="button" role="menuitem" disabled={disabled} onClick={action} className={`${buttonClass} ${danger ? "text-red-600" : ""}`}><span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4">{icon}</span><span className="min-w-0 flex-1"><span className="block">{label}</span>{note && <span className="block text-[11px] text-slate-500">{note}</span>}</span></button>;
  const menuContent = <div ref={menuRef} className="p-1.5 text-slate-700 dark:text-slate-200">
    {submenu ? <>
      {item("Quay lại", <ChevronLeft/>, () => setSubmenu(false))}
      <div className="my-1 border-t border-slate-100 dark:border-slate-700"/>
      {item("Lưu vào My Documents", <FileText/>, () => {}, true, "Chưa được hỗ trợ")}
      {!readOnly && capabilities?.reminders?.supported && item("Tạo nhắc hẹn", <CalendarClock/>, () => openDialog("reminder"), !connected || busy)}
    </> : <>
      {message.message?.trim() && item("Copy tin nhắn", <Copy/>, () => void copy())}
      {canReply && item("Trả lời", <Reply/>, () => {closeMenu(); onReply();}, !connected || busy)}
      {canForward && item("Chuyển tiếp", <Forward/>, () => openDialog("forward"), !connected || busy)}
      {(readOnly || capabilities?.reaction?.supported) && item("Thả cảm xúc", <Smile/>, () => {closeMenu();onReaction();}, !connected || busy)}
      {!readOnly && capabilities?.messagePin?.supported && item(pinned ? "Bỏ ghim tin nhắn" : "Ghim tin nhắn", <Pin className={pinned ? "fill-blue-100 text-blue-600" : ""}/>, () => void togglePin(), pending || busy, "Chỉ trong MARTECH")}
      {item("Đánh dấu tin nhắn", <Bookmark/>, () => {}, true, "Chưa được hỗ trợ")}
      {item("Chọn nhiều tin nhắn", <CheckSquare/>, () => { closeMenu(); onSelect(); })}
      {item("Xem chi tiết", <Info/>, () => openDialog("details"))}
      <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={submenu} onClick={() => setSubmenu(true)} className={buttonClass}><FileText className="h-4 w-4"/><span className="flex-1">Tùy chọn khác</span><ChevronRight className="h-4 w-4"/></button>
      {!readOnly && <div className="my-1 border-t border-slate-100 dark:border-slate-700"/>}
      {!readOnly && canRecallEverywhere(message, connected, Boolean(capabilities?.recallEveryone?.supported)) && item("Thu hồi với mọi người", <Undo2/>, () => openDialog("EVERYONE"), pending || busy, undefined, true)}
      {!readOnly && capabilities?.deleteOnlyMe?.supported && item("Xóa chỉ ở phía tôi", <Trash2/>, () => openDialog("ONLY_ME"), !connected || pending || busy, undefined, true)}
    </>}
  </div>;
  const activeDialog = dialog ?? batchAction;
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
      {pinned && <span className="mt-1 flex items-center gap-1 text-[10px]" aria-label="Tin nhắn đã ghim"><Pin className="h-3 w-3"/>Đã ghim</span>}
      <button ref={menuButton} type="button" aria-label="Thao tác tin nhắn" aria-haspopup="menu" aria-expanded={menu} onClick={() => {setMenu(value=>!value);setSubmenu(false);}}
        className={`absolute bottom-0 flex h-11 w-11 items-center justify-center rounded-full bg-white text-slate-500 shadow-sm ring-1 ring-slate-200 transition hover:text-blue-600 dark:bg-slate-800 dark:ring-slate-600 md:opacity-0 md:group-hover/bubble:opacity-100 md:group-focus-within/bubble:opacity-100 [@media(pointer:coarse)]:opacity-100 ${message.isFromSelf ? "right-[calc(100%+6px)]" : "left-[calc(100%+6px)]"}`}><MoreHorizontal className="h-5 w-5"/></button>
    </div>}
    {hover && !mobile && !menu && !activeDialog && <AnchoredPopover anchorRef={anchor} width={168} placement="top" align={message.isFromSelf ? "end" : "start"} role="toolbar" aria-label="Công cụ tin nhắn" className={`${styles.popover} flex gap-1 rounded-xl bg-white p-1 text-slate-600 shadow-lg ring-1 ring-slate-200 motion-safe:animate-[zalo-message-tools-in_120ms_ease-out] dark:bg-slate-800 dark:text-slate-200`} onMouseEnter={keepHover} onMouseLeave={hideHover}>
      {canReply && <button type="button" aria-label="Trả lời tin nhắn" title="Trả lời" disabled={!connected || busy} onClick={onReply} className="rounded-lg p-2 hover:bg-blue-50 disabled:opacity-40"><Reply className="h-4 w-4"/></button>}
      {canForward && <button type="button" aria-label="Chuyển tiếp tin nhắn" title="Chuyển tiếp" disabled={!connected || busy} onClick={() => openDialog("forward")} className="rounded-lg p-2 hover:bg-blue-50 disabled:opacity-40"><Forward className="h-4 w-4"/></button>}
      {(readOnly || capabilities?.reaction?.supported) && <button type="button" aria-label="Thả cảm xúc" title="Thả cảm xúc" disabled={!connected || busy} onClick={() => {setHover(false);onReaction();}} className="rounded-lg p-2 hover:bg-blue-50 disabled:opacity-40"><Smile className="h-4 w-4"/></button>}
      <button type="button" aria-label="Mở menu tin nhắn" title="Thêm" onClick={()=>setMenu(true)} className="rounded-lg p-2 hover:bg-blue-50"><MoreHorizontal className="h-4 w-4"/></button>
    </AnchoredPopover>}
    {menu && (mobile ? <InboxDialog label="Thao tác tin nhắn" presentation="sheet" onClose={closeMenu}>{menuContent}</InboxDialog> : <AnchoredPopover anchorRef={menuButton} width={272} align={message.isFromSelf ? "end" : "start"} role="menu" aria-label="Thao tác tin nhắn" className={`${styles.popover} rounded-xl bg-white shadow-xl ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700`}>{menuContent}</AnchoredPopover>)}
    {activeDialog && <InboxDialog label={activeDialog === "forward" ? "Chuyển tiếp tin nhắn" : activeDialog === "details" ? "Chi tiết tin nhắn" : activeDialog === "reminder" ? "Tạo nhắc hẹn" : activeDialog === "ONLY_ME" ? "Xóa chỉ ở phía tôi" : "Thu hồi với mọi người"} onClose={closeDialog}>
      {activeDialog === "details" ? <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm [&>dd]:break-words">
        <dt className="text-slate-500">Người gửi</dt><dd>{senderName}</dd><dt className="text-slate-500">Thời gian</dt><dd>{new Date(message.sentAt).toLocaleString("vi-VN")}</dd><dt className="text-slate-500">Loại</dt><dd>{message.messageType ?? "Văn bản"}</dd><dt className="text-slate-500">ID tin nhắn</dt><dd>{message.messageId}</dd><dt className="text-slate-500">Nội dung</dt><dd className="whitespace-pre-wrap">{message.message ?? "[Nội dung đính kèm]"}</dd><dt className="text-slate-500">Trạng thái</dt><dd>{message.undoneAt ? "Đã thu hồi" : message.pending ? "Đang chờ xác nhận" : "Đã có trong lịch sử"}</dd><dt className="text-slate-500">Ghim MARTECH</dt><dd>{pinned ? "Đã ghim" : "Chưa ghim"}</dd>
      </dl> : <>
        <div className="mb-4 max-h-40 space-y-2 overflow-auto rounded-xl border-l-4 border-blue-500 bg-blue-50 p-3 text-sm dark:bg-slate-800"><p className="text-xs font-semibold text-blue-600">{sources.length > 1 ? `${sources.length} tin nhắn đã chọn` : senderName}</p>{sources.map(item=><p key={item.messageId} className="whitespace-pre-wrap break-words">{item.message ?? "[Nội dung đính kèm]"}</p>)}</div>
        {activeDialog === "forward" && <>
          <input aria-label="Tìm người hoặc nhóm nhận" placeholder="Tìm người hoặc nhóm trong cùng nick Zalo" value={search} onChange={event=>setSearch(event.target.value)} className="mb-3 w-full rounded-xl border bg-transparent px-3 py-2.5 text-sm"/>
          <div className="max-h-56 overflow-auto rounded-xl border">{targets.map(item=><label key={item.conversationId} className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-blue-50 dark:hover:bg-slate-800"><input type="checkbox" disabled={pending} checked={destinationIds.includes(item.conversationId)} onChange={()=>setDestinationIds(ids=>ids.includes(item.conversationId)?ids.filter(id=>id!==item.conversationId):[...ids,item.conversationId])} className="h-4 w-4 accent-blue-600"/><span className="min-w-0 flex-1 break-words text-sm">{item.name}<span className="block text-xs text-slate-500">{item.threadType === "GROUP" ? "Nhóm" : "Cá nhân"}</span></span>{destinationIds.includes(item.conversationId)&&<Check className="h-4 w-4 text-blue-600"/>}</label>)}{!targets.length&&<p className="p-4 text-sm text-slate-500">Không có hội thoại phù hợp cùng tài khoản nguồn.</p>}</div>
          <p className="mt-2 text-xs text-slate-500">Đã chọn {destinationIds.length} người nhận. Chuyển tiếp nội dung văn bản; không giữ liên kết tin gốc trên Zalo.</p>
        </>}
        {(activeDialog === "ONLY_ME" || activeDialog === "EVERYONE") && <p className="mb-4 text-sm text-slate-600 dark:text-slate-300">{activeDialog === "ONLY_ME" ? "Chỉ xóa ở tài khoản Zalo của bạn. Tin nhắn của người nhận không bị xóa. Thao tác không thể hoàn tác." : "Thu hồi sẽ áp dụng cho mọi người trên Zalo. Thao tác không thể hoàn tác."}</p>}
        {activeDialog === "reminder" && <form onSubmit={event=>void createReminder(event)} className="space-y-3"><label className="block text-sm">Tiêu đề<input required maxLength={500} value={reminderTitle} onChange={event=>setReminderTitle(event.target.value)} className="mt-1 w-full rounded-lg border bg-transparent px-3 py-2"/></label><label className="block text-sm">Thời gian nhắc<input required type="datetime-local" value={startsAt} onChange={event=>setStartsAt(event.target.value)} className="mt-1 w-full min-w-0 rounded-lg border bg-transparent px-3 py-2"/></label><p className="text-xs text-slate-500">Tạo nhắc hẹn thật trong hội thoại Zalo này, theo múi giờ thiết bị. Không lưu quan hệ với tin nhắn gốc.</p><button disabled={pending||!connected} type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-white disabled:opacity-40">{pending ? "Đang xác nhận…" : "Tạo nhắc hẹn"}</button></form>}
        {progress&&<p role="status" className="mt-3 text-sm text-blue-600">{progress}</p>}
        {error&&<p role="alert" className="mt-3 break-words text-sm text-red-600">{error}</p>}
        {activeDialog !== "reminder" && <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" disabled={pending} onClick={closeDialog} className="rounded-lg border px-4 py-2.5">Hủy</button><button type="button" disabled={pending || !connected || (activeDialog === "forward" && (!destinationIds.length || !canForward))} onClick={()=>void (activeDialog === "forward" ? forward() : recall(activeDialog as "ONLY_ME"|"EVERYONE"))} className={`rounded-lg px-4 py-2.5 text-white disabled:opacity-40 ${activeDialog === "forward" ? "bg-blue-600" : "bg-red-600"}`}>{pending ? "Đang xác nhận…" : activeDialog === "forward" ? "Xác nhận chuyển tiếp" : "Xác nhận"}</button></div>}
      </>}
    </InboxDialog>}
  </>;
}

export function ZaloSelectionBar({ messages, onClose, onCopy, onForward, onDelete, canForward, canDelete }: {messages: ActionMessage[]; onClose:()=>void; onCopy:()=>void; onForward:()=>void; onDelete:()=>void; canForward:boolean; canDelete:boolean}) {
  return <div role="toolbar" aria-label="Thao tác tin nhắn đã chọn" className="flex shrink-0 flex-wrap items-center gap-2 border-t border-blue-100 bg-blue-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"><button type="button" aria-label="Hủy chọn tin nhắn" onClick={onClose} className="rounded-lg p-2 hover:bg-blue-100"><X className="h-5 w-5"/></button><span className="flex-1 font-medium">Đã chọn {messages.length}</span><button type="button" disabled={!messages.length || messages.some(item=>!item.message)} onClick={onCopy} className="rounded-lg border bg-white px-3 py-2 dark:bg-slate-800">Copy</button>{canForward&&<button type="button" disabled={!messages.length} onClick={onForward} className="rounded-lg bg-blue-600 px-3 py-2 text-white">Chuyển tiếp</button>}{canDelete&&<button type="button" disabled={!messages.length} onClick={onDelete} className="rounded-lg border border-red-200 bg-white px-3 py-2 text-red-600 dark:bg-slate-800">Xóa phía tôi</button>}</div>;
}
