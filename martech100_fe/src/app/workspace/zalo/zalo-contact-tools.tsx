"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AlertCircle,
  Check,
  Eye,
  MessageCircle,
  RefreshCw,
  Search,
  UserCheck,
  UserRoundPlus,
  UsersRound,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/api-client";
import { useZaloGroupCreation } from "./use-zalo-group-creation";
import { useChatViewport } from "@/app/components/use-chat-viewport";
import styles from "./zalo-inbox.module.css";
import {
  filterSyncedZaloContacts,
  canSendZaloFriendRequest,
  friendshipStatusLabel,
  getZaloContactErrorMessage,
  zaloToolConversationName,
  ZALO_CONTACT_API_SUPPORT,
  type ZaloDirectContact,
  type ZaloFriendshipStatus,
  type ZaloToolAccount,
  type ZaloToolConversation,
} from "./zalo-contact-tools-state";

type SyncedContactProfileResponse = {
  conversationId: string;
  source: "SYNCED_TO_ZALO" | "LOCAL_CACHE";
  profile: {
    userId: string | null;
    displayName: string | null;
    zaloName: string | null;
    alias: string | null;
    avatarUrl: string | null;
    phoneNumber: string | null;
    status: string | null;
    globalId: string | null;
    isFriend: boolean | null;
    isBlocked: boolean | null;
    friendRequest: {
      incoming: boolean;
      outgoing: boolean;
      seen: boolean;
      addFriendPrivacy: number;
    } | null;
  };
};

type DirectContactProfileResponse = {
  userId: string;
  displayName: string | null;
  zaloName: string | null;
  avatar: string | null;
  cover: string | null;
  phone: string | null;
  gender: number | null;
  dateOfBirth: number | null;
  dateOfBirthText: string | null;
  status: string | null;
  isFriend: boolean | null;
  isBlocked: boolean | null;
  friendshipStatus: ZaloFriendshipStatus;
};

type DisplayedProfile = DirectContactProfileResponse & {
  accountId: string;
  source: "ZALO_LIVE" | "SYNCED_TO_ZALO" | "LOCAL_CACHE";
  conversationId?: string;
};

type ContactToolsProps = {
  query: string;
  onQueryChange: (value: string) => void;
  accounts: ZaloToolAccount[];
  conversations: ZaloToolConversation[];
  preferredAccountId: string | null;
  readOnly: boolean;
  onOpenConversation: (conversationId: string, notice?: string) => void | Promise<void>;
  onStartConversation?: (contact: ZaloDirectContact) => void | Promise<void>;
};

function accountName(account: ZaloToolAccount, t: (key: string) => string): string {
  return account.displayName?.trim() || t("nickZaloFallback");
}

function Avatar({ name, url, size = "md" }: { name: string; url?: string | null; size?: "sm" | "md" }) {
  const dimension = size === "sm" ? "h-8 w-8" : "h-11 w-11";
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Zalo avatar URLs are dynamic.
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        className={`${dimension} shrink-0 rounded-full object-cover`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex ${dimension} shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-xs font-bold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300`}
    >
      {name.charAt(0).toUpperCase() || "Z"}
    </span>
  );
}

export function DialogFrame({
  title,
  description,
  onClose,
  initialFocusRef,
  children,
  compact = false,
}: {
  title: string;
  description: string;
  onClose: () => void;
  initialFocusRef?: RefObject<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null>;
  children: ReactNode;
  compact?: boolean;
}) {
  const t = useTranslations("workspaceZalo.contactTools");
  const generatedId = useId();
  const titleId = `${generatedId}-title`;
  const descriptionId = `${generatedId}-description`;
  const dialogRef = useRef<HTMLElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useChatViewport(viewportRef);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    initialFocusRef?.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previous?.focus();
    };
  }, [initialFocusRef]);

  return (
    <div
      ref={viewportRef}
      style={{ height: "var(--chat-viewport-height, 100dvh)" }}
      className={`fixed inset-0 z-[80] flex justify-center bg-slate-950/50 backdrop-blur-[2px] ${compact ? "items-center p-2 sm:p-5" : "items-end p-0 sm:items-center sm:p-5"}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        style={{ maxHeight: "calc(var(--chat-viewport-height, 100dvh) - 16px)" }}
        className={`flex w-full flex-col overflow-hidden ${compact ? styles.groupDialog : "max-h-[94dvh] rounded-t-3xl border border-[#E3E9F3] bg-white shadow-2xl dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628] sm:max-w-2xl sm:rounded-3xl"}`}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#E3E9F3] px-5 py-4 dark:border-[rgba(120,160,220,0.14)] sm:px-6">
          <div>
            <h2
              id={titleId}
              className="text-lg font-bold tracking-[-0.02em] text-[#17243D] dark:text-white"
            >
              {title}
            </h2>
            <p
              id={descriptionId}
              className={compact ? "sr-only" : "mt-1 text-xs leading-5 text-[#71819A] dark:text-slate-400"}
            >
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeDialog", { title: title.toLocaleLowerCase("vi") })}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#71819A] transition hover:bg-slate-100 hover:text-[#17243D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068FF] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </header>
        {children}
      </section>
    </div>
  );
}

