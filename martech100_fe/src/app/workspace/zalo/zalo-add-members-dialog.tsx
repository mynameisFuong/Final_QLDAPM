"use client";

import { useTranslations } from "next-intl";

import { useEffect, useMemo, useRef, useState } from "react";
import { useUrlFilterState, textFilterCodec, positiveNumberFilterCodec } from "@/lib/use-url-filter-state";
import { createPortal } from "react-dom";
import { Check, ChevronRight, Search } from "lucide-react";
import { ApiError, apiFetch } from "@/lib/api-client";
import { DialogFrame } from "./zalo-contact-tools";
import { normalizeFriendDirectory, type ZaloFriendProfile } from "./zalo-personal-data";
import styles from "./zalo-inbox.module.css";

const categories = ["Tất cả", "Khách hàng", "Gia đình", "Công việc", "Bạn bè", "Trả lời sau"];
const normalize = (value: string) => value.toLocaleLowerCase("vi").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").trim();
type Roster = { conversationId: string; sourceAccountId: string; groupId: string; members: { userId: string }[] };
type Attempt = { requestId: string; memberIds: string[] };
type Receipt = { confirmed?: boolean; action?: string; groupId?: string; sourceAccountId?: string; succeededMemberIds?: string[]; failedMemberIds?: string[]; unknownMemberIds?: string[] };

