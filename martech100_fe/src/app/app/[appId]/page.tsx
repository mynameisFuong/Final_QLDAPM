"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  LuArrowLeft,
  LuCopy,
  LuEye,
  LuEyeOff,
  LuPlus,
  LuRefreshCw,
  LuTrash2,
  LuWebhook,
} from "react-icons/lu";
import { HubPageShell, buttonClass } from "@/app/components/ui-primitives";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { EmptyState } from "@/app/workspace/components/workspace-states";
import { ApiError } from "@/lib/api-client";
import {
  createWebhook,
  deleteWebhook,
  getWebhookApp,
  listWebhookEventTypes,
  regenerateWebhookAppSecret,
  updateWebhook,
  type Webhook,
  type WebhookAppDetail,
  type WebhookEventType,
} from "@/services/webhookAppsService";
import { Card, ErrorNote, PrimaryButton, ScopeBadge, SecondaryButton } from "../ui";

function formatDate(value: string) {
  return new Date(value).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div>
      <p className="text-xs font-semibold text-app-ink-muted">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-app-border bg-app-canvas px-2.5 py-2 font-mono text-[12.5px] text-app-ink">
          {value}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Sao chép ${label}`}
          title={`Sao chép ${label}`}
          className={buttonClass("secondary", "icon", "h-9 w-9")}
        >
          <LuCopy className="h-4 w-4" aria-hidden="true" />
        </button>
        {copied && <span className="shrink-0 text-xs font-semibold text-app-success">Đã sao chép</span>}
      </div>
    </div>
  );
}

function EventTypeCheckboxes({
  eventTypes,
  loadError,
  selected,
  onChange,
}: {
  eventTypes: WebhookEventType[];
  loadError: string | null;
  selected: string[];
  onChange: (events: string[]) => void;
}) {
  function toggle(name: string) {
    onChange(selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name]);
  }

  if (loadError) return <ErrorNote>{loadError}</ErrorNote>;

  const groups: Array<{ name: string; eventTypes: WebhookEventType[] }> = [];
  for (const eventType of eventTypes) {
    const group = groups.find((item) => item.name === eventType.group);
    if (group) group.eventTypes.push(eventType);
    else groups.push({ name: eventType.group, eventTypes: [eventType] });
  }

  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold text-app-ink-muted">
        Loại event nhận (bỏ trống để nhận mọi event)
      </p>
      <div className="flex flex-col gap-3.5 rounded-xl border border-app-border bg-app-canvas/60 px-3.5 py-3">
        {groups.length === 0 ? (
          <p className="text-xs text-app-ink-muted">Đang tải danh sách loại event…</p>
        ) : (
          groups.map((group) => (
            <div key={group.name}>
              <p className="mb-1.5 text-xs font-semibold text-app-ink">{group.name}</p>
              <div className="flex flex-col gap-2">
                {group.eventTypes.map((eventType) => (
                  <label
                    key={eventType.name}
                    className="inline-flex items-center gap-2 text-[13px] font-medium text-app-ink"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(eventType.name)}
                      onChange={() => toggle(eventType.name)}
                      className="h-4 w-4 rounded border-app-border text-app-primary"
                    />
                    {eventType.label}
                  </label>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function WebhookRow({
  webhook,
  onUpdated,
  onRequestDelete,
  onError,
}: {
  webhook: Webhook;
  onUpdated: (webhook: Webhook) => void;
  onRequestDelete: (webhook: Webhook) => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function toggleActive() {
    setBusy(true);
    try {
      onUpdated(await updateWebhook(webhook.appId, webhook.id, { isActive: !webhook.isActive }));
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Không cập nhật được webhook.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-app-border bg-app-canvas/50 p-3.5">
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-[13px] font-semibold text-app-ink">{webhook.url}</p>
        <p className="mt-1 text-xs text-app-ink-muted">
          {webhook.events.length > 0 ? webhook.events.join(", ") : "Mọi event"} · Tạo lúc {formatDate(webhook.createdAt)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => void toggleActive()}
          disabled={busy}
          className={`inline-flex h-8 items-center rounded-full px-3 text-xs font-semibold transition disabled:opacity-60 ${
            webhook.isActive
              ? "bg-app-success-soft text-app-success"
              : "bg-app-muted text-app-ink-muted"
          }`}
        >
          {webhook.isActive ? "Đang hoạt động" : "Đã tắt"}
        </button>
        <button
          type="button"
          aria-label={`Xóa webhook ${webhook.url}`}
          title={`Xóa webhook ${webhook.url}`}
          disabled={busy}
          onClick={() => onRequestDelete(webhook)}
          className={buttonClass("danger", "icon", "h-9 w-9")}
        >
          <LuTrash2 className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export default function WebhookAppDetailPage({
  params,
}: {
  params: Promise<{ appId: string }>;
}) {
  const { appId } = use(params);

  const [app, setApp] = useState<WebhookAppDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showSecret, setShowSecret] = useState(false);
  const [secretCopied, setSecretCopied] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmRegen, setConfirmRegen] = useState(false);

  const [deleteWebhookTarget, setDeleteWebhookTarget] = useState<Webhook | null>(null);
  const [deletingWebhook, setDeletingWebhook] = useState(false);

  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [eventTypes, setEventTypes] = useState<WebhookEventType[]>([]);
  const [eventTypesError, setEventTypesError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(null);
    getWebhookApp(appId)
      .then(setApp)
      .catch((err: unknown) => {
        setLoadError(err instanceof ApiError ? err.message : "Không tải được app.");
      });
  }, [appId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    load();
    listWebhookEventTypes()
      .then(setEventTypes)
      .catch((err: unknown) => {
        setEventTypesError(err instanceof ApiError ? err.message : "Không tải được danh sách loại event.");
      });
  }, [load]);

  async function handleCopySecret() {
    if (!app) return;
    await navigator.clipboard.writeText(app.appSecret);
    setSecretCopied(true);
    window.setTimeout(() => setSecretCopied(false), 1600);
  }

  async function handleRegenerateSecret() {
    setRegenerating(true);
    try {
      const updated = await regenerateWebhookAppSecret(appId);
      setApp((prev) => (prev ? { ...prev, appSecret: updated.appSecret } : prev));
      setShowSecret(true);
      setConfirmRegen(false);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Không tạo lại được secret.");
    } finally {
      setRegenerating(false);
    }
  }

  async function handleCreateWebhook() {
    if (!url.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const webhook = await createWebhook(appId, { url: url.trim(), events });
      setApp((prev) => (prev ? { ...prev, webhooks: [webhook, ...prev.webhooks] } : prev));
      setUrl("");
      setEvents([]);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : "Không tạo được webhook.");
    } finally {
      setCreating(false);
    }
  }

  async function confirmDeleteWebhook() {
    if (!deleteWebhookTarget) return;
    setDeletingWebhook(true);
    try {
      await deleteWebhook(deleteWebhookTarget.appId, deleteWebhookTarget.id);
      setApp((prev) =>
        prev ? { ...prev, webhooks: prev.webhooks.filter((item) => item.id !== deleteWebhookTarget.id) } : prev,
      );
      setDeleteWebhookTarget(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Không xóa được webhook.");
    } finally {
      setDeletingWebhook(false);
    }
  }

  function handleWebhookUpdated(webhook: Webhook) {
    setApp((prev) =>
      prev
        ? { ...prev, webhooks: prev.webhooks.map((item) => (item.id === webhook.id ? webhook : item)) }
        : prev,
    );
  }

  return (
    <HubPageShell
      activeItem="app"
      title={app?.name ?? "Chi tiết ứng dụng"}
      description="Quản lý thông tin xác thực và danh sách endpoint webhook của ứng dụng."
      icon={LuWebhook}
      maxWidth="max-w-[1040px]"
      breadcrumbs={[
        { label: "Martech100", href: "/platforms" },
        { label: "App & Webhook", href: "/app" },
        { label: app?.name ?? "Chi tiết" },
      ]}
      actions={
        <div className="flex items-center gap-2">
          {app && <ScopeBadge organization={app.organization} />}
          <Link href="/app" className={buttonClass("secondary", "sm")}>
            <LuArrowLeft className="h-4 w-4" aria-hidden="true" />
            Danh sách app
          </Link>
        </div>
      }
    >
      {loadError && (
        <div className="mb-4">
          <ErrorNote>{loadError}</ErrorNote>
        </div>
      )}

      {app && (
        <div className="flex flex-col gap-5">
          <Card>
            <h2 className="mb-3 text-[15.5px] font-bold text-app-ink">Thông tin xác thực</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <CopyField label="App ID" value={app.appId} />
              <div>
                <p className="text-xs font-semibold text-app-ink-muted">App Secret</p>
                <div className="mt-1 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-app-border bg-app-canvas px-2.5 py-2 font-mono text-[12.5px] text-app-ink">
                    {showSecret ? app.appSecret : "•".repeat(24)}
                  </code>
                  <button
                    type="button"
                    onClick={() => setShowSecret((v) => !v)}
                    aria-label={showSecret ? "Ẩn App Secret" : "Hiện App Secret"}
                    title={showSecret ? "Ẩn secret" : "Hiện secret"}
                    className={buttonClass("secondary", "icon", "h-9 w-9")}
                  >
                    {showSecret ? <LuEyeOff className="h-4 w-4" aria-hidden="true" /> : <LuEye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopySecret()}
                    aria-label="Sao chép App Secret"
                    title="Sao chép App Secret"
                    className={buttonClass("secondary", "icon", "h-9 w-9")}
                  >
                    <LuCopy className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {secretCopied && (
                    <span className="shrink-0 text-xs font-semibold text-app-success">Đã sao chép</span>
                  )}
                </div>
              </div>
            </div>
            <div className="mt-4">
              <SecondaryButton disabled={regenerating} onClick={() => setConfirmRegen(true)}>
                <LuRefreshCw className="h-4 w-4" aria-hidden="true" />
                Tạo lại Secret
              </SecondaryButton>
            </div>
          </Card>

          <Card>
            <h2 className="text-[15.5px] font-bold text-app-ink">Đăng ký webhook mới</h2>
            <div className="mt-3 flex flex-col gap-3">
              <div>
                <label htmlFor="webhook-url-input" className="mb-1.5 block text-xs font-semibold text-app-ink-muted">
                  Endpoint URL (HTTPS)
                </label>
                <input
                  id="webhook-url-input"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com/webhook"
                  className="h-10 w-full rounded-xl border border-app-border bg-app-field px-3.5 text-[13.5px] text-app-ink outline-none transition focus:border-app-primary focus:ring-2 focus:ring-app-primary/15"
                />
              </div>
              <EventTypeCheckboxes
                eventTypes={eventTypes}
                loadError={eventTypesError}
                selected={events}
                onChange={setEvents}
              />
              <div>
                <PrimaryButton onClick={() => void handleCreateWebhook()} disabled={creating || !url.trim()}>
                  <LuPlus className="h-4 w-4" aria-hidden="true" />
                  {creating ? "Đang thêm..." : "Thêm webhook"}
                </PrimaryButton>
              </div>
              {createError && <ErrorNote>{createError}</ErrorNote>}
            </div>
          </Card>

          <Card>
            <h2 className="mb-3 text-[15.5px] font-bold text-app-ink">
              Danh sách webhook ({app.webhooks.length})
            </h2>
            {app.webhooks.length === 0 ? (
              <EmptyState
                compact
                title="Chưa có webhook nào"
                description="Hãy nhập URL endpoint ở biểu mẫu phía trên để bắt đầu nhận sự kiện tự động."
              />
            ) : (
              <div className="flex flex-col gap-2.5">
                {app.webhooks.map((webhook) => (
                  <WebhookRow
                    key={webhook.id}
                    webhook={webhook}
                    onUpdated={handleWebhookUpdated}
                    onRequestDelete={setDeleteWebhookTarget}
                    onError={setLoadError}
                  />
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirmRegen}
        title="Tạo lại App Secret?"
        description="Secret cũ sẽ ngừng hoạt động ngay lập tức. Bạn cần cập nhật secret mới ở hệ thống nhận webhook."
        confirmLabel="Tạo lại Secret"
        destructive
        busy={regenerating}
        onConfirm={() => void handleRegenerateSecret()}
        onCancel={() => {
          if (!regenerating) setConfirmRegen(false);
        }}
      />

      <ConfirmDialog
        open={deleteWebhookTarget !== null}
        title="Xóa webhook?"
        description={`Bạn chắc chắn muốn xóa endpoint "${deleteWebhookTarget?.url ?? ""}"?`}
        confirmLabel="Xóa webhook"
        destructive
        busy={deletingWebhook}
        onConfirm={() => void confirmDeleteWebhook()}
        onCancel={() => {
          if (!deletingWebhook) setDeleteWebhookTarget(null);
        }}
      />
    </HubPageShell>
  );
}
