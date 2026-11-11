"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { useZaloPersonalConnection } from "@/hooks/use-zalo-personal-connection";
import type { ZaloPersonalAccount } from "@/services/integrations";
import {
  AlertIcon,
  CheckIcon,
  ChevronRightIcon,
  InboxIcon,
  LinkIcon,
  QrCodeIcon,
  RefreshIcon,
} from "@/app/workspace/components/icons";
import { ZaloPersonalQrModal } from "./zalo-personal-qr-modal";
import {
  CapabilityList,
  LoadingSpinner,
  MethodBadge,
  ZaloMark,
} from "./zalo-shared";

/**
 * Maps a backend status to a key in the `workspaceZalo.personalCard`
 * translation namespace. `auth_required` is the common real-world "expired"
 * case: the backend still holds a saved credential worth retrying (see
 * RECONNECTABLE_STATUSES below), so it reads this specifically rather than
 * as a generic expired/error — same label as `expired` on purpose.
 */
const STATUS_LABEL_KEYS: Record<ZaloPersonalAccount["status"], string> = {
  disconnected: "statusDisconnected",
  connecting: "statusConnecting",
  waiting_for_qr_scan: "statusWaitingForQrScan",
  connected: "statusConnected",
  reconnecting: "statusReconnecting",
  expired: "statusExpired",
  error: "statusError",
  auth_required: "statusAuthRequired",
};