export function ZaloAddMembersDialog({ conversationId, accountId, groupId, onClose, onAdded }: {
  conversationId: string; accountId: string; groupId: string; onClose: () => void; onAdded: () => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const [query, setQuery] = useUrlFilterState("addMemberQ", "", textFilterCodec);
  const [category, setCategory] = useUrlFilterState("addMemberCategory", "Tất cả", textFilterCodec);
  const [friends, setFriends] = useState<ZaloFriendProfile[]>([]);
  const [joined, setJoined] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useUrlFilterState("addMemberPage", 1, positiveNumberFilterCodec);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rosterReady, setRosterReady] = useState(false);
  const [directoryError, setDirectoryError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(0);
  const [pending, setPending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const sending = useRef(false);
  const mounted = useRef(true);
  const attemptRef = useRef<Attempt | null>(null);
  const settleRef = useRef<((result: Receipt, attempt: Attempt) => boolean) | null>(null);
  const key = `martech:zalo:add-members:${accountId}:${conversationId}`;
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  useEffect(() => {
    try {
      const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (value && typeof value === "object" && "requestId" in value && typeof value.requestId === "string" &&
          "memberIds" in value && Array.isArray(value.memberIds) && value.memberIds.every((id: unknown) => typeof id === "string")) {
        attemptRef.current = value as Attempt;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restore an interrupted local request
        setPending(true);
      }
    } catch { setPending(true); }
  }, [key]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset status before the filtered directory request
    setLoading(true); setDirectoryError(false);
    apiFetch<unknown>(`integrations/zalo-personal/friends?accountId=${encodeURIComponent(accountId)}&page=${page}&limit=100`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
    }).then((response) => {
      if (controller.signal.aborted) return;
      const directory = normalizeFriendDirectory(response);
      if (directory.friends.some((friend) => friend.accountId !== accountId)) throw new Error("Account mismatch");
      setFriends((current) => [...new Map([...(page === 1 ? [] : current), ...directory.friends].map((friend) => [friend.userId, friend])).values()]);
      setHasMore(directory.page < directory.totalPages);
    }).catch(() => { if (!controller.signal.aborted) setDirectoryError(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [accountId, page, version]);

  useEffect(() => {
    const controller = new AbortController();
    apiFetch<Roster>(`inbox/zalo/conversations/${encodeURIComponent(conversationId)}/members`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
    }).then((data) => {
      if (controller.signal.aborted) return;
      if (data.conversationId !== conversationId || data.sourceAccountId !== accountId || data.groupId !== groupId) throw new Error("Group mismatch");
      setJoined(new Set(data.members.map((member) => member.userId))); setRosterReady(true);
    }).catch(() => { if (!controller.signal.aborted) setError(tz("couldNotLoadGroupMembersTryAgain")); });
    return () => controller.abort();
  }, [accountId, conversationId, groupId, version, tz]);

  const visible = useMemo(() => {
    const terms = query.split(/[,;\n]+/).map(normalize).filter(Boolean);
    return friends.filter((friend) => (category === "Tất cả" || friend.tags.some((tag) => normalize(tag.name) === normalize(category))) &&
      (!terms.length || terms.some((term) => normalize(friend.displayName).includes(term) ||
        Boolean(friend.phone && /\d/.test(term) && /^[\d\s+()-]+$/.test(term) && friend.phone.replace(/\D/g, "").includes(term.replace(/\D/g, ""))))));
  }, [friends, category, query]);
  const retry = () => { setError(null); setVersion((value) => value + 1); };
  const toggle = (id: string) => {
    if (sending.current || joined.has(id)) return;
    setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else if (next.size < 50) next.add(id); return next; });
  };

  const settle = (result: Receipt, attempt: Attempt) => {
    if (result.confirmed !== true || result.action !== "ADD" || result.groupId !== groupId || result.sourceAccountId !== accountId) return false;
    const knownIds = (ids: unknown): string[] => Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && attempt.memberIds.includes(id)) : [];
    const rawSuccess = knownIds(result.succeededMemberIds);
    const rawFailure = knownIds(result.failedMemberIds);
    const succeeded = new Set(rawSuccess.filter((id) => !rawFailure.includes(id)));
    const failed = new Set(rawFailure.filter((id) => !rawSuccess.includes(id)));
    setJoined((current) => new Set([...current, ...succeeded]));
    setSelected((current) => new Set([...current].filter((id) => !succeeded.has(id))));
    if (attempt.memberIds.some((id) => !succeeded.has(id) && !failed.has(id))) {
      setError(tz("confirmingTheResultPleaseWaitBeforeResending")); return false;
    }
    sessionStorage.removeItem(key); attemptRef.current = null; setPending(false);
    if (!failed.size) { onAdded(); onClose(); }
    else setError(tz("zaloCouldNotAddPeopleCheckTheirPrivacy", { value1: failed.size }));
    return true;
  };
  useEffect(() => { settleRef.current = settle; });
  useEffect(() => {
    const attempt = attemptRef.current;
    if (!pending || busy || !attempt) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async (index: number) => {
      try {
        const action = await apiFetch<{ requestId: string; status: string; result: Receipt }>(
          `inbox/zalo/actions/${encodeURIComponent(attempt.requestId)}`, {
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
          });
        if (controller.signal.aborted) return;
        if (action.requestId === attempt.requestId && action.result && settleRef.current?.(action.result, attempt)) return;
      } catch { /* Read-only polling never repeats the add-members mutation. */ }
      if (!controller.signal.aborted && index < 2) timer = setTimeout(() => void poll(index + 1), [2000, 7000, 15000][index + 1]);
    };
    timer = setTimeout(() => void poll(0), 2000);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [pending, busy, key]);

  const confirm = async () => {
    if (sending.current || !rosterReady || !selected.size || pending) return;
    const memberIds = [...selected].filter((id) => !joined.has(id));
    if (!memberIds.length) return;
    sending.current = true; setBusy(true); setError(null);
    const attempt = { requestId: crypto.randomUUID(), memberIds };
    try {
      // Persist before the mutation; an uncertain attempt is never sent again.
      sessionStorage.setItem(key, JSON.stringify(attempt));
      attemptRef.current = attempt;
      setPending(true);
      const result = await apiFetch<Receipt>(`inbox/zalo/groups/${encodeURIComponent(conversationId)}/members`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(attempt), signal: AbortSignal.timeout(32_000),
      });
      if (!mounted.current) return;
      if (!settle(result, attempt)) setError(tz("confirmingTheResultPleaseWaitBeforeResending"));
    } catch (caught) {
      if (!mounted.current) return;
      if (caught instanceof ApiError && [400, 401, 404, 422, 429].includes(caught.status)) {
        sessionStorage.removeItem(key); attemptRef.current = null; setPending(false);
        setError(caught.status === 401 ? tz("yourSessionExpiredSignInAgain") : tz("couldNotAddMembersTryAgainLater"));
      } else setError(tz("theResultIsUnconfirmedPleaseWaitBeforeResending"));
    } finally { sending.current = false; if (mounted.current) setBusy(false); }
  };

  return createPortal(<DialogFrame title={tz("addMembers")} description={tz("selectContactsToAddToThisZaloGroup")} compact initialFocusRef={inputRef} onClose={onClose}>
    <div className={styles.addMembersBody}>
      <label className={styles.groupSearch}><Search size={15} aria-hidden="true" /><span className="sr-only">{tz("findContacts")}</span><input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tz("enterANamePhoneNumberOrListOf")} type="search" autoComplete="off" /></label>
      <div className={styles.memberTabsRow}><div className={styles.memberTabs} ref={chipsRef} role="group" aria-label={tz("contactCategories")}>{categories.map((item, index) => <button type="button" key={item} aria-pressed={category === item} onClick={() => setCategory(item)}>{tz(`categories.${index}`)}</button>)}</div><button type="button" className={styles.memberTabsMore} aria-label={tz("scrollCategories")} onClick={() => chipsRef.current?.scrollBy({ left: 180, behavior: "smooth" })}><ChevronRight size={20} /></button></div>
      <div className={styles.groupListHeading}><span>{tz("zaloContacts")}</span>{selected.size > 0 && <span>{tz("selected")} {selected.size}/50</span>}</div>
      <ul className={styles.groupContacts} aria-label={tz("contactList")} aria-busy={loading} onScroll={(event) => { const list = event.currentTarget; if (hasMore && !loading && !directoryError && list.scrollHeight - list.scrollTop - list.clientHeight < 100) setPage((value) => value + 1); }}>
        {visible.map((friend, index) => {
          const initial = friend.displayName.charAt(0).toLocaleUpperCase("vi");
          const section = index === 0 || visible[index - 1].displayName.charAt(0).toLocaleUpperCase("vi") !== initial;
          const already = joined.has(friend.userId);
          const checked = already || selected.has(friend.userId);
          return <li key={friend.userId}>{section && <p className={styles.memberLetter}>{initial}</p>}<button type="button" className={`${styles.groupContact} ${styles.memberContact}`} aria-pressed={checked} disabled={busy || already || (!checked && selected.size >= 50)} onClick={() => toggle(friend.userId)}>
            <span className={styles.groupCheckbox} aria-hidden="true">{checked && <Check size={12} strokeWidth={3} />}</span>
            {friend.avatarUrl ? <img src={friend.avatarUrl} alt="" loading="lazy" className={styles.memberAvatar} /> : <span className={styles.memberAvatar} aria-hidden="true">{initial}</span>}
            <span className="min-w-0 flex-1 truncate">{friend.displayName}{(already || friend.statusText) && <small className={styles.memberSubtitle}>{already ? tz("alreadyJoined") : friend.statusText}</small>}</span>
          </button></li>;
        })}
        {loading && <li className={styles.groupListNotice} role="status">{tz("loadingContacts")}</li>}
        {directoryError && <li className={styles.groupListNotice}><button type="button" onClick={retry}>{tz("couldNotLoadContactsRetry")}</button></li>}
        {!loading && !directoryError && !visible.length && <li className={styles.groupListNotice}>{category === "Tất cả" ? tz("noContactsFound") : tz("noContactsWithTheLabel", { value1: category })}</li>}
        {hasMore && !loading && !directoryError && <li className={styles.groupListNotice}><button type="button" onClick={() => setPage((value) => value + 1)}>{tz("loadMoreContacts")}</button></li>}
      </ul>
    </div>
    {(error || pending) && <p className={styles.groupNotice} role="status">{error || tz("confirmingTheResultPleaseWaitBeforeResending")}{!rosterReady && !busy && <button type="button" className="ml-2 underline" onClick={retry}>{tz("retry")}</button>}</p>}
    <footer className={styles.groupFooter}><button type="button" onClick={onClose}>{tz("cancel")}</button><button type="button" disabled={!selected.size || !rosterReady || busy || pending} onClick={() => void confirm()}>{busy ? tz("adding") : tz("confirm")}</button></footer>
  </DialogFrame>, document.body);
}
