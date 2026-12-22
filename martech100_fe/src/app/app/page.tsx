"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LuCopy, LuPlus, LuTrash2, LuWebhook } from "react-icons/lu";
import { HubPageShell, buttonClass } from "@/app/components/ui-primitives";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { EmptyState } from "@/app/workspace/components/workspace-states";
import { useOrganization } from "@/context/OrganizationContext";
import { ApiError } from "@/lib/api-client";
import {
  createWebhookApp,
  deleteWebhookApp,
  listMyWebhookApps,
  type WebhookAppSummary,
} from "@/services/webhookAppsService";
import { Card, ErrorNote, PrimaryButton, ScopeBadge } from "./ui";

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

  const [deleteTarget, setDeleteTarget] = useState<WebhookAppSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const { activeOrg } = useOrganization();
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

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteWebhookApp(deleteTarget.id);
      setApps((prev) => prev?.filter((item) => item.id !== deleteTarget.id) ?? prev);
      setDeleteTarget(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Không xóa được app.");
    } finally {
      setDeleting(false);
    }
  }

  async function copyAppId(appId: string) {
    await navigator.clipboard.writeText(appId);
    setCopiedId(appId);
    window.setTimeout(() => setCopiedId((current) => (current === appId ? null : current)), 1600);
  }

  return (
    <HubPageShell
      activeItem="app"
      title="App & Webhook"
      description="Tạo app để lấy App ID / App Secret, sau đó đăng ký webhook nhận dữ liệu sự kiện cho từng ứng dụng."
      icon={LuWebhook}
      maxWidth="max-w-[1040px]"
    >
      <div className="flex flex-col gap-5">
        <Card>
          <h2 className="text-[15.5px] font-bold text-app-ink">Tạo app mới</h2>
          <p className="mt-1 text-xs text-app-ink-muted">
            Đặt tên dễ nhớ (ví dụ: CRM nội bộ, Hệ thống thông báo đơn hàng).
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center">
            <label htmlFor="new-webhook-app-name" className="sr-only">
              Tên ứng dụng
            </label>
            <input
              id="new-webhook-app-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleCreate();
              }}
              placeholder="Tên app, ví dụ: CRM nội bộ"
              maxLength={120}
              className="h-10 min-w-0 flex-1 rounded-xl border border-app-border bg-app-field px-3.5 text-[13.5px] text-app-ink outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15"
            />
            <PrimaryButton onClick={() => void handleCreate()} disabled={creating || !name.trim()}>
              <LuPlus className="h-4 w-4" aria-hidden="true" />
              {creating ? "Đang tạo..." : "Tạo app"}
            </PrimaryButton>
          </div>
          {activeOrg && (
            <div className="mt-3.5 rounded-xl border border-app-border bg-app-canvas/60 p-3">
              <p className="mb-1.5 text-xs font-semibold text-app-ink-muted">Phạm vi nhận sự kiện</p>
              <div className="flex flex-col gap-1.5">
                <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-2 text-[13px] text-app-ink">
                  <input
                    type="radio"
                    name="webhook-app-scope"
                    checked={!shareWithOrg}
                    onChange={() => setShareWithOrg(false)}
                    className="h-4 w-4 text-app-primary"
                  />
                  Cá nhân — chỉ nhận sự kiện của bạn
                </label>
                <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-2 text-[13px] text-app-ink">
                  <input
                    type="radio"
                    name="webhook-app-scope"
                    checked={shareWithOrg}
                    disabled={!isOrgAdmin}
                    onChange={() => setShareWithOrg(true)}
                    className="h-4 w-4 text-app-primary disabled:opacity-50"
                  />
                  <span className={isOrgAdmin ? undefined : "opacity-60"}>
                    Tổ chức {activeOrg.organization.name} — nhận sự kiện của mọi thành viên
                  </span>
                </label>
              </div>
              {!isOrgAdmin && (
                <p className="mt-1.5 text-xs text-app-ink-muted">
                  Chỉ quản trị viên của tổ chức mới tạo được app cho tổ chức.
                </p>
              )}
            </div>
          )}
          {createError && (
            <div className="mt-3">
              <ErrorNote>{createError}</ErrorNote>
            </div>
          )}
        </Card>

        {loadError && <ErrorNote>{loadError}</ErrorNote>}

        {apps === null && !loadError && (
          <div className="space-y-3" role="status" aria-label="Đang tải danh sách app">
            <div className="h-24 animate-pulse rounded-2xl border border-app-border bg-app-surface" />
            <div className="h-24 animate-pulse rounded-2xl border border-app-border bg-app-surface" />
          </div>
        )}

        {apps !== null && apps.length === 0 && (
          <EmptyState
            title="Chưa có app webhook nào"
            description="Tạo app đầu tiên ở biểu mẫu phía trên để lấy App ID / App Secret và bắt đầu đăng ký webhook."
          />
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
                        className="text-[15.5px] font-bold text-app-ink transition hover:text-app-primary-ink"
                      >
                        {app.name}
                      </Link>
                      <ScopeBadge organization={app.organization} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-app-ink-muted">
                      <span className="truncate font-mono">App ID: {app.appId}</span>
                      <button
                        type="button"
                        onClick={() => void copyAppId(app.appId)}
                        aria-label={`Sao chép App ID của ${app.name}`}
                        title="Sao chép App ID"
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg transition hover:bg-app-muted hover:text-app-primary-ink"
                      >
                        <LuCopy className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      {copiedId === app.appId && (
                        <span className="font-semibold text-app-success">Đã sao chép</span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-app-ink-muted">
                      {app._count.webhooks} webhook · Tạo lúc {formatDate(app.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Link href={`/app/${app.id}`} className={buttonClass("secondary", "sm")}>
                      Quản lý
                    </Link>
                    <button
                      type="button"
                      aria-label={`Xóa app ${app.name}`}
                      title={`Xóa app ${app.name}`}
                      onClick={() => setDeleteTarget(app)}
                      className={buttonClass("danger", "icon", "h-9 w-9")}
                    >
                      <LuTrash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Xóa ứng dụng?"
        description={`Xóa app "${deleteTarget?.name ?? ""}"? Toàn bộ webhook thuộc app này sẽ bị xóa theo và không thể hoàn tác.`}
        confirmLabel="Xóa app"
        destructive
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </HubPageShell>
  );
}
