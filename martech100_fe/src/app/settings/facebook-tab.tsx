"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ApiError } from "@/lib/api-client";
import {
  disconnectFacebook,
  getFacebookAuthorizeUrl,
  getFacebookStatus,
  type FacebookLinkStatus,
} from "@/services/settingsService";
import { ConfirmDialog } from "./confirm-dialog";
import { ManualTokenForm } from "./manual-token-form";
import { Card, ErrorNote, PrimaryButton, SecondaryButton } from "./ui";

function formatDate(value: string | null, t: ReturnType<typeof useTranslations>) {
  if (!value) return t("noExpiry");
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ExpiryBadge({ status }: { status: FacebookLinkStatus }) {
  const t = useTranslations("settings.facebookTab");
  if (status.isExpired) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
        {t("expired")}
      </span>
    );
  }

  // Facebook long-lived tokens last ~60 days; a week out is worth flagging.
  const expiringSoon =
    status.daysUntilExpiry !== null && status.daysUntilExpiry <= 7;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
        expiringSoon
          ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
          : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          expiringSoon ? "bg-amber-500" : "bg-emerald-500"
        }`}
      />
      {expiringSoon
        ? t("expiringSoon", { days: status.daysUntilExpiry ?? 0 })
        : t("active")}
    </span>
  );
}

export function FacebookTab() {
  const t = useTranslations("settings.facebookTab");
  const [status, setStatus] = useState<FacebookLinkStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStatus(await getFacebookStatus());
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("statusLoadError"),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    load();
  }, [load]);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const { url } = await getFacebookAuthorizeUrl();
      // Full navigation: Facebook's OAuth dialog cannot be framed.
      window.location.href = url;
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : t("authUrlError"),
      );
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    try {
      await disconnectFacebook();
      setConfirmOpen(false);
      await load();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : t("disconnectError"),
      );
    } finally {
      setDisconnecting(false);
    }
  };

  if (loading) {
    return (
      <Card>
        <div className="animate-pulse space-y-3">
          <div className="h-4 w-40 rounded bg-[#E5EBF5] dark:bg-slate-800" />
          <div className="h-3 w-64 rounded bg-[#E5EBF5] dark:bg-slate-800" />
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {error && <ErrorNote>{error}</ErrorNote>}

      <Card>
        <h2 className="text-[15px] font-bold text-[#17243D] dark:text-slate-100">
          {t("accountTitle")}
        </h2>
        <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">
          {t("accountDescription")}
        </p>

        <div className="mt-5 border-t border-[#E5EBF5] pt-5 dark:border-slate-800">
          {status?.connected ? (
            <>
              <div className="flex flex-wrap items-start gap-4">
                {status.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- Facebook CDN host is not in next.config images
                  <img
                    src={status.avatarUrl}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#1877F2] text-xl font-bold text-white">
                    {status.name?.charAt(0)?.toUpperCase() ?? "F"}
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-bold text-[#17243D] dark:text-slate-100">
                      {status.name ?? t("accountTitle")}
                    </p>
                    <ExpiryBadge status={status} />
                  </div>
                  {status.email && (
                    <p className="mt-0.5 truncate text-[13px] text-[#71819A] dark:text-slate-400">
                      {status.email}
                    </p>
                  )}

                  <dl className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-[#8290A8] dark:text-[#B8C7DC]">
                        {t("facebookIdLabel")}
                      </dt>
                      <dd className="mt-0.5 font-mono text-[13px] text-[#354B6B] dark:text-slate-300">
                        {status.fbUserId ?? "—"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wide text-[#8290A8] dark:text-[#B8C7DC]">
                        {t("tokenExpiryLabel")}
                      </dt>
                      <dd className="mt-0.5 text-[13px] text-[#354B6B] dark:text-slate-300">
                        {formatDate(status.expiresAt, t)}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                <PrimaryButton onClick={handleConnect} disabled={connecting}>
                  {connecting ? t("redirecting") : t("reconnect")}
                </PrimaryButton>
                <SecondaryButton
                  destructive
                  onClick={() => setConfirmOpen(true)}
                >
                  {t("disconnect")}
                </SecondaryButton>
              </div>

              <ManualTokenForm isUpdate onConnected={load} />
            </>
          ) : (
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-[#17243D] dark:text-slate-100">
                  {t("notConnectedTitle")}
                </p>
                <p className="mt-1 text-[13px] text-[#71819A] dark:text-slate-400">
                  {t("notConnectedDescription")}
                </p>
              </div>
              <PrimaryButton onClick={handleConnect} disabled={connecting}>
                {connecting ? t("redirecting") : t("connect")}
              </PrimaryButton>
            </div>
          )}

          {!status?.connected && (
            <ManualTokenForm isUpdate={false} onConnected={load} />
          )}
        </div>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        title={t("disconnectDialogTitle")}
        description={t("disconnectDialogDescription")}
        confirmLabel={t("disconnectDialogConfirm")}
        destructive
        busy={disconnecting}
        onConfirm={handleDisconnect}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
