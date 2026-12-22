"use client";

import { assertConfirmedZaloSend } from "../zalo-inbox-state";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useUrlFilterState, textFilterCodec, positiveNumberFilterCodec } from "@/lib/use-url-filter-state";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ContactRound,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Tag,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { listZaloPersonalAccounts } from "@/services/integrations";
import { EmptyState } from "@/app/workspace/components";
import { ZaloWorkspaceScaffold } from "../zalo-workspace-scaffold";
import {
  canAttemptSend,
  formatZaloTimestamp,
  mergeZaloProfile,
  normalizeFriendDirectory,
  type ZaloDirectoryAccount,
  type ZaloDirectoryTag,
  type ZaloFriendDirectory,
  type ZaloFriendProfile,
} from "../zalo-personal-data";

type T = ReturnType<typeof useTranslations>;

const PAGE_SIZE = 20;
const SYNC_POLL_INTERVAL_MS = 1000;
const SYNC_POLL_TIMEOUT_MS = 240000;
const TERMINAL_SYNC_STATUSES = new Set(["SUCCESS", "PARTIAL", "ERROR"]);
const SYNC_ERROR_MESSAGE_KEYS: Record<string, string> = {
  ACCOUNT_OFFLINE: "syncErrorAccountOffline",
  INVALID_PROVIDER_RESPONSE: "syncErrorInvalidProviderResponse",
  PAGINATION_STALLED: "syncErrorPaginationStalled",
  PROVIDER_OR_STORAGE_ERROR: "syncErrorProviderOrStorage",
  REQUEST_TIMEOUT: "syncErrorRequestTimeout",
  SYNC_INTERRUPTED: "syncErrorInterrupted",
  SYNC_TIMEOUT: "syncErrorTimeout",
};

type FriendSyncAccepted = {
  runId: string;
  accountIds: string[];
};

type FriendSyncAccount = {
  accountId: string;
  runId: string | null;
  status: string;
  processed: number;
  errorCode: string | null;
  lastSuccessAt: string | null;
};

type FriendSyncStatus = {
  accounts: FriendSyncAccount[];
};

const wait = (milliseconds: number) =>
  new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));

const NEW_CONVERSATION_POLL_ATTEMPTS = 6;
const NEW_CONVERSATION_POLL_INTERVAL_MS = 700;

/**
 * Right after sending a contact's first message, the conversation it just
 * created hasn't necessarily landed yet — the Zalo listener persists it a
 * beat later. Poll the live inbox (not the periodic friend-directory sync)
 * briefly for the matching thread instead of giving up on the first miss.
 */
async function findConversationId(accountId: string, threadId: string) {
  for (let attempt = 0; attempt < NEW_CONVERSATION_POLL_ATTEMPTS; attempt += 1) {
    try {
      const result = await apiFetch<{ conversations: { conversationId: string; threadId: string }[] }>(
        `inbox/zalo/conversations?accountId=${encodeURIComponent(accountId)}`,
      );
      const match = result.conversations.find((item) => item.threadId === threadId);
      if (match) return match.conversationId;
    } catch {
      // Keep polling — a transient failure here shouldn't abandon the search early.
    }
    if (attempt < NEW_CONVERSATION_POLL_ATTEMPTS - 1) await wait(NEW_CONVERSATION_POLL_INTERVAL_MS);
  }
  return null;
}

async function waitForFriendSync({ runId, accountIds }: FriendSyncAccepted, t: T) {
  const deadline = Date.now() + SYNC_POLL_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const response = await apiFetch<FriendSyncStatus>(
      "integrations/zalo-personal/friends/sync-status",
    );
    const accounts = response.accounts.filter(
      (account) => accountIds.includes(account.accountId) && account.runId === runId,
    );
    if (
      accounts.length === accountIds.length &&
      accounts.every((account) => TERMINAL_SYNC_STATUSES.has(account.status))
    ) {
      return accounts;
    }
    await wait(SYNC_POLL_INTERVAL_MS);
  }
  throw new Error(t("syncWaitTimeout"));
}
const emptyDirectory: ZaloFriendDirectory = {
  friends: [],
  page: 1,
  limit: PAGE_SIZE,
  total: 0,
  totalPages: 1,
  lastSyncedAt: null,
  syncStatus: null,
  syncError: null,
};