function StatusChip({ account }: { account: ZaloPersonalAccount }) {
  const t = useTranslations("workspaceZalo.personalCard");
  const label = t(STATUS_LABEL_KEYS[account.status]);

  if (account.connected) {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
        <CheckIcon className="h-3 w-3" />
        {label}
      </span>
    );
  }

  // Reconnecting is the state a restored session passes through, so it reads
  // as in-progress rather than broken.
  const inProgress =
    account.status === "connecting" ||
    account.status === "waiting_for_qr_scan" ||
    account.status === "reconnecting";

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        inProgress
          ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
          : "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          inProgress ? "animate-pulse bg-amber-500" : "bg-rose-500"
        }`}
      />
      {label}
    </span>
  );
}

/**
 * Reconnecting only makes sense once auto-recovery has already given up.
 * `auth_required` is included: it's the status an EXPIRED nick that still
 * holds a saved credential actually reports (see `toAccount` on the
 * backend) — without it here, the most common expired case never showed
 * this button at all.
 */
const RECONNECTABLE_STATUSES: ZaloPersonalAccount["status"][] = [
  "error",
  "expired",
  "auth_required",
];

/**
 * Statuses where the saved session is dead or may be: offer a fresh QR scan
 * alongside "reconnect", since reconnect alone can't revive these.
 */
const RESCANNABLE_STATUSES: ZaloPersonalAccount["status"][] = [
  "expired",
  "auth_required",
  "error",
];

function AccountRow({
  account,
  disconnecting,
  reconnecting,
  refreshing,
  onDisconnect,
  onReconnect,
  onRefresh,
  onRescanQr,
  rescanDisabled,
}: {
  account: ZaloPersonalAccount;
  disconnecting: boolean;
  reconnecting: boolean;
  refreshing: boolean;
  onDisconnect: () => void;
  onReconnect: () => void;
  onRefresh: () => void;
  onRescanQr: () => void;
  rescanDisabled: boolean;
}) {
  const t = useTranslations("workspaceZalo.personalCard");
  const name = account.displayName ?? t("nickZaloFallback");
  const canReconnect = RECONNECTABLE_STATUSES.includes(account.status);
  const canRescanQr = RESCANNABLE_STATUSES.includes(account.status);

  return (
    <li className="grid min-w-0 grid-cols-[36px_minmax(0,1fr)] items-center gap-3 rounded-xl border border-[#EDF1F7] bg-[#FAFCFF] p-2.5 sm:flex dark:border-slate-800 dark:bg-slate-900/50">
      {account.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- avatar URL is supplied dynamically by the MARTECH backend
        <img
          src={account.avatarUrl}
          alt={t("avatarAlt", { name })}
          className="h-9 w-9 shrink-0 rounded-full border border-[#E4EAF3] object-cover dark:border-slate-700"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-sm font-bold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300">
          {name.charAt(0).toUpperCase()}
        </span>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
          <p title={name} className="max-w-full break-words text-[13px] font-semibold text-[#17243D] sm:truncate dark:text-slate-100">
            {name}
          </p>
          <StatusChip account={account} />
        </div>
        {account.externalUserId && (
          <p className="mt-0.5 truncate font-mono text-[11px] text-[#71819A] dark:text-slate-400">
            {account.externalUserId}
          </p>
        )}
      </div>

      <div className="col-span-2 ml-auto flex max-w-full flex-wrap items-center gap-1.5">
        {account.connected && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || disconnecting}
            aria-label={t("refreshAria", { name })}
            title={t("refreshTitle")}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#D9E2F0] bg-white px-2.5 text-[12px]! font-semibold! text-[#52627A] transition hover:border-[#B9D2FF] hover:bg-[#F7FAFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {refreshing ? (
              <LoadingSpinner className="h-3 w-3" />
            ) : (
              <RefreshIcon className="h-3.5 w-3.5" />
            )}
            {t("refresh")}
          </button>
        )}
        {canRescanQr && (
          <button
            type="button"
            onClick={onRescanQr}
            disabled={rescanDisabled || reconnecting || disconnecting}
            aria-label={t("rescanQrAria", { name })}
            title={t("rescanQrTitle")}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#B9D2FF] bg-[#EEF5FF] text-[#0068FF] transition hover:border-[#0068FF] hover:bg-[#E0EDFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-60 dark:border-blue-500/40 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
          >
            <QrCodeIcon className="h-4 w-4" />
          </button>
        )}
        {canReconnect && (
          <button
            type="button"
            onClick={onReconnect}
            disabled={reconnecting || disconnecting}
            aria-label={t("reconnectAria", { name })}
            title={t("reconnectTitle")}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-[#D9E2F0] bg-white px-2.5 text-[12px]! font-semibold! text-[#2563EB] transition hover:border-[#B9D2FF] hover:bg-[#F7FAFF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-wait disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-blue-300 dark:hover:bg-slate-800"
          >
            {reconnecting ? (
              <LoadingSpinner className="h-3 w-3" />
            ) : (
              <RefreshIcon className="h-3.5 w-3.5" />
            )}
            {t("reconnect")}
          </button>
        )}
        <button
          type="button"
          onClick={onDisconnect}
          disabled={disconnecting}
          aria-label={t("disconnectAria", { name })}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-2.5 text-[12px]! font-semibold! text-rose-600 transition hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:cursor-wait disabled:opacity-60 dark:border-rose-900/70 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-950/20"
        >
          {disconnecting && <LoadingSpinner className="h-3 w-3" />}
          {t("disconnect")}
        </button>
      </div>
    </li>
  );
}

export function ZaloPersonalCard() {
  const t = useTranslations("workspaceZalo.personalCard");
  const CAPABILITIES = [
    { supported: true, text: t("capabilityRealtimeMessaging") },
    { supported: true, text: t("capabilitySyncHistory") },
    { supported: true, text: t("capabilityMultiAccount") },
    // { supported: false, text: t("capabilityUnsupportedRisk") },
  ];
  const {
    accounts,
    limit,
    error,
    pendingAction,
    disconnectingId,
    reconnectingId,
    refreshingId,
    canAddAccount,
    addAccount,
    disconnectAccount,
    reconnectAccount,
    refreshAccount,
    retry,
    qrModal,
    toast,
  } = useZaloPersonalConnection();

  const isLoading = pendingAction === "loading";
  const isConnecting = pendingAction === "connecting";
  const connectedCount = accounts.filter((account) => account.connected).length;

  return (
    <>
      <article className="dashboard-hover-lift flex min-h-[310px] min-w-0 flex-col rounded-2xl border border-[#E4EAF3] bg-white p-5 shadow-[0_5px_18px_rgba(28,56,104,0.05)] dark:border-slate-800 dark:bg-[#111827] sm:p-6">
        <div className="flex items-start gap-4">
          <ZaloMark />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">
                {t("cardTitle")}
              </h3>
              {/* <MethodBadge official={false} /> */}
              {limit > 0 && (
                <span className="inline-flex items-center rounded-full bg-[#F1F5FB] px-2.5 py-1 text-[11px] font-semibold text-[#52627A] dark:bg-slate-800 dark:text-slate-300">
                  {t("nickCount", { connected: connectedCount, limit })}
                </span>
              )}
            </div>
            <p className="mt-1 text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
              {t("cardDescription")}
            </p>
          </div>
          {connectedCount > 0 && (
            <Link
              href="/workspace/zalo"
              className="hidden shrink-0 items-center gap-1 rounded-xl border border-[#D9E2F0] px-3 py-2 text-[12px] font-semibold text-[#2563EB] transition hover:border-[#B9D2FF] hover:bg-[#F7FAFF] dark:border-slate-700 dark:text-blue-300 dark:hover:bg-slate-800 sm:inline-flex"
            >
              <InboxIcon className="h-4 w-4" />
              {t("openInbox")}
              <ChevronRightIcon className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>

        <div className="my-5 h-px bg-[#EDF1F7] dark:bg-slate-800" />

        <div className="flex flex-1 flex-col">
          {!isLoading && <CapabilityList capabilities={CAPABILITIES} />}

          {isLoading && (
            <div
              role="status"
              className="flex flex-1 items-center justify-center gap-2 text-sm font-medium text-[#64748B] dark:text-slate-400"
            >
              <LoadingSpinner />
              {t("checkingConnection")}
            </div>
          )}

          {!isLoading && error && (
            <div role="alert" className="mb-3 flex gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm leading-5 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/20 dark:text-rose-300">
              <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1">{error}</span>
              <button
                type="button"
                onClick={() => void retry()}
                className="shrink-0 self-start rounded-lg px-2 py-0.5 text-[12px] font-semibold underline hover:no-underline"
              >
                {t("retry")}
              </button>
            </div>
          )}

          {!isLoading && accounts.length > 0 && (
            <ul className="mt-4 grid max-h-[260px] grid-cols-1 gap-2 overflow-y-auto pr-0.5">
              {accounts.map((account) => (
                <AccountRow
                  key={account.accountId}
                  account={account}
                  disconnecting={disconnectingId === account.accountId}
                  reconnecting={reconnectingId === account.accountId}
                  refreshing={refreshingId === account.accountId}
                  onDisconnect={() => void disconnectAccount(account.accountId)}
                  onReconnect={() => void reconnectAccount(account.accountId)}
                  onRefresh={() => void refreshAccount(account.accountId)}
                  // Re-scanning a nick that already holds a slot, so the
                  // add-account limit doesn't apply here.
                  onRescanQr={() => void addAccount()}
                  rescanDisabled={isConnecting}
                />
              ))}
            </ul>
          )}

          {!isLoading && accounts.length === 0 && !error && (
            <div className="mt-4 flex items-center gap-2 text-[13px] text-[#71819A] dark:text-slate-400">
              <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600" />
              {t("noZaloAccountConnected")}
            </div>
          )}

          {!isLoading && (
            <button
              type="button"
              onClick={() => void addAccount()}
              disabled={isConnecting || !canAddAccount}
              title={
                canAddAccount
                  ? undefined
                  : t("limitReached", { limit })
              }
              className="mt-4 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#0068FF] px-4 text-[13px]! font-semibold! text-white shadow-[0_8px_18px_rgba(0,104,255,0.2)] transition hover:bg-[#0059DB] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-65"
            >
              {isConnecting ? (
                <LoadingSpinner />
              ) : (
                <LinkIcon className="h-[17px] w-[17px]" />
              )}
              {isConnecting
                ? t("creatingQr")
                : accounts.length === 0
                  ? t("connectZalo")
                  : t("addZaloAccount")}
            </button>
          )}
        </div>
      </article>

      <ZaloPersonalQrModal
        isOpen={qrModal.isOpen}
        state={qrModal.state}
        challenge={qrModal.challenge}
        secondsRemaining={qrModal.secondsRemaining}
        error={qrModal.error}
        onClose={qrModal.close}
        onRetry={qrModal.retry}
      />

      {/* Portaled: the page's stagger animation leaves a transform on an
          ancestor, which would otherwise pin this `fixed` toast to it. */}
      {toast &&
        createPortal(
          <div
            role={toast.tone === "error" ? "alert" : "status"}
            aria-live={toast.tone === "error" ? "assertive" : "polite"}
            className={`fixed right-4 top-20 z-[60] flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-xl border bg-white px-4 py-3 text-sm font-semibold shadow-xl dark:bg-slate-900 sm:right-6 ${
              toast.tone === "error"
                ? "border-rose-200 text-rose-700 dark:border-rose-900 dark:text-rose-300"
                : "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-300"
            }`}
          >
            {toast.tone === "error" ? (
              <AlertIcon className="h-5 w-5 shrink-0" />
            ) : (
              <CheckIcon className="h-5 w-5 shrink-0" />
            )}
            {toast.message}
          </div>,
          document.body,
        )}
    </>
  );
}
