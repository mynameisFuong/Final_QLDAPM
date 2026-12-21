"use client";

import { useTranslations } from "next-intl";
import { useZaloOAuthConnection } from "@/hooks/use-zalo-oauth-connection";
import { AlertIcon, CheckIcon, LinkIcon } from "@/app/workspace/components/icons";
import {
  CapabilityList,
  LoadingSpinner,
  MethodBadge,
  ZaloMark,
} from "./zalo-shared";

/**
 * Zalo's official Social API grants profile and friend scopes only — it has
 * no messaging surface at all, which is the whole reason the unofficial
 * method exists alongside it. Stating that here keeps someone from picking
 * this method and then wondering where the inbox is.
 */
export function ZaloOAuthCard({
  hideWhenUnconfigured = false,
}: {
  hideWhenUnconfigured?: boolean;
} = {}) {
  const t = useTranslations("workspaceZaloDashboard.oauthCard");
  const { connection, error, pendingAction, connect, disconnect, retry } =
    useZaloOAuthConnection();

  const CAPABILITIES = [
    { supported: true, text: t("capabilityLinkIdentity") },
    { supported: true, text: t("capabilityOfficial") },
    { supported: false, text: t("capabilityNoReadMessages") },
    { supported: false, text: t("capabilityNoSendMessages") },
  ];

  const isLoading = pendingAction === "loading";
  const isConnecting = pendingAction === "connecting";
  const isDisconnecting = pendingAction === "disconnecting";
  const isPending = pendingAction !== null;
  const isConnected = connection?.connected === true;
  const isConfigured = connection?.configured !== false;

  if (hideWhenUnconfigured && !isLoading && !error && !isConfigured && !isConnected) {
    return null;
  }

  return (
    <article className="dashboard-hover-lift flex min-h-[310px] min-w-0 flex-col rounded-2xl border border-[#E4EAF3] bg-white p-5 shadow-[0_5px_18px_rgba(28,56,104,0.05)] dark:border-slate-800 dark:bg-[#111827] sm:p-6">
      <div className="flex items-start gap-4">
        <ZaloMark />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[17px] font-bold tracking-[-0.02em] text-[#17243D] dark:text-slate-100">
              {t("title")}
            </h3>
            <MethodBadge official />
            {isConnected && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                <CheckIcon className="h-3.5 w-3.5" />
                {t("connected")}
              </span>
            )}
          </div>
          <p className="mt-1 text-[13px] leading-5 text-[#64748B] dark:text-slate-400">
            {t("description")}
          </p>
        </div>
      </div>

      <div className="my-5 h-px bg-[#EDF1F7] dark:bg-slate-800" />

      <div className="flex flex-1 flex-col">
        {isLoading ? (
          <div
            role="status"
            className="flex flex-1 items-center justify-center gap-2 text-sm font-medium text-[#64748B] dark:text-slate-400"
          >
            <LoadingSpinner />
            {t("checkingConnection")}
          </div>
        ) : (
          <>
            <CapabilityList capabilities={CAPABILITIES} />

            {error && (
              <div
                role="alert"
                className="mt-3 flex gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-[12px] leading-5 text-rose-700 dark:border-rose-900/70 dark:bg-rose-950/20 dark:text-rose-300"
              >
                <AlertIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span className="min-w-0 flex-1">{error}</span>
                <button
                  type="button"
                  onClick={() => void retry()}
                  className="shrink-0 self-start text-[12px] font-semibold underline hover:no-underline"
                >
                  {t("retry")}
                </button>
              </div>
            )}

            {!isConfigured && (
              <p className="mt-3 rounded-xl border border-[#E4EAF3] bg-[#F7F9FE] p-3 text-[12px] leading-5 text-[#64748B] dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400">
                {t("notConfigured")}
              </p>
            )}

            {isConnected && connection?.zaloName && (
              <div className="mt-3 flex min-w-0 items-center gap-3 rounded-xl border border-[#EDF1F7] bg-[#FAFCFF] p-2.5 dark:border-slate-800 dark:bg-slate-900/50">
                {connection.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- avatar URL is supplied dynamically by the MARTECH backend
                  <img
                    src={connection.avatarUrl}
                    alt={t("avatarAlt", { name: connection.zaloName })}
                    className="h-9 w-9 shrink-0 rounded-full border border-[#E4EAF3] object-cover dark:border-slate-700"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#E8F2FF] text-sm font-bold text-[#0068FF] dark:bg-blue-500/15 dark:text-blue-300">
                    {connection.zaloName.charAt(0).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-[#17243D] dark:text-slate-100">
                    {connection.zaloName}
                  </p>
                  {connection.zaloUserId && (
                    <p className="mt-0.5 truncate font-mono text-[11px] text-[#71819A] dark:text-slate-400">
                      {connection.zaloUserId}
                    </p>
                  )}
                </div>
              </div>
            )}

            {isConnected ? (
              <button
                type="button"
                onClick={() => void disconnect()}
                disabled={isPending}
                className="mt-auto inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-4 text-[13.5px] font-semibold text-rose-700 transition hover:bg-rose-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:cursor-wait disabled:opacity-60 dark:border-rose-500/35 dark:bg-rose-500/12 dark:text-rose-300 dark:hover:bg-rose-500/20"
              >
                {isDisconnecting && <LoadingSpinner />}
                {isDisconnecting ? t("disconnecting") : t("disconnect")}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void connect()}
                disabled={isPending || !isConfigured}
                className="mt-auto inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-app-primary px-4 text-[13.5px] font-semibold text-white shadow-[0_4px_12px_rgba(37,99,235,0.22)] transition hover:bg-app-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-primary disabled:cursor-not-allowed disabled:opacity-55"
              >
                {isConnecting ? (
                  <LoadingSpinner />
                ) : (
                  <LinkIcon className="h-[17px] w-[17px]" />
                )}
                {isConnecting ? t("connecting") : t("connect")}
              </button>
            )}
          </>
        )}
      </div>
    </article>
  );
}
