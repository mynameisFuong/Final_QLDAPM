"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LuCopy, LuPlus, LuTrash2, LuWebhook } from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
import { useOrganization } from "@/context/OrganizationContext";
import { ApiError } from "@/lib/api-client";
import {
  createWebhookApp,
  deleteWebhookApp,
  listMyWebhookApps,
  type WebhookAppSummary,
} from "@/services/webhookAppsService";
import { Card, ErrorNote, PrimaryButton, ScopeBadge, SecondaryButton } from "./ui";

function formatDate(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function AppListPage() {
  const [apps, setApps] = useState<WebhookAppSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [shareWithOrg, setShareWithOrg] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const { activeOrg } = useOrganization();
  // Sharing an app makes it receive every member's events, so only an admin of
  // the organization may create one.
  const isOrgAdmin = activeOrg?.role === "ADMIN";

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    listMyWebhookApps()
      .then(setApps)
      .catch((err: unknown) => {
        setLoadError(err instanceof ApiError ? err.message : "Không tải được danh sách app.");
      });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    load();
  }, [load]);

  async function handleCreate() {
    if (!name.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      await createWebhookApp(
        name.trim(),
        shareWithOrg && isOrgAdmin ? activeOrg?.organization.id : undefined,
      );
      setName("");
      load();
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "Không tạo được app.");
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(app: WebhookAppSummary) {
    if (!window.confirm(`Xóa app "${app.name}"? Toàn bộ webhook của app này sẽ bị xóa theo.`)) return;
    try {
      await deleteWebhookApp(app.id);
      setApps((prev) => prev?.filter((item) => item.id !== app.id) ?? prev);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Không xóa được app.");
    }
  }

  async function copyAppId(appId: string) {
    await navigator.clipboard.writeText(appId);
    setCopiedId(appId);
    window.setTimeout(() => setCopiedId((current) => (current === appId ? null : current)), 1600);
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F8FAFC] text-[#17243D] dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(59,130,246,.08),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.045),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="app" />
        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[980px]">
            <header className="mb-7">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-sm dark:border-blue-400/25 dark:bg-blue-500/10 dark:text-blue-300">
                  <LuWebhook className="h-5 w-5" />
                </span>
                <h1 className="text-[28px] font-bold tracking-[-0.035em] text-[#17243D] dark:text-white sm:text-[34px]">
                  App &amp; Webhook
                </h1>
              </div>
              <p className="mt-3 text-sm text-[#5B6B82] dark:text-slate-400">
                Tạo app để lấy App ID / App Secret, sau đó đăng ký webhook nhận dữ liệu cho từng app.
              </p>
            </header>

            <div className="flex flex-col gap-5">
              <Card>
                <h2 className="text-[16px] font-bold text-[#17243D] dark:text-white">Tạo app mới</h2>
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void handleCreate();
                    }}
                    placeholder="Tên app, ví dụ: CRM nội bộ"
                    maxLength={120}
                    className="h-10 min-w-0 flex-1 rounded-xl border border-[#E5EBF5] bg-white px-3.5 text-[13px] text-[#17243D] outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-transparent dark:text-slate-100"
                  />
                  <PrimaryButton onClick={() => void handleCreate()} disabled={creating || !name.trim()}>
                    <LuPlus className="h-4 w-4" /> Tạo app
                  </PrimaryButton>
                </div>
                {activeOrg && (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[12px] font-semibold text-[#71819A] dark:text-slate-400">Phạm vi</p>
                    <div className="flex flex-col gap-1.5">
                      <label className="inline-flex items-center gap-2 text-[13px] text-[#17243D] dark:text-slate-200">
                        <input
                          type="radio"
                          name="webhook-app-scope"
                          checked={!shareWithOrg}
                          onChange={() => setShareWithOrg(false)}
                          className="h-4 w-4 border-[#C9D4E3] text-blue-600 dark:border-slate-600"
                        />
                        Cá nhân — chỉ nhận sự kiện của bạn
                      </label>
                      <label className="inline-flex items-center gap-2 text-[13px] text-[#17243D] dark:text-slate-200">
                        <input
                          type="radio"
                          name="webhook-app-scope"
                          checked={shareWithOrg}
                          disabled={!isOrgAdmin}
                          onChange={() => setShareWithOrg(true)}
                          className="h-4 w-4 border-[#C9D4E3] text-blue-600 disabled:opacity-50 dark:border-slate-600"
                        />
                        <span className={isOrgAdmin ? undefined : "opacity-60"}>
                          Tổ chức {activeOrg.organization.name} — nhận sự kiện của mọi thành viên
                        </span>
                      </label>
                    </div>
                    {!isOrgAdmin && (
                      <p className="mt-1.5 text-[12px] text-[#71819A] dark:text-slate-400">
                        Chỉ quản trị viên của tổ chức mới tạo được app cho tổ chức.
                      </p>
                    )}
                  </div>
                )}
                {createError && <div className="mt-3"><ErrorNote>{createError}</ErrorNote></div>}
              </Card>

              {loadError && <ErrorNote>{loadError}</ErrorNote>}

              {apps === null && !loadError && (
                <p className="text-[13px] text-[#94A3B8]">Đang tải...</p>
              )}

              {apps !== null && apps.length === 0 && (
                <Card>
                  <p className="text-[13px] text-[#71819A] dark:text-slate-400">
                    Chưa có app nào. Tạo app đầu tiên để bắt đầu đăng ký webhook.
                  </p>
                </Card>
              )}

              {apps && apps.length > 0 && (
                <div className="grid gap-3">
                  {apps.map((app) => (
                    <Card key={app.id}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/app/${app.id}`}
                              className="text-[15px] font-semibold text-[#17243D] hover:text-blue-600 dark:text-slate-100 dark:hover:text-blue-300"
                            >
                              {app.name}
                            </Link>
                            <ScopeBadge organization={app.organization} />
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-[#71819A] dark:text-slate-400">
                            <span className="truncate">App ID: {app.appId}</span>
                            <button
                              type="button"
                              onClick={() => void copyAppId(app.appId)}
                              aria-label="Sao chép App ID"
                              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg hover:bg-[#F1F5FB] hover:text-blue-600 dark:hover:bg-white/5"
                            >
                              <LuCopy className="h-3.5 w-3.5" />
                            </button>
                            {copiedId === app.appId && <span className="text-emerald-600 dark:text-emerald-400">Đã sao chép</span>}
                          </div>
                          <p className="mt-1 text-[12px] text-[#94A3B8]">
                            {app._count.webhooks} webhook · Tạo lúc {formatDate(app.createdAt)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Link href={`/app/${app.id}`}>
                            <SecondaryButton>Quản lý</SecondaryButton>
                          </Link>
                          <SecondaryButton destructive onClick={() => void handleDelete(app)}>
                            <LuTrash2 className="h-4 w-4" />
                          </SecondaryButton>
                        </div>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