function avatar({ name, url, large = false, t }: { name: string; url: string | null; large?: boolean; t: T }) {
  const size = large ? "h-20 w-20 text-2xl" : "h-11 w-11 text-sm";
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- URL comes from the Zalo backend.
      <img
        src={url}
        alt={t("avatarAlt", { name })}
        referrerPolicy="no-referrer"
        className={`${size} shrink-0 rounded-full border-2 border-white object-cover shadow-sm dark:border-slate-800`}
      />
    );
  }
  return (
    <span className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] font-bold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300`}>
      {name.charAt(0).toLocaleUpperCase("vi") || t("avatarFallback")}
    </span>
  );
}

function normalizeTags(response: unknown): ZaloDirectoryTag[] {
  const payload = Array.isArray(response)
    ? response
    : typeof response === "object" && response !== null && Array.isArray((response as { tags?: unknown }).tags)
      ? (response as { tags: unknown[] }).tags
      : [];
  return payload.flatMap((value) => {
    if (typeof value !== "object" || value === null) return [];
    const tag = value as Record<string, unknown>;
    if (typeof tag.id !== "string" || typeof tag.name !== "string") return [];
    return [{ id: tag.id, name: tag.name, color: typeof tag.color === "string" ? tag.color : "#64748B" }];
  });
}

function genderLabel(value: ZaloFriendProfile["gender"], t: T): string {
  if (value === 0 || value === "0" || String(value).toLowerCase() === "female") return t("genderFemale");
  if (value === 1 || value === "1" || String(value).toLowerCase() === "male") return t("genderMale");
  return typeof value === "string" && value.trim() ? value : t("genderPrivate");
}

function DirectorySkeleton({ t }: { t: T }) {
  return (
    <div role="status" aria-label={t("loadingDirectory")} className="space-y-3">
      {[0, 1, 2, 3, 4].map((item) => (
        <div key={item} className="flex animate-pulse items-center gap-3 rounded-2xl border border-[#E7ECF4] bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
          <span className="h-11 w-11 rounded-full bg-slate-200 dark:bg-slate-700" />
          <div className="min-w-0 flex-1 space-y-2">
            <span className="block h-3 w-40 rounded bg-slate-200 dark:bg-slate-700" />
            <span className="block h-2.5 w-64 max-w-full rounded bg-slate-100 dark:bg-slate-800" />
          </div>
          <span className="hidden h-6 w-24 rounded-full bg-slate-100 dark:bg-slate-800 sm:block" />
        </div>
      ))}
    </div>
  );
}

function ProfilePanel({
  profile,
  loading,
  error,
  availableTags,
  savingTags,
  accountConnected,
  onToggleTag,
  onClose,
  onOpenConversation,
  onStartConversation,
  onCreateTag,
  t,
}: {
  profile: ZaloFriendProfile;
  loading: boolean;
  error: string | null;
  availableTags: ZaloDirectoryTag[];
  savingTags: boolean;
  accountConnected: boolean;
  onToggleTag: (tagId: string) => void;
  onClose: () => void;
  onOpenConversation: () => void;
  onStartConversation: (message: string) => Promise<void>;
  onCreateTag: (name: string) => Promise<void>;
  t: T;
}) {
  const canOpenConversation = Boolean(profile.conversationId) && profile.isBlocked !== true;
  const canStartConversation =
    !profile.conversationId &&
    accountConnected &&
    profile.isFriend !== false &&
    profile.isBlocked !== true;
  const [composing, setComposing] = useState(false);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const [tagName, setTagName] = useState("");
  const [creatingTag, setCreatingTag] = useState(false);
  const [tagError, setTagError] = useState<string | null>(null);

  const createTag = async () => {
    if (!tagName.trim() || creatingTag) return;
    setCreatingTag(true);
    setTagError(null);
    try {
      await onCreateTag(tagName.trim());
      setTagName("");
    } catch (error) {
      setTagError(error instanceof Error ? error.message : t("createTagError"));
    } finally {
      setCreatingTag(false);
    }
  };

  const confirmSend = async () => {
    const text = message.trim();
    if (!text || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    try {
      await onStartConversation(text);
      setMessage("");
      setComposing(false);
    } catch (caughtError) {
      setSendError(
        caughtError instanceof Error
          ? caughtError.message
          : t("sendMessageError"),
      );
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };
  return (
    <aside className="overflow-hidden rounded-3xl border border-[#E1E8F2] bg-white shadow-[0_14px_40px_rgba(28,56,104,0.09)] dark:border-slate-800 dark:bg-[#111827] xl:sticky xl:top-5">
      <div className="relative h-32 bg-gradient-to-br from-[#1685FF] via-[#0068FF] to-[#1746B2]">
        {profile.coverUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- URL comes from the Zalo backend.
          <img src={profile.coverUrl} alt={t("coverAlt")} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        )}
        <button type="button" onClick={onClose} aria-label={t("closeProfile")} className="absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/30 text-white backdrop-blur transition hover:bg-slate-950/45">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="relative px-5 pb-5">
        <div className="-mt-10 flex items-end gap-3">
          {avatar({ name: profile.displayName, url: profile.avatarUrl, large: true, t })}
          <div className="min-w-0 pb-1">
            <h2 className="truncate text-lg font-bold text-[#17243D] dark:text-white">{profile.displayName}</h2>
            <p className="truncate text-xs text-[#71819A] dark:text-slate-400">{t("viaAccount", { account: profile.accountName })}</p>
          </div>
        </div>

        {loading && <div className="mt-4 h-1 overflow-hidden rounded-full bg-blue-100 dark:bg-blue-950"><div className="h-full w-2/3 animate-pulse rounded-full bg-[#0068FF]" /></div>}
        {error && <p role="alert" className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{error}</p>}

        <dl className="mt-5 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-xl bg-[#F6F8FC] p-3 dark:bg-slate-900/70"><dt className="text-[#71819A] dark:text-slate-400">{t("relationship")}</dt><dd className="mt-1 font-semibold text-[#243754] dark:text-slate-200">{profile.isFriend === false ? t("notFriendAnymore") : t("zaloFriend")}</dd></div>
          <div className="rounded-xl bg-[#F6F8FC] p-3 dark:bg-slate-900/70"><dt className="text-[#71819A] dark:text-slate-400">{t("gender")}</dt><dd className="mt-1 font-semibold text-[#243754] dark:text-slate-200">{genderLabel(profile.gender, t)}</dd></div>
          <div className="rounded-xl bg-[#F6F8FC] p-3 dark:bg-slate-900/70"><dt className="text-[#71819A] dark:text-slate-400">{t("phone")}</dt><dd className="mt-1 truncate font-semibold text-[#243754] dark:text-slate-200">{profile.phone ?? t("genderPrivate")}</dd></div>
          <div className="rounded-xl bg-[#F6F8FC] p-3 dark:bg-slate-900/70"><dt className="text-[#71819A] dark:text-slate-400">{t("dateOfBirth")}</dt><dd className="mt-1 truncate font-semibold text-[#243754] dark:text-slate-200">{profile.dateOfBirth ?? t("genderPrivate")}</dd></div>
        </dl>

        {profile.statusText && <p className="mt-3 rounded-xl border border-[#E7ECF4] px-3 py-2 text-xs leading-5 text-[#52627A] dark:border-slate-800 dark:text-slate-300">{profile.statusText}</p>}

        <div className="mt-5 border-t border-[#E9EEF6] pt-4 dark:border-slate-800">
          <div className="flex items-center gap-2 text-xs font-bold text-[#354B6B] dark:text-slate-200"><Tag className="h-4 w-4 text-[#0068FF]" />{t("crmTag")}</div>
          {availableTags.length === 0 ? (
            <p className="mt-2 text-xs text-[#8290A8] dark:text-slate-400">{t("noCrmTags")}</p>
          ) : (
            <div className="mt-3 flex flex-wrap gap-2">
              {availableTags.map((tag) => {
                const selected = profile.tags.some((item) => item.id === tag.id);
                return (
                  <button key={tag.id} type="button" aria-pressed={selected} disabled={savingTags} onClick={() => onToggleTag(tag.id)} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${selected ? "border-transparent text-white" : "border-[#DCE4F0] bg-white text-[#52627A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"}`} style={selected ? { backgroundColor: tag.color } : undefined}>
                    {selected && <Check className="h-3 w-3" aria-hidden="true" />}{tag.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-3 flex gap-2">
          <input aria-label={t("newTagNameAriaLabel")} value={tagName} onChange={(event) => setTagName(event.target.value)} maxLength={60} placeholder={t("newTagPlaceholder")} className="h-9 min-w-0 flex-1 rounded-lg border border-[#DCE4F0] bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900" />
          <button type="button" disabled={creatingTag || !tagName.trim()} onClick={() => void createTag()} className="rounded-lg bg-blue-50 px-3 text-xs font-semibold text-blue-700 disabled:opacity-50 dark:bg-blue-500/15 dark:text-blue-300">{creatingTag ? t("creatingTag") : t("createTagButton")}</button>
        </div>
        {tagError && <p role="alert" className="mt-2 text-xs text-rose-600 dark:text-rose-300">{tagError}</p>}

        {composing ? (
          <div className="mt-5 space-y-2 rounded-xl border border-[#DCE4F0] p-3 dark:border-slate-700">
            <label className="block text-xs font-semibold text-[#354B6B] dark:text-slate-200">
              {t("firstMessage")}
              <textarea
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                maxLength={4000}
                rows={3}
                autoFocus
                placeholder={t("messagePlaceholder")}
                className="mt-2 w-full resize-none rounded-lg border border-[#DCE4F0] bg-white p-2 text-sm font-normal outline-none focus:border-[#8DB6FB] dark:border-slate-700 dark:bg-slate-900"
              />
            </label>
            {sendError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{sendError}</p>}
            <p className="text-[11px] leading-4 text-[#8290A8] dark:text-slate-400">{t("sendNote")}</p>
            <div className="flex gap-2">
              <button type="button" disabled={sending} onClick={() => { setComposing(false); setSendError(null); }} className="h-9 flex-1 rounded-lg border border-[#DCE4F0] text-xs font-semibold dark:border-slate-700">{t("cancel")}</button>
              <button type="button" disabled={sending || !message.trim()} onClick={() => void confirmSend()} className="h-9 flex-1 rounded-lg bg-[#0068FF] text-xs font-semibold text-white disabled:opacity-50">{sending ? t("sending") : t("confirmSend")}</button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={canOpenConversation ? onOpenConversation : () => setComposing(true)}
            disabled={!canOpenConversation && !canStartConversation}
            className="mt-5 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0068FF] px-4 text-sm font-semibold text-white shadow-[0_8px_18px_rgba(0,104,255,0.2)] transition hover:bg-[#0059DB] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none dark:disabled:bg-slate-700"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {canOpenConversation
              ? t("openConversation")
              : canStartConversation
                ? t("startConversation")
                : accountConnected
                  ? t("cannotMessageContact")
                  : t("accountOffline")}
          </button>
        )}
      </div>
    </aside>
  );
}