function AccountSelect({
  accounts,
  value,
  onChange,
  inputRef,
}: {
  accounts: ZaloToolAccount[];
  value: string;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLSelectElement | null>;
}) {
  const t = useTranslations("workspaceZalo.contactTools");
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.08em] text-[#71819A] dark:text-slate-400">
        {t("accountZalo")}
      </span>
      <select
        ref={inputRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-full rounded-xl border border-[#DCE4F0] bg-white px-3.5 text-[13px] font-semibold text-[#17243D] outline-none transition focus:border-[#8DB6FB] focus:ring-4 focus:ring-[#1877F2]/10 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
      >
        {accounts.length === 0 && <option value="">{t("noZaloAccount")}</option>}
        {accounts.map((account) => (
          <option key={account.accountId} value={account.accountId}>
            {accountName(account, t)} · {account.connected ? t("connected") : t("disconnected")}
          </option>
        ))}
      </select>
    </label>
  );
}

function FindPeopleDialog({
  accounts,
  conversations,
  preferredAccountId,
  onClose,
  onOpenConversation,
  onStartConversation,
}: Omit<ContactToolsProps, "query" | "onQueryChange" | "readOnly"> & { onClose: () => void }) {
  const t = useTranslations("workspaceZalo.contactTools");
  const ts = useTranslations("workspaceZalo.contactToolsState");
  const firstAccountId =
    (preferredAccountId && accounts.some((account) => account.accountId === preferredAccountId)
      ? preferredAccountId
      : accounts.find((account) => account.connected)?.accountId) ??
    accounts[0]?.accountId ??
    "";
  const [accountId, setAccountId] = useState(firstAccountId);
  const [search, setSearch] = useState("");
  const [liveResult, setLiveResult] = useState<ZaloDirectContact | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearchedPhone, setHasSearchedPhone] = useState(false);
  const [profile, setProfile] = useState<DisplayedProfile | null>(null);
  const [profileLoadingId, setProfileLoadingId] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [friendTarget, setFriendTarget] = useState<ZaloDirectContact | null>(null);
  const [friendMessage, setFriendMessage] = useState(t("defaultFriendGreeting"));
  const [sendingFriendRequest, setSendingFriendRequest] = useState(false);
  const [friendError, setFriendError] = useState<string | null>(null);
  const [friendNotice, setFriendNotice] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchRequestRef = useRef<AbortController | null>(null);
  const account = accounts.find((item) => item.accountId === accountId) ?? null;
  const syncedResults = useMemo(
    () => filterSyncedZaloContacts(conversations, accountId, ts, search),
    [accountId, conversations, search, ts],
  );
  const looksLikePhone = /^(?:\+?84|0)[\d\s().-]{8,18}$/.test(search.trim());

  useEffect(() => () => searchRequestRef.current?.abort(), []);

  const searchZalo = async () => {
    if (!account?.connected || searching || !search.trim()) return;
    searchRequestRef.current?.abort();
    const controller = new AbortController();
    searchRequestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    setSearching(true);
    setSearchError(null);
    setFriendNotice(null);
    setHasSearchedPhone(true);
    setLiveResult(null);
    setProfile(null);
    try {
      const result = await apiFetch<Omit<ZaloDirectContact, "accountId">>(
        `integrations/zalo-personal/accounts/${encodeURIComponent(account.accountId)}/contacts/search`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ phone: search.trim() }),
          signal: controller.signal,
        },
      );
      if (controller.signal.aborted) return;
      setLiveResult({ ...result, accountId: account.accountId });
    } catch (caughtError) {
      if (controller.signal.aborted) {
        setSearchError(t("searchTimeout"));
      } else {
        setSearchError(getZaloContactErrorMessage(caughtError, "search", ts));
      }
    } finally {
      window.clearTimeout(timeout);
      if (searchRequestRef.current === controller) searchRequestRef.current = null;
      setSearching(false);
    }
  };

  const loadDirectProfile = async (contact: ZaloDirectContact) => {
    if (!account?.connected || profileLoadingId) return;
    setProfileLoadingId(contact.userId);
    setProfileError(null);
    try {
      const result = await apiFetch<DirectContactProfileResponse>(
        `integrations/zalo-personal/accounts/${encodeURIComponent(contact.accountId)}/contacts/${encodeURIComponent(contact.userId)}/profile`,
      );
      setProfile({ ...result, accountId: contact.accountId, source: "ZALO_LIVE" });
    } catch (caughtError) {
      setProfile(null);
      setProfileError(getZaloContactErrorMessage(caughtError, "profile", ts));
    } finally {
      setProfileLoadingId(null);
    }
  };

  const viewProfile = async (conversation: ZaloToolConversation) => {
    if (!account?.connected || profileLoadingId) return;
    setProfileLoadingId(conversation.conversationId);
    setProfileError(null);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const result = await apiFetch<SyncedContactProfileResponse>(
        `inbox/zalo/conversations/${encodeURIComponent(conversation.conversationId)}/profile`,
        { signal: controller.signal },
      );
      const friendshipStatus: ZaloFriendshipStatus = result.profile.isFriend
        ? "FRIEND"
        : result.profile.friendRequest?.incoming
          ? "INCOMING_REQUEST"
          : result.profile.friendRequest?.outgoing
            ? "OUTGOING_REQUEST"
            : result.profile.isFriend === false
              ? "NONE"
              : "UNKNOWN";
      setProfile({
        accountId: conversation.account.accountId,
        conversationId: conversation.conversationId,
        source: result.source,
        userId: result.profile.userId ?? conversation.threadId,
        displayName: result.profile.displayName,
        zaloName: result.profile.zaloName,
        avatar: result.profile.avatarUrl,
        cover: null,
        phone: result.profile.phoneNumber,
        gender: null,
        dateOfBirth: null,
        dateOfBirthText: null,
        status: result.profile.status,
        isFriend: result.profile.isFriend,
        isBlocked: result.profile.isBlocked,
        friendshipStatus,
      });
    } catch (caughtError) {
      setProfile(null);
      setProfileError(
        controller.signal.aborted
          ? t("profileTimeout")
          : getZaloContactErrorMessage(caughtError, "profile", ts),
      );
    } finally {
      window.clearTimeout(timeout);
      setProfileLoadingId(null);
    }
  };

  const profileContact: ZaloDirectContact | null = profile
    ? {
        accountId: profile.accountId,
        userId: profile.userId,
        displayName: profile.displayName ?? profile.zaloName,
        avatar: profile.avatar,
        phone: profile.phone,
        friendshipStatus: profile.friendshipStatus,
      }
    : null;

  const requestFriendship = (contact: ZaloDirectContact) => {
    setFriendTarget(contact);
    setFriendMessage(t("defaultFriendGreeting"));
    setFriendError(null);
    setFriendNotice(null);
  };

  const sendFriendRequest = async () => {
    const isAccepting = friendTarget?.friendshipStatus === "INCOMING_REQUEST";
    if (!friendTarget || sendingFriendRequest || (!isAccepting && !friendMessage.trim())) return;
    setSendingFriendRequest(true);
    setFriendError(null);
    try {
      if (isAccepting) {
        await apiFetch(
          `integrations/zalo-personal/accounts/${encodeURIComponent(friendTarget.accountId)}/contacts/${encodeURIComponent(friendTarget.userId)}/friend-request/accept`,
          { method: "POST" },
        );
      } else {
        await apiFetch(
          `integrations/zalo-personal/accounts/${encodeURIComponent(friendTarget.accountId)}/contacts/${encodeURIComponent(friendTarget.userId)}/friend-request`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: friendMessage.trim() }),
          },
        );
      }
      const nextStatus: ZaloFriendshipStatus = isAccepting ? "FRIEND" : "OUTGOING_REQUEST";
      setLiveResult((current) =>
        current?.accountId === friendTarget.accountId && current.userId === friendTarget.userId
          ? { ...current, friendshipStatus: nextStatus }
          : current,
      );
      setProfile((current) =>
        current?.accountId === friendTarget.accountId && current.userId === friendTarget.userId
          ? {
              ...current,
              friendshipStatus: nextStatus,
              isFriend: nextStatus === "FRIEND",
            }
          : current,
      );
      setFriendTarget(null);
      setFriendNotice(
        nextStatus === "FRIEND"
          ? t("acceptedFriendRequest")
          : t("sentFriendRequest"),
      );
    } catch (caughtError) {
      setFriendError(getZaloContactErrorMessage(caughtError, "friend", ts));
    } finally {
      setSendingFriendRequest(false);
    }
  };

  /**
   * "Nhắn tin" on someone found by phone. Being friends is not a condition:
   * Zalo accepts a first message from a stranger, so this opens the thread
   * and leaves the friend request as the separate, optional action it is.
   */
  const startConversation = async (contact: ZaloDirectContact) => {
    if (!onStartConversation) return;
    setSearchError(null);
    try {
      await onStartConversation(contact);
    } catch (caughtError) {
      setSearchError(getZaloContactErrorMessage(caughtError, "search", ts));
      return;
    }
    onClose();
  };

  return (
    <DialogFrame
      title={t("findPeopleTitle")}
      description={t("findPeopleDescription")}
      onClose={onClose}
      initialFocusRef={searchRef}
    >
      <div className="grid min-h-0 flex-1 grid-rows-[auto_auto_minmax(0,1fr)] overflow-hidden">
        <div className="grid gap-3 border-b border-[#E3E9F3] px-5 py-4 dark:border-[rgba(120,160,220,0.14)] sm:grid-cols-[210px_minmax(0,1fr)] sm:px-6">
          <AccountSelect
            accounts={accounts}
            value={accountId}
            onChange={(value) => {
              setAccountId(value);
              setProfile(null);
              setProfileError(null);
            }}
          />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void searchZalo();
            }}
            className="block"
          >
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.08em] text-[#52627A] dark:text-[#A3B1C6]">
              {t("phoneNumberZalo")}
            </span>
            <span className="relative block">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8290A8]"
              />
              <input
                ref={searchRef}
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setSearchError(null);
                  setHasSearchedPhone(false);
                  setLiveResult(null);
                }}
                placeholder={t("phoneExample")}
                className="h-11 w-full rounded-xl border border-[#DCE4F0] bg-white pl-10 pr-24 text-[13px] text-[#17243D] outline-none transition placeholder:text-[#8290A8] focus:border-[#8DB6FB] focus:ring-4 focus:ring-[#1877F2]/10 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7] dark:placeholder:text-[#6B7A91]"
              />
              <button
                type="submit"
                disabled={!account?.connected || !search.trim() || searching}
                className="absolute right-1.5 top-1/2 inline-flex h-8 -translate-y-1/2 items-center rounded-lg bg-[#0068FF] px-3 text-[11px] font-bold text-white transition hover:bg-[#0059DB] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {searching ? t("searching") : t("findZalo")}
              </button>
            </span>
          </form>
        </div>

        {!account?.connected && account && (
          <div role="status" className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-100 sm:mx-6">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {t("accountDisconnectedNotice")}
          </div>
        )}

        <div className="grid min-h-0 gap-0 overflow-hidden md:grid-cols-[minmax(0,1fr)_270px]">
          <div className="min-h-0 overflow-y-auto px-5 py-4 sm:px-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <p className="text-xs font-semibold text-[#52627A] dark:text-[#A3B1C6]">
                {t("resultsFromZalo")}
              </p>
              <span className="text-[11px] text-[#8A97AD]">{t("noMixingAccountsData")}</span>
            </div>

            {searchError && (
              <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-5 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                {searchError}
              </p>
            )}
            {friendNotice && (
              <p role="status" className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs leading-5 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
                {friendNotice}
              </p>
            )}

            {liveResult && (
              <div className="mb-5 rounded-2xl border border-blue-200 bg-blue-50/60 p-3 dark:border-blue-500/30 dark:bg-blue-500/10">
                <div className="mb-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[#0068FF] dark:text-blue-300">
                  {t("directLookup")}
                </div>
                <div className="flex items-center gap-3">
                  <Avatar name={liveResult.displayName || "Zalo"} url={liveResult.avatar} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-bold text-[#17243D] dark:text-[#E6EDF7]">
                      {liveResult.displayName || t("zaloUserFallback")}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-[#52627A] dark:text-[#A3B1C6]">
                      {liveResult.phone || t("zaloIdLabel", { id: liveResult.userId })}
                    </p>
                    <p className="mt-1 text-[11px] font-semibold text-[#0068FF] dark:text-blue-300">
                      {friendshipStatusLabel(liveResult.friendshipStatus, ts)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void loadDirectProfile(liveResult)}
                    disabled={Boolean(profileLoadingId)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#B9D2FF] bg-white px-3 text-xs font-semibold text-[#315E9F] transition hover:bg-blue-50 disabled:opacity-50 dark:border-blue-500/40 dark:bg-[#111F35] dark:text-blue-200"
                  >
                    <Eye aria-hidden="true" className="h-4 w-4" />
                    {profileLoadingId === liveResult.userId ? t("loadingShort") : t("viewProfile")}
                  </button>
                  {canSendZaloFriendRequest(liveResult.friendshipStatus) && (
                    <button
                      type="button"
                      onClick={() => requestFriendship(liveResult)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#B9D2FF] bg-white px-3 text-xs font-semibold text-[#0068FF] transition hover:bg-blue-50 dark:border-blue-500/40 dark:bg-[#111F35] dark:text-blue-200"
                    >
                      <UserRoundPlus aria-hidden="true" className="h-4 w-4" />
                      {liveResult.friendshipStatus === "INCOMING_REQUEST" ? t("acceptFriend") : t("addFriend")}
                    </button>
                  )}
                  {onStartConversation && <button
                    type="button"
                    onClick={() => void startConversation(liveResult)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0068FF] px-3 text-xs font-semibold text-white transition hover:bg-[#0059DB]"
                  >
                    <MessageCircle aria-hidden="true" className="h-4 w-4" />
                    {t("sendMessage")}
                  </button>}
                </div>
              </div>
            )}

            {!liveResult && !searchError && hasSearchedPhone && !searching && (
              <div className="mb-5 rounded-xl border border-dashed border-[#DCE4F0] px-4 py-6 text-center text-xs text-[#8290A8] dark:border-[rgba(120,160,220,0.2)] dark:text-[#6B7A91]">
                {t("noDirectResult")}
              </div>
            )}

            {!looksLikePhone && search.trim() && (
              <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                {t("phoneOnlyDirectLookupNotice")}
              </p>
            )}

            <div className="mb-3 flex items-center justify-between gap-3 border-t border-[#E3E9F3] pt-4 dark:border-[rgba(120,160,220,0.14)]">
              <p className="text-xs font-semibold text-[#52627A] dark:text-[#A3B1C6]">
                {t("syncedDataCount", { count: syncedResults.length })}
              </p>
            </div>

            {syncedResults.length > 0 ? (
              <ul className="space-y-2">
                {syncedResults.map((conversation) => {
                  const name = zaloToolConversationName(conversation, ts);
                  const loadingProfile = profileLoadingId === conversation.conversationId;
                  return (
                    <li
                      key={conversation.conversationId}
                      className="flex items-center gap-3 rounded-2xl border border-[#E3E9F3] p-3 transition hover:border-[#B9D2FF] hover:bg-[#F8FAFE] dark:border-[rgba(120,160,220,0.16)] dark:hover:border-blue-500/40 dark:hover:bg-[#111F35]"
                    >
                      <Avatar name={name} url={conversation.avatarUrl} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-[#17243D] dark:text-[#E6EDF7]">
                          {name}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[#8290A8] dark:text-[#6B7A91]">
                          {t("zaloIdShort", { id: conversation.threadId })}
                        </p>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button
                          type="button"
                          onClick={() => void viewProfile(conversation)}
                          disabled={!account?.connected || Boolean(profileLoadingId)}
                          title={account?.connected ? t("viewZaloProfileTitle") : t("accountDisconnectedTitle")}
                          aria-label={t("viewProfileAria", { name })}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE4F0] text-[#52627A] transition hover:border-[#9ABEF7] hover:bg-blue-50 hover:text-[#0068FF] disabled:cursor-not-allowed disabled:opacity-45 dark:border-[rgba(120,160,220,0.2)] dark:text-[#A3B1C6] dark:hover:bg-blue-500/10"
                        >
                          {loadingProfile ? (
                            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" />
                          ) : (
                            <Eye aria-hidden="true" className="h-4 w-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onOpenConversation(conversation.conversationId)}
                          title={t("openExistingConversationTitle")}
                          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0068FF] px-3 text-xs font-semibold text-white transition hover:bg-[#0059DB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068FF]"
                        >
                          <MessageCircle aria-hidden="true" className="h-4 w-4" />
                          <span className="hidden sm:inline">{t("openConversation")}</span>
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rounded-xl border border-dashed border-[#DCE4F0] px-4 py-6 text-center text-xs text-[#8290A8] dark:border-[rgba(120,160,220,0.2)] dark:text-[#6B7A91]">
                {t("noMatchingSyncedContact")}
              </p>
            )}
          </div>

          <aside className="min-h-0 overflow-y-auto border-t border-[#E3E9F3] bg-[#F8FAFD] p-4 dark:border-[rgba(120,160,220,0.14)] dark:bg-[#081325]/60 md:border-l md:border-t-0">
            <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-[#52627A] dark:text-[#A3B1C6]">
              {t("zaloProfileTitle")}
            </h3>
            {profileError && (
              <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
                {profileError}
              </p>
            )}
            {!profile && !profileError && (
              <p className="mt-3 text-xs leading-5 text-[#8290A8] dark:text-[#6B7A91]">
                {t("viewProfileHint")}
              </p>
            )}
            {profile && (
              <div className="mt-4">
                <div className="flex items-center gap-3">
                  <Avatar
                    name={profile.displayName || profile.zaloName || "Zalo"}
                    url={profile.avatar}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#17243D] dark:text-[#E6EDF7]">
                      {profile.displayName || profile.zaloName || t("zaloUserFallback")}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#8290A8] dark:text-[#6B7A91]">
                      {friendshipStatusLabel(profile.friendshipStatus, ts)}
                    </p>
                  </div>
                </div>
                <dl className="mt-4 space-y-2 text-xs">
                  {profile.phone && (
                    <div className="rounded-xl bg-white px-3 py-2 dark:bg-[#111F35]">
                      <dt className="text-[#8290A8] dark:text-[#6B7A91]">{t("phoneNumberLabel")}</dt>
                      <dd className="mt-0.5 font-semibold text-[#17243D] dark:text-[#E6EDF7]">
                        {profile.phone}
                      </dd>
                    </div>
                  )}
                  {profile.status && (
                    <div className="rounded-xl bg-white px-3 py-2 dark:bg-[#111F35]">
                      <dt className="text-[#8290A8] dark:text-[#6B7A91]">{t("statusLabel")}</dt>
                      <dd className="mt-0.5 break-words font-medium text-[#17243D] dark:text-[#E6EDF7]">
                        {profile.status}
                      </dd>
                    </div>
                  )}
                  {profile.dateOfBirthText && (
                    <div className="rounded-xl bg-white px-3 py-2 dark:bg-[#111F35]">
                      <dt className="text-[#8290A8] dark:text-[#6B7A91]">{t("dateOfBirthLabel")}</dt>
                      <dd className="mt-0.5 font-medium text-[#17243D] dark:text-[#E6EDF7]">
                        {profile.dateOfBirthText}
                      </dd>
                    </div>
                  )}
                </dl>
                <div className="mt-4 grid gap-2">
                  {profileContact && canSendZaloFriendRequest(profileContact.friendshipStatus) && (
                    <button
                      type="button"
                      onClick={() => requestFriendship(profileContact)}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-[#B9D2FF] bg-white text-xs font-semibold text-[#0068FF] transition hover:bg-blue-50 dark:border-blue-500/40 dark:bg-[#111F35] dark:text-blue-200"
                    >
                      <UserRoundPlus aria-hidden="true" className="h-4 w-4" />
                      {profileContact.friendshipStatus === "INCOMING_REQUEST" ? t("acceptFriendRequest") : t("addFriend")}
                    </button>
                  )}
                  {profileContact && !profile.isBlocked && (profile.conversationId || onStartConversation) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (profile.conversationId) {
                          void Promise.resolve(onOpenConversation(profile.conversationId)).then(onClose);
                        } else {
                          void startConversation(profileContact);
                        }
                      }}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#0068FF] text-xs font-semibold text-white transition hover:bg-[#0059DB]"
                    >
                      <MessageCircle aria-hidden="true" className="h-4 w-4" />
                      {t("sendMessage")}
                    </button>
                  )}
                </div>
                <p className="mt-3 text-[10px] leading-4 text-[#94A3B8]">
                  {t("sourceLabel", { source: profile.source === "LOCAL_CACHE" ? t("sourceLocalCache") : t("sourceZaloLive") })}
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>

      {friendTarget && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-5">
          <section role="alertdialog" aria-modal="true" aria-labelledby="friend-request-title" className="w-full max-w-md rounded-2xl border border-[#E3E9F3] bg-white p-5 shadow-2xl dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0B1628]">
            <h3 id="friend-request-title" className="text-base font-bold text-[#17243D] dark:text-[#E6EDF7]">
              {friendTarget.friendshipStatus === "INCOMING_REQUEST" ? t("acceptFriendTitle") : t("sendFriendRequestTitle")}
            </h3>
            <p className="mt-1 text-xs leading-5 text-[#52627A] dark:text-[#A3B1C6]">
              {t("friendRequestOnlyOnConfirm")}
            </p>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-[0.08em] text-[#71819A]">
                {t("greetingLabel")}
              </span>
              <textarea
                autoFocus
                value={friendMessage}
                onChange={(event) => setFriendMessage(event.target.value)}
                maxLength={150}
                rows={4}
                disabled={sendingFriendRequest}
                className="w-full resize-none rounded-xl border border-[#DCE4F0] bg-white p-3 text-sm text-[#17243D] outline-none transition focus:border-[#8DB6FB] focus:ring-4 focus:ring-[#1877F2]/10 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7]"
              />
              <span className="mt-1 block text-right text-[10px] text-[#94A3B8]">
                {friendMessage.length}/150
              </span>
            </label>
            {friendError && (
              <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200">
                {friendError}
              </p>
            )}
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFriendTarget(null)}
                disabled={sendingFriendRequest}
                className="h-10 rounded-xl border border-[#DCE4F0] px-4 text-xs font-semibold text-[#52627A] dark:border-[rgba(120,160,220,0.2)] dark:text-[#A3B1C6]"
              >
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => void sendFriendRequest()}
                disabled={sendingFriendRequest || !friendMessage.trim()}
                className="h-10 rounded-xl bg-[#0068FF] px-4 text-xs font-semibold text-white transition hover:bg-[#0059DB] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sendingFriendRequest ? t("sendingEllipsis") : t("confirm")}
              </button>
            </div>
          </section>
        </div>
      )}
    </DialogFrame>
  );
}

function conciseGroupError(message: string, contacts = false) {
  if (/đang trống|NEVER_SYNCED/i.test(message)) return "Danh bạ trống. Hãy đồng bộ danh bạ Zalo.";
  if (/offline|mất kết nối|ZALO_ACCOUNT_OFFLINE/i.test(message)) return "Zalo mất kết nối. Vui lòng kết nối lại.";
  if (/401|đăng nhập|JWT/i.test(message)) return "Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.";
  if (/chưa xác|không xác định|chưa đồng bộ|GROUP_NOT_VERIFIED|UNCERTAIN|mã yêu cầu|mã tác vụ|phản hồi chậm/i.test(message)) return "Đang xác nhận kết quả. Bạn có thể đóng cửa sổ.";
  if (contacts) return "Không tải được danh bạ. Vui lòng thử lại.";
  const text = message.replace(/\[[^\]]*\]|\([^)]*Zalo[^)]*\)/g, "").trim();
  return text.length <= 130 && !/[A-Z]{3,}_/.test(text) ? text : "Chưa thể tạo nhóm. Vui lòng thử lại sau.";
}

function CreateGroupDialog({
  accounts,
  preferredAccountId,
  onClose,
  onOpenConversation,
}: Pick<ContactToolsProps, "accounts" | "preferredAccountId" | "onOpenConversation"> & {
  onClose: () => void;
}) {
  const tz = useTranslations("inbox.zaloTools");
  const t = useTranslations("workspaceZalo.contactTools");
  const { account, groupName, setGroupName, memberQuery, selectedIds, selectedMembers, candidates, loading, hasMore, searchError, busy, error, duplicateAttempt, ready, validationErrors, create, search, toggleMember, loadMore, retrySearch } = useZaloGroupCreation(accounts, preferredAccountId, onOpenConversation, onClose);
  const nameRef = useRef<HTMLInputElement>(null);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const notice = error ? conciseGroupError(error) : !account?.connected && ready
    ? tz("zaloDisconnectedReconnectToContinue")
    : duplicateAttempt ? tz("confirmingTheResultYouMayCloseThisWindow") : null;

  return (
    <DialogFrame title={t("createGroupTitle")} description={tz("nameTheGroupAndSelectMembersFromYour")} onClose={() => { if (!busy) onClose(); }} compact initialFocusRef={nameRef}>
      <fieldset disabled={busy || !ready} className={styles.groupFields}>
        <label className={styles.groupName}>
          <span className={styles.groupAvatar} aria-hidden="true"><UsersRound size={23} strokeWidth={1.5} /></span>
          <span className="sr-only">{t("groupNameLabel")}</span>
          <input ref={nameRef} value={groupName} onChange={(event) => setGroupName(event.target.value)} maxLength={100} placeholder={tz("enterGroupName")} autoComplete="off" />
        </label>
        <label className={styles.groupSearch}>
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">{tz("searchZaloContacts")}</span>
          <input type="search" value={memberQuery} onChange={(event) => search(event.target.value)} maxLength={100} placeholder={tz("searchContactsByNameOrUid")} autoComplete="off" />
        </label>
        {selectedMembers.length > 0 && <div className={styles.groupSelected} aria-label={tz("selectedMembers2")}>
          {selectedMembers.map((member) => <button type="button" key={member.userId} onClick={() => toggleMember(member)} aria-label={tz("deselect", { value1: member.name || member.userId })}>
            <span className="truncate">{member.name || member.userId}</span><X size={13} aria-hidden="true" />
          </button>)}
        </div>}
        <div className={styles.groupListHeading}><span>{tz("zaloContacts")}</span><span>{selectedIds.length > 0 ? tz("selected50", { value1: selectedIds.length }) : tz("all")}</span></div>
        <ul className={styles.groupContacts} aria-label={tz("zaloContacts")} aria-busy={loading} onScroll={(event) => {
          const list = event.currentTarget;
          if (hasMore && !loading && !searchError && list.scrollHeight - list.scrollTop - list.clientHeight < 100) loadMore();
        }}>
          {candidates.map((candidate) => {
            const name = candidate.name?.trim() || t("zaloUserFallback");
            const checked = selected.has(candidate.userId);
            return <li key={candidate.userId}><button type="button" aria-pressed={checked} disabled={!checked && selectedIds.length >= 50} onClick={() => toggleMember(candidate)} className={styles.groupContact}>
              <span className={styles.groupCheckbox} aria-hidden="true">{checked && <Check size={12} strokeWidth={3} />}</span>
              <Avatar name={name} url={candidate.avatarUrl} size="sm" />
              <span className="min-w-0 flex-1 truncate">{name}{!candidate.name?.trim() && <small className="block truncate text-[11px] text-slate-400">UID: {candidate.userId}</small>}</span>
            </button></li>;
          })}
          {loading && <li role="status" className={styles.groupListNotice}>{tz("loadingContacts")}</li>}
          {searchError && <li role="alert" className={styles.groupListNotice}><span>{conciseGroupError(searchError, true)}</span><button type="button" onClick={retrySearch} className="ml-2 text-blue-400 hover:underline">{t("retry")}</button></li>}
          {!loading && !searchError && !candidates.length && <li className={styles.groupListNotice}>{tz("noContactsFound")}</li>}
        </ul>
      </fieldset>
      {notice && <p role="status" className={styles.groupNotice}>{notice}</p>}
      <footer className={styles.groupFooter}>
        <button type="button" onClick={onClose} disabled={busy}>{t("close")}</button>
        <button type="button" onClick={() => void create()} disabled={busy || !ready || Boolean(duplicateAttempt) || validationErrors.length > 0}>
          {busy ? tz("creating") : t("createGroup")}
        </button>
      </footer>
    </DialogFrame>
  );
}
type ReceivedFriendRequestItem = {
  userId: string;
  displayName: string;
  zaloName: string | null;
  avatarUrl: string | null;
  phoneNumber: string | null;
  message: string | null;
  sentAt: string | null;
  seen: boolean;
};

type UnifiedFriendRequestItem = ReceivedFriendRequestItem & {
  accountId: string;
  accountLabel: string;
};

function formatRequestTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function FriendRequestsDialog({
  accounts,
  onClose,
  onStartConversation,
  onDecisionCompleted,
}: {
  accounts: ZaloToolAccount[];
  onClose: () => void;
  onStartConversation?: (contact: ZaloDirectContact) => void | Promise<void>;
  onDecisionCompleted?: (accountId: string, remainingCount: number) => void;
}) {
  const t = useTranslations("workspaceZalo.contactTools");
  const ts = useTranslations("workspaceZalo.contactToolsState");
  const [requests, setRequests] = useState<UnifiedFriendRequestItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"accept" | "reject" | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const connectedAccounts = useMemo(
    () => accounts.filter((account) => account.connected),
    [accounts],
  );
  const connectedKey = useMemo(
    () => connectedAccounts.map((a) => `${a.accountId}:${a.displayName ?? ""}`).join("|"),
    [connectedAccounts],
  );

  useEffect(() => {
    if (connectedAccounts.length === 0) return;

    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const results = await Promise.allSettled(
          connectedAccounts.map(async (account) => {
            const res = await apiFetch<{ requests: ReceivedFriendRequestItem[] }>(
              `integrations/zalo-personal/accounts/${encodeURIComponent(account.accountId)}/friend-requests/received`,
            );
            const list = Array.isArray(res.requests) ? res.requests : [];
            const label = accountName(account, t);
            return {
              accountId: account.accountId,
              items: list.map((item) => ({
                ...item,
                accountId: account.accountId,
                accountLabel: label,
              })),
            };
          }),
        );
        if (cancelled) return;

        const merged: UnifiedFriendRequestItem[] = [];
        let firstError: unknown = null;
        for (const result of results) {
          if (result.status === "fulfilled") {
            merged.push(...result.value.items);
            onDecisionCompleted?.(result.value.accountId, result.value.items.length);
          } else if (!firstError) {
            firstError = result.reason;
          }
        }
        merged.sort((a, b) => {
          const timeA = a.sentAt ? Date.parse(a.sentAt) : 0;
          const timeB = b.sentAt ? Date.parse(b.sentAt) : 0;
          return (Number.isFinite(timeB) ? timeB : 0) - (Number.isFinite(timeA) ? timeA : 0);
        });
        setRequests(merged);
        if (firstError && merged.length === 0) {
          setError(getZaloContactErrorMessage(firstError, "friend", ts));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();

    return () => {
      cancelled = true;
    };
  }, [connectedAccounts, connectedKey, reloadTick, t, ts, onDecisionCompleted]);

  const visibleRequests = connectedAccounts.length > 0 ? requests : [];
  const visibleLoading = connectedAccounts.length > 0 ? loading : false;
  const visibleError =
    connectedAccounts.length === 0
      ? "Chưa có nick Zalo nào đang kết nối để tải lời mời kết bạn."
      : error;

  const handleDecision = async (
    item: UnifiedFriendRequestItem,
    action: "accept" | "reject",
  ) => {
    const key = `${item.accountId}:${item.userId}`;
    if (busyKey) return;
    setBusyKey(key);
    setBusyAction(action);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `integrations/zalo-personal/accounts/${encodeURIComponent(item.accountId)}/contacts/${encodeURIComponent(item.userId)}/friend-request/${action}`,
        { method: "POST" },
      );
      setRequests((prev) => {
        const next = prev.filter(
          (row) => !(row.accountId === item.accountId && row.userId === item.userId),
        );
        const remainingForAccount = next.filter((row) => row.accountId === item.accountId).length;
        onDecisionCompleted?.(item.accountId, remainingForAccount);
        return next;
      });
      setNotice(
        action === "accept"
          ? `Đã chấp nhận lời mời kết bạn của ${item.displayName}.`
          : `Đã từ chối lời mời kết bạn của ${item.displayName}.`,
      );
    } catch (caughtError) {
      setError(getZaloContactErrorMessage(caughtError, "friend", ts));
    } finally {
      setBusyKey(null);
      setBusyAction(null);
    }
  };

  return (
    <DialogFrame
      title="Lời mời kết bạn Zalo"
      description="Hiển thị tất cả lời mời kết bạn đang chờ từ các nick Zalo đang kết nối."
      onClose={onClose}
    >
      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E3E9F3] px-5 py-3 dark:border-[rgba(120,160,220,0.14)] sm:px-6">
          <p className="text-[13px] font-medium text-[#52627A] dark:text-slate-300">
            {visibleLoading
              ? "Đang tải lời mời kết bạn…"
              : `${visibleRequests.length} lời mời đang chờ (${connectedAccounts.length} nick đang kết nối)`}
          </p>
          <button
            type="button"
            onClick={() => setReloadTick((n) => n + 1)}
            disabled={visibleLoading || connectedAccounts.length === 0}
            className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#DCE4F0] bg-white px-3 text-[12px] font-semibold text-[#17243D] transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#111F35] dark:text-[#E6EDF7] dark:hover:bg-[#172844]"
          >
            <RefreshCw aria-hidden="true" className={`h-3.5 w-3.5 ${visibleLoading ? "animate-spin" : ""}`} />
            Tải lại
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-5 py-4 sm:px-6">
          {notice && (
            <div
              role="status"
              className="mb-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
            >
              <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {visibleError && (
            <div
              role="alert"
              className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs leading-5 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
            >
              <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{visibleError}</span>
            </div>
          )}

          {visibleLoading ? (
            <p role="status" className="py-10 text-center text-sm text-[#71819A] dark:text-slate-400">
              Đang tải danh sách lời mời kết bạn…
            </p>
          ) : visibleRequests.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#71819A] dark:text-slate-400">
              Không có lời mời kết bạn nào đang chờ.
            </p>
          ) : (
            <ul className="space-y-3">
              {visibleRequests.map((item) => {
                const itemKey = `${item.accountId}:${item.userId}`;
                const isItemBusy = busyKey === itemKey;
                const formattedTime = formatRequestTime(item.sentAt);
                return (
                  <li
                    key={itemKey}
                    className="flex flex-col gap-3 rounded-2xl border border-[#E3E9F3] bg-[#FAFCFF] p-3.5 dark:border-[rgba(120,160,220,0.16)] dark:bg-[#101D33] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <Avatar name={item.displayName} url={item.avatarUrl} />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-[14px] font-bold text-[#17243D] dark:text-white">
                            {item.displayName}
                          </p>
                          <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#0068FF] dark:bg-blue-500/15 dark:text-sky-300">
                            {item.accountLabel}
                          </span>
                          {formattedTime && (
                            <span className="text-[11px] text-[#8290A8] dark:text-slate-400">
                              {formattedTime}
                            </span>
                          )}
                        </div>
                        {item.phoneNumber && (
                          <p className="mt-0.5 text-[12px] text-[#52627A] dark:text-slate-400">
                            {item.phoneNumber}
                          </p>
                        )}
                        {item.message && (
                          <p className="mt-1 rounded-lg bg-white px-2.5 py-1.5 text-[12px] leading-4 text-[#475569] ring-1 ring-[#E3E9F3] dark:bg-[#0B1628] dark:text-slate-300 dark:ring-slate-800">
                            “{item.message}”
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDecision(item, "accept")}
                        disabled={Boolean(busyKey)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0068FF] px-3 text-xs font-semibold text-white transition hover:bg-[#0057D9] disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <Check aria-hidden="true" className="h-3.5 w-3.5" />
                        {isItemBusy && busyAction === "accept" ? "Đang duyệt…" : "Chấp nhận"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDecision(item, "reject")}
                        disabled={Boolean(busyKey)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-rose-900/60 dark:bg-[#0B1628] dark:text-rose-300 dark:hover:bg-rose-950/30"
                      >
                        <X aria-hidden="true" className="h-3.5 w-3.5" />
                        {isItemBusy && busyAction === "reject" ? "Đang từ chối…" : "Từ chối"}
                      </button>
                      {onStartConversation && (
                        <button
                          type="button"
                          onClick={async () => {
                            await onStartConversation({
                              accountId: item.accountId,
                              userId: item.userId,
                              displayName: item.displayName,
                              avatar: item.avatarUrl,
                              phone: item.phoneNumber,
                              friendshipStatus: "INCOMING_REQUEST",
                            });
                            onClose();
                          }}
                          disabled={Boolean(busyKey)}
                          title="Nhắn tin"
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#DCE4F0] bg-white text-[#52627A] transition hover:border-[#9ABEF7] hover:text-[#0068FF] disabled:opacity-60 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0B1628] dark:text-slate-300"
                        >
                          <MessageCircle aria-hidden="true" className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </DialogFrame>
  );
}

export function ZaloInboxContactTools({
  searchRef,
  accounts,
  conversations,
  preferredAccountId,
  readOnly,
  onOpenConversation,
  onStartConversation,
}: Omit<ContactToolsProps, "query" | "onQueryChange"> & { searchRef: React.RefObject<HTMLInputElement | null> }) {
  const t = useTranslations("workspaceZalo.contactTools");
  const [findOpen, setFindOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [friendRequestsOpen, setFriendRequestsOpen] = useState(false);
  const [pendingByAccount, setPendingByAccount] = useState<Record<string, number>>({});

  const connectedAccountIdsKey = useMemo(
    () =>
      accounts
        .filter((account) => account.connected)
        .map((account) => account.accountId)
        .sort()
        .join(","),
    [accounts],
  );

  useEffect(() => {
    if (readOnly || !connectedAccountIdsKey) return;
    const ids = connectedAccountIdsKey.split(",").filter(Boolean);
    let cancelled = false;

    const fetchCounts = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const results = await Promise.allSettled(
        ids.map(async (id) => {
          const res = await apiFetch<{ requests?: ReceivedFriendRequestItem[] }>(
            `integrations/zalo-personal/accounts/${encodeURIComponent(id)}/friend-requests/received`,
          );
          return [id, Array.isArray(res.requests) ? res.requests.length : 0] as const;
        }),
      );
      if (cancelled) return;
      setPendingByAccount((previous) => {
        const next: Record<string, number> = {};
        for (const id of ids) {
          if (typeof previous[id] === "number") next[id] = previous[id];
        }
        for (const result of results) {
          if (result.status === "fulfilled") {
            const [id, count] = result.value;
            next[id] = count;
          }
        }
        return next;
      });
    };

    void fetchCounts();
    const handleChanged = () => {
      void fetchCounts();
    };
    window.addEventListener("zalo:friend-requests-changed", handleChanged);
    const interval = window.setInterval(() => {
      void fetchCounts();
    }, 60_000);

    return () => {
      cancelled = true;
      window.removeEventListener("zalo:friend-requests-changed", handleChanged);
      window.clearInterval(interval);
    };
  }, [connectedAccountIdsKey, readOnly]);

  const pendingFriendRequestCount = useMemo(() => {
    if (readOnly || !connectedAccountIdsKey) return 0;
    const connectedSet = new Set(connectedAccountIdsKey.split(",").filter(Boolean));
    if (preferredAccountId && connectedSet.has(preferredAccountId)) {
      return pendingByAccount[preferredAccountId] ?? 0;
    }
    let total = 0;
    for (const id of connectedSet) {
      total += pendingByAccount[id] ?? 0;
    }
    return total;
  }, [connectedAccountIdsKey, pendingByAccount, preferredAccountId, readOnly]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target;
      const isEditing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if (event.key === "/" && !isEditing) {
        event.preventDefault();
        searchRef.current?.focus();
        return;
      }
      if (readOnly || !(event.ctrlKey || event.metaKey) || !event.shiftKey) return;
      if (event.key.toLocaleLowerCase("vi") === "f") {
        event.preventDefault();
        setFindOpen(true);
      }
      if (event.key.toLocaleLowerCase("vi") === "g") {
        event.preventDefault();
        setGroupOpen(true);
      }
    };
    document.addEventListener("keydown", handleShortcut);
    return () => document.removeEventListener("keydown", handleShortcut);
  }, [readOnly, searchRef]);

  const handleFriendRequestsCountChange = useCallback(
    (accId: string, remainingCount: number) => {
      setPendingByAccount((previous) =>
        previous[accId] === remainingCount
          ? previous
          : { ...previous, [accId]: remainingCount },
      );
    },
    [],
  );

  const unavailableTitle = readOnly
    ? t("unavailableReadOnlyTitle")
    : undefined;

  return (
    <>
        <button
          type="button"
          onClick={() => setFindOpen(true)}
          disabled={readOnly}
          title={unavailableTitle ?? t("findPeopleShortcutTitle")}
          aria-label={t("findPeopleAria")}
          aria-keyshortcuts="Control+Shift+F Meta+Shift+F"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DCE4F0] text-[#52627A] transition hover:border-[#9ABEF7] hover:bg-blue-50 hover:text-[#0068FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068FF] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[rgba(120,160,220,0.2)] dark:text-[#A3B1C6] dark:hover:bg-blue-500/10"
        >
          <UserRoundPlus aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={() => setFriendRequestsOpen(true)}
          disabled={readOnly}
          title={
            unavailableTitle ??
            (pendingFriendRequestCount > 0
              ? `Lời mời kết bạn (${pendingFriendRequestCount} đang chờ)`
              : "Lời mời kết bạn")
          }
          aria-label={
            pendingFriendRequestCount > 0
              ? `Lời mời kết bạn (${pendingFriendRequestCount} đang chờ)`
              : "Lời mời kết bạn"
          }
          className={`relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068FF] disabled:cursor-not-allowed disabled:opacity-40 ${
            pendingFriendRequestCount > 0
              ? "border-rose-300 bg-rose-50/80 text-rose-600 shadow-[0_0_0_2px_rgba(244,63,94,0.12)] hover:border-rose-400 hover:bg-rose-100/80 dark:border-rose-500/45 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
              : "border-[#DCE4F0] text-[#52627A] hover:border-[#9ABEF7] hover:bg-blue-50 hover:text-[#0068FF] dark:border-[rgba(120,160,220,0.2)] dark:text-[#A3B1C6] dark:hover:bg-blue-500/10"
          }`}
        >
          <UserCheck aria-hidden="true" className="h-[18px] w-[18px]" />
          {pendingFriendRequestCount > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white dark:ring-[#0B1628]"
            >
              {pendingFriendRequestCount > 99 ? "99+" : pendingFriendRequestCount}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setGroupOpen(true)}
          disabled={readOnly}
          title={unavailableTitle ?? t("createGroupShortcutTitle")}
          aria-label={t("createGroupAria")}
          aria-keyshortcuts="Control+Shift+G Meta+Shift+G"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#DCE4F0] text-[#52627A] transition hover:border-[#9ABEF7] hover:bg-blue-50 hover:text-[#0068FF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0068FF] disabled:cursor-not-allowed disabled:opacity-40 dark:border-[rgba(120,160,220,0.2)] dark:text-[#A3B1C6] dark:hover:bg-blue-500/10"
        >
          <UsersRound aria-hidden="true" className="h-[18px] w-[18px]" />
        </button>

      {findOpen && (
        <FindPeopleDialog
          accounts={accounts}
          conversations={conversations}
          preferredAccountId={preferredAccountId}
          onClose={() => setFindOpen(false)}
          onOpenConversation={async (conversationId) => {
            await onOpenConversation(conversationId);
            setFindOpen(false);
          }}
          onStartConversation={onStartConversation}
        />
      )}
      {friendRequestsOpen && (
        <FriendRequestsDialog
          accounts={accounts}
          onClose={() => setFriendRequestsOpen(false)}
          onStartConversation={onStartConversation}
          onDecisionCompleted={handleFriendRequestsCountChange}
        />
      )}
      {groupOpen && (
        <CreateGroupDialog
          accounts={accounts}
          onOpenConversation={onOpenConversation}
          preferredAccountId={preferredAccountId}
          onClose={() => setGroupOpen(false)}
        />
      )}
    </>
  );
}