export default function ZaloContactsPage() {
  const t = useTranslations("workspaceZaloDashboard.contacts");
  return (
    <ZaloWorkspaceScaffold activeItem="contacts" title={t("title")} description={t("description")} searchPlaceholder={t("searchPlaceholder")}>
      {(query, onQueryChange) => <ContactsDirectory query={query} onQueryChange={onQueryChange} />}
    </ZaloWorkspaceScaffold>
  );
}

function ContactsDirectory({ query, onQueryChange }: { query: string; onQueryChange: (value: string) => void }) {
  const t = useTranslations("workspaceZaloDashboard.contacts");
  const router = useRouter();
  const deferredQuery = useDeferredValue(query.trim());
  const [accounts, setAccounts] = useState<ZaloDirectoryAccount[]>([]);
  /** Per-account completion time of the last *contacts* sync (distinct from `account.lastSyncedAt`, which tracks inbox message sync). */
  const [friendSyncedAt, setFriendSyncedAt] = useState<Record<string, string | null>>({});
  const [accountId, setAccountId] = useUrlFilterState("account", "all", textFilterCodec);
  const [page, setPage] = useUrlFilterState("page", 1, positiveNumberFilterCodec);
  const [directory, setDirectory] = useState(emptyDirectory);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ZaloFriendProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [availableTags, setAvailableTags] = useState<ZaloDirectoryTag[]>([]);
  const [savingTags, setSavingTags] = useState(false);
  const profileCache = useRef(new Map<string, unknown>());
  const profileRequests = useRef(new Map<string, Promise<unknown>>());
  const activeProfile = useRef<string | null>(null);
  const sendAttemptRef = useRef<{ key: string; requestId: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    listZaloPersonalAccounts(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setAccounts(result.accounts.map((account) => ({ accountId: account.accountId, status: account.status, displayName: account.displayName ?? null, avatarUrl: account.avatarUrl ?? null, lastSyncedAt: account.lastSyncedAt ?? null })));
      })
      .catch(() => {
        if (!controller.signal.aborted) setAccounts([]);
      });
    apiFetch<FriendSyncStatus>("integrations/zalo-personal/friends/sync-status", { signal: controller.signal })
      .then((response) => {
        if (controller.signal.aborted) return;
        setFriendSyncedAt(Object.fromEntries(response.accounts.map((account) => [account.accountId, account.lastSuccessAt])));
      })
      .catch(() => {
        // Keep whatever we already have — a failed status check shouldn't blank the displayed time.
      });
    return () => controller.abort();
  }, [reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
    if (accountId !== "all") params.set("accountId", accountId);
    if (deferredQuery) params.set("search", deferredQuery);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- request lifecycle state
    setLoading(true);
    setError(null);
    apiFetch<unknown>(`integrations/zalo-personal/friends?${params.toString()}`, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setDirectory(normalizeFriendDirectory(response));
      })
      .catch((caughtError) => {
        if (controller.signal.aborted) return;
        setDirectory(emptyDirectory);
        setError(caughtError instanceof Error ? caughtError.message : t("loadDirectoryError"));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accountId, deferredQuery, page, reloadKey, t]);

  const scopedLastSyncedAt = useMemo(() => {
    const times = accounts
      .filter((account) => accountId === "all" || account.accountId === accountId)
      .map((account) => friendSyncedAt[account.accountId])
      .filter((value): value is string => Boolean(value))
      .sort();
    return times.at(-1) ?? directory.lastSyncedAt ?? null;
  }, [accountId, accounts, directory.lastSyncedAt, friendSyncedAt]);

  const changeAccount = (next: string) => { setAccountId(next); setPage(1); setSelected(null); };
  const changeQuery = (next: string) => { onQueryChange(next); setPage(1); };

  const syncContacts = async () => {
    if (syncing) return;
    setSyncing(true); setSyncError(null); setSyncNotice(null);
    try {
      const accepted = await apiFetch<FriendSyncAccepted>("integrations/zalo-personal/friends/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(accountId === "all" ? {} : { accountId }) });
      const results = await waitForFriendSync(accepted, t);
      setFriendSyncedAt((current) => {
        const next = { ...current };
        for (const result of results) next[result.accountId] = result.lastSuccessAt ?? next[result.accountId] ?? null;
        return next;
      });
      setPage(1); setReloadKey((value) => value + 1);
      const failed = results.filter((result) => result.status !== "SUCCESS");
      const processed = results.reduce((total, result) => total + result.processed, 0);
      if (failed.length) {
        const reasons = [...new Set(failed.map((result) => {
          const key = SYNC_ERROR_MESSAGE_KEYS[result.errorCode ?? ""];
          return key ? t(key) : t("syncErrorUnknown");
        }))].join(", ");
        setSyncError(t("syncIncompleteError", { failed: failed.length, total: results.length, reasons, processed }));
      } else {
        setSyncNotice(processed === 0 ? t("syncCompleteZero") : t("syncCompleteSaved", { processed }));
      }
    } catch (caughtError) {
      setSyncError(caughtError instanceof Error ? caughtError.message : t("syncContactsError"));
    } finally { setSyncing(false); }
  };

  const openProfile = async (friend: ZaloFriendProfile) => {
    activeProfile.current = friend.id;
    setSelected(friend); setProfileLoading(true); setProfileError(null); setAvailableTags([]);
    const encodedAccount = encodeURIComponent(friend.accountId);
    const profileKey = `${friend.accountId}:${friend.userId}`;
    try {
      let profileRequest = profileRequests.current.get(profileKey);
      if (!profileRequest) {
        const cached = profileCache.current.get(profileKey);
        profileRequest = cached
          ? Promise.resolve(cached)
          : apiFetch<unknown>(`integrations/zalo-personal/accounts/${encodedAccount}/contacts/${encodeURIComponent(friend.userId)}/profile`).then((result) => {
              profileCache.current.set(profileKey, result);
              return result;
            });
        profileRequests.current.set(profileKey, profileRequest);
        void profileRequest.then(
          () => profileRequests.current.delete(profileKey),
          () => profileRequests.current.delete(profileKey),
        );
      }
      const [profileResult, tagResult] = await Promise.all([
        profileRequest,
        apiFetch<unknown>(`inbox/zalo/tags?accountId=${encodedAccount}`),
      ]);
      setSelected((current) => current?.id === friend.id ? mergeZaloProfile(current, profileResult) : current);
      if (activeProfile.current === friend.id) setAvailableTags(normalizeTags(tagResult));
    } catch (caughtError) {
      const message = caughtError instanceof Error ? caughtError.message : t("loadProfileError");
      if (activeProfile.current === friend.id) setProfileError(/ThrottleException|Too Many Requests/i.test(message) ? t("throttled") : message);
    } finally { if (activeProfile.current === friend.id) setProfileLoading(false); }
  };

  const toggleTag = async (tagId: string) => {
    if (!selected || savingTags) return;
    const previous = selected.tags;
    const next = previous.some((tag) => tag.id === tagId) ? previous.filter((tag) => tag.id !== tagId) : [...previous, ...availableTags.filter((tag) => tag.id === tagId)];
    setSavingTags(true); setProfileError(null);
    try {
      await apiFetch(`integrations/zalo-personal/friends/${encodeURIComponent(selected.id)}/tags`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tags: next.map((tag) => tag.id) }) });
      setSelected((current) => current?.id === selected.id ? { ...current, tags: next } : current);
      setDirectory((current) => ({ ...current, friends: current.friends.map((friend) => friend.id === selected.id ? { ...friend, tags: next } : friend) }));
    } catch (caughtError) {
      setProfileError(caughtError instanceof Error ? caughtError.message : t("updateTagError"));
    } finally { setSavingTags(false); }
  };

  const startConversation = async (friend: ZaloFriendProfile, message: string) => {
    if (!accounts.some((account) => account.accountId === friend.accountId && canAttemptSend(account.status))) {
      throw new Error(t("accountOfflineSendError"));
    }
    const key = JSON.stringify([friend.accountId, friend.userId, message]);
    if (sendAttemptRef.current?.key !== key) sendAttemptRef.current = { key, requestId: crypto.randomUUID() };
    const result = await apiFetch<{ status?: string }>("inbox/zalo/messages", {
      method: "POST",
      body: JSON.stringify({ accountId: friend.accountId, threadId: friend.userId, message, requestId: sendAttemptRef.current.requestId }),
    });
    if (result.status === "FAILED") sendAttemptRef.current = null;
    assertConfirmedZaloSend(result);
    sendAttemptRef.current = null;
    setSyncNotice(t("sentViaSourceAccount"));
    setReloadKey((value) => value + 1);
    // This send just created the conversation (a Zalo thread only exists
    // once a first message is sent) — poll the live inbox for it rather
    // than the periodic friend-directory sync, which may not reflect it for
    // a while, then jump straight there instead of leaving the user stuck
    // on the contacts page.
    const conversationId = await findConversationId(friend.accountId, friend.userId);
    if (conversationId) {
      // Must match CONVERSATION_PARAM in zalo-inbox-dashboard.tsx.
      router.push(`/workspace/zalo?conversation=${encodeURIComponent(conversationId)}`);
    } else {
      setSyncNotice(t("sentOpenInboxLater"));
    }
  };

  const createTag = async (friend: ZaloFriendProfile, name: string) => {
    const created = await apiFetch("inbox/zalo/tags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountId: friend.accountId, name }),
    });
    if (activeProfile.current === friend.id) {
      const tags = normalizeTags([created]);
      setAvailableTags((current) => [
        ...current.filter((tag) => !tags.some((newTag) => newTag.id === tag.id)),
        ...tags,
      ]);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-app-border bg-app-surface p-3 shadow-[0_2px_10px_rgba(15,23,42,0.03)] sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <label className="relative sm:hidden"><span className="sr-only">{t("searchFriendsAriaLabel")}</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" /><input type="search" value={query} onChange={(event) => changeQuery(event.target.value)} placeholder={t("searchPlaceholder")} className="h-9 w-full rounded-xl border border-app-border bg-app-field pl-9 pr-3 text-[13px] text-app-ink outline-none focus:border-app-primary focus:ring-2 focus:ring-app-primary/15" /></label>
          <label className="flex min-w-0 flex-1 items-center gap-2"><span className="shrink-0 text-xs font-semibold text-app-ink-muted">{t("sourceAccount")}</span><span className="relative min-w-0 flex-1 lg:max-w-xs"><select value={accountId} onChange={(event) => changeAccount(event.target.value)} className="h-9 w-full appearance-none rounded-xl border border-app-border bg-app-field pl-3 pr-8 text-[13px] font-medium text-app-ink outline-none focus:border-app-primary"><option value="all">{t("allAccounts")}</option>{accounts.map((account) => <option key={account.accountId} value={account.accountId}>{account.displayName ?? t("defaultAccountName")}{canAttemptSend(account.status) ? "" : t("disconnectedSuffix")}</option>)}</select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-app-ink-muted" aria-hidden="true" /></span></label>
          <div className="flex flex-wrap items-center gap-2 text-xs text-app-ink-muted"><span>{t("friendsCount", { count: directory.total.toLocaleString("vi-VN") })}</span><span aria-hidden="true">•</span><span>{t("syncedAt", { time: formatZaloTimestamp(scopedLastSyncedAt) })}</span></div>
          <button type="button" onClick={() => void syncContacts()} disabled={syncing || accounts.length === 0} className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-app-primary px-3.5 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover disabled:cursor-not-allowed disabled:opacity-55"><RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />{syncing ? t("syncing") : t("syncContacts")}</button>
        </div>
        {syncing && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-blue-100 dark:bg-blue-950"><div className="h-full w-2/3 animate-pulse rounded-full bg-[#0068FF]" /></div>}
        {(syncError || directory.syncError) && <p role="alert" className="mt-3 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{syncError ?? directory.syncError}</p>}
        {syncNotice && <p role="status" className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><ShieldCheck className="h-4 w-4" />{syncNotice}</p>}
      </section>

      {loading ? <DirectorySkeleton t={t} /> : error ? (
        <div role="alert" className="flex min-h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-rose-200 bg-white p-8 text-center dark:border-rose-900/70 dark:bg-[#111827]"><AlertCircle className="h-7 w-7 text-rose-500" /><p className="mt-3 text-sm font-semibold text-[#17243D] dark:text-white">{t("loadDirectoryErrorTitle")}</p><p className="mt-1 max-w-lg text-xs leading-5 text-[#71819A] dark:text-slate-400">{error}</p><button type="button" onClick={() => setReloadKey((value) => value + 1)} className="mt-4 rounded-xl border border-[#DCE4F0] px-4 py-2 text-xs font-semibold text-[#2563EB] dark:border-slate-700 dark:text-blue-300">{t("retry")}</button></div>
      ) : directory.friends.length === 0 ? (
        <EmptyState
          icon={ContactRound}
          title={accounts.length === 0 ? t("noAccountsTitle") : t("noMatchingFriendsTitle")}
          description={accounts.length === 0 ? "Kết nối tài khoản Zalo cá nhân để đồng bộ và quản lý danh bạ bạn bè tại đây." : t("noMatchingFriendsDescription")}
          action={
            accounts.length === 0 ? (
              <Link
                href="/platforms/connections?platform=zalo&manage=zalo"
                className="inline-flex h-9 items-center rounded-xl bg-app-primary px-4 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover"
              >
                Kết nối tài khoản Zalo →
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className={`grid gap-4 ${selected ? "xl:grid-cols-[minmax(0,1fr)_390px]" : ""}`}>
          <section aria-label={t("friendsListAriaLabel")} className="space-y-2">
            {directory.friends.map((friend) => <button key={friend.id} type="button" onClick={() => void openProfile(friend)} className={`flex w-full items-center gap-3 rounded-2xl border bg-white p-3.5 text-left shadow-[0_2px_10px_rgba(28,56,104,0.03)] transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md dark:bg-[#111827] dark:hover:border-blue-500/40 ${selected?.id === friend.id ? "border-blue-300 ring-2 ring-blue-500/10 dark:border-blue-500/50" : "border-[#E7ECF4] dark:border-slate-800"}`}>{avatar({ name: friend.displayName, url: friend.avatarUrl, t })}<span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold text-[#17243D] dark:text-slate-100">{friend.displayName}</span><span className="mt-1 block truncate text-xs text-[#71819A] dark:text-slate-400">{friend.accountName}</span></span><span className="hidden text-right sm:block"><span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"><Check className="h-3 w-3" />{friend.dataStatus ?? t("syncedStatusDefault")}</span><span className="mt-1.5 block text-[10px] text-[#94A3B8]">{formatZaloTimestamp(friend.syncedAt)}</span></span><ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" aria-hidden="true" /></button>)}
            <div className="flex items-center justify-between gap-3 pt-3"><button type="button" disabled={page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))} className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#DCE4F0] px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"><ChevronLeft className="h-4 w-4" />{t("previousPage")}</button><span className="text-xs text-[#71819A] dark:text-slate-400">{t("pageOf", { page: directory.page, total: directory.totalPages })}</span><button type="button" disabled={page >= directory.totalPages} onClick={() => setPage((value) => value + 1)} className="inline-flex h-9 items-center gap-1 rounded-xl border border-[#DCE4F0] px-3 text-xs font-semibold disabled:opacity-40 dark:border-slate-700">{t("nextPage")}<ChevronRight className="h-4 w-4" /></button></div>
          </section>
          {selected && <ProfilePanel key={selected.id} profile={selected} loading={profileLoading} error={profileError} availableTags={availableTags} savingTags={savingTags} accountConnected={accounts.some((account) => account.accountId === selected.accountId && canAttemptSend(account.status))} onToggleTag={(tagId) => void toggleTag(tagId)} onCreateTag={(name) => createTag(selected, name)} onClose={() => setSelected(null)} onStartConversation={(message) => startConversation(selected, message)} onOpenConversation={() => selected.conversationId && router.push(`/workspace/zalo?conversation=${encodeURIComponent(selected.conversationId)}`)} t={t} />}
        </div>
      )}
    </div>
  );
}
