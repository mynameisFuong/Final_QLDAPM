"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { LuArrowLeft, LuCopy, LuEye, LuEyeOff, LuPlus, LuRefreshCw, LuTrash2, LuWebhook } from "react-icons/lu";
import { PlatformHubSidebar } from "@/app/platforms/components/platform-hub-sidebar";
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
import { Card, ErrorNote, PrimaryButton, ScopeBadge, SecondaryButton, SuccessNote } from "../ui";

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
      <p className="text-[12px] font-semibold text-[#71819A] dark:text-slate-400">{label}</p>
      <div className="mt-1 flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-lg border border-[#E5EBF5] bg-[#F8FAFD] px-2.5 py-1.5 text-[12.5px] text-[#17243D] dark:border-slate-700 dark:bg-white/[0.03] dark:text-slate-200">
          {value}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={`Sao chép ${label}`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#71819A] hover:bg-[#F1F5FB] hover:text-blue-600 dark:text-slate-400 dark:hover:bg-white/5"
        >
          <LuCopy className="h-4 w-4" />
        </button>
        {copied && <span className="shrink-0 text-[12px] text-emerald-600 dark:text-emerald-400">Đã sao chép</span>}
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

  // Grouped in the order the backend sends them, so it controls both the
  // headings and where a new platform appears in the list.
  const groups: Array<{ name: string; eventTypes: WebhookEventType[] }> = [];
  for (const eventType of eventTypes) {
    const group = groups.find((item) => item.name === eventType.group);
    if (group) group.eventTypes.push(eventType);
    else groups.push({ name: eventType.group, eventTypes: [eventType] });
  }

  return (
    <div>
      <p className="mb-1.5 text-[12px] font-semibold text-[#71819A] dark:text-slate-400">
        Loại event nhận (bỏ trống để nhận mọi event)
      </p>
      <div className="flex flex-col gap-3.5 rounded-xl border border-[#E5EBF5] bg-white px-3.5 py-3 dark:border-slate-700 dark:bg-transparent">
        {groups.length === 0 ? (
          <p className="text-[12.5px] text-[#71819A] dark:text-slate-400">Đang tải danh sách loại event…</p>
        ) : (
          groups.map((group) => (
            <div key={group.name}>
              <p className="mb-1.5 text-[12px] font-semibold text-[#17243D] dark:text-slate-200">{group.name}</p>
              <div className="flex flex-col gap-2">
                {group.eventTypes.map((eventType) => (
                  <label
                    key={eventType.name}
                    className="inline-flex items-center gap-2 text-[13px] font-medium text-[#17243D] dark:text-slate-200"
                  >
                    <input
                      type="checkbox"
                      checked={selected.includes(eventType.name)}
                      onChange={() => toggle(eventType.name)}
                      className="h-4 w-4 rounded border-[#C9D4E3] text-blue-600 outline-none focus:ring-2 focus:ring-blue-400 dark:border-slate-600"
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
  onDeleted,
  onError,
}: {
  webhook: Webhook;
  onUpdated: (webhook: Webhook) => void;
  onDeleted: (id: string) => void;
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

  async function remove() {
    if (!window.confirm(`Xóa webhook "${webhook.url}"?`)) return;
    setBusy(true);
    try {
      await deleteWebhook(webhook.appId, webhook.id);
      onDeleted(webhook.id);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Không xóa được webhook.");
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#E5EBF5] p-3.5 dark:border-slate-800">
      <div className="min-w-0">
        <p className="truncate text-[13.5px] font-semibold text-[#17243D] dark:text-slate-100">{webhook.url}</p>
        <p className="mt-1 text-[12px] text-[#71819A] dark:text-slate-400">
          {webhook.events.length > 0 ? webhook.events.join(", ") : "Mọi event"} · Tạo lúc {formatDate(webhook.createdAt)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => void toggleActive()}
          disabled={busy}
          className={`inline-flex h-8 items-center rounded-full px-3 text-[11.5px] font-semibold transition disabled:opacity-60 ${
            webhook.isActive
              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
              : "bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-400"
          }`}
        >
          {webhook.isActive ? "Đang hoạt động" : "Đã tắt"}
        </button>
        <SecondaryButton destructive disabled={busy} onClick={() => void remove()}>
          <LuTrash2 className="h-4 w-4" />
        </SecondaryButton>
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
  const [regenerating, setRegenerating] = useState(false);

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

  async function handleRegenerateSecret() {
    if (!window.confirm("Tạo lại App Secret? Secret cũ sẽ không còn dùng được nữa.")) return;
    setRegenerating(true);
    try {
      const updated = await regenerateWebhookAppSecret(appId);
      setApp((prev) => (prev ? { ...prev, appSecret: updated.appSecret } : prev));
      setShowSecret(true);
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

  function handleWebhookUpdated(webhook: Webhook) {
    setApp((prev) =>
      prev
        ? { ...prev, webhooks: prev.webhooks.map((item) => (item.id === webhook.id ? webhook : item)) }
        : prev,
    );
  }

  function handleWebhookDeleted(id: string) {
    setApp((prev) => (prev ? { ...prev, webhooks: prev.webhooks.filter((item) => item.id !== id) } : prev));
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#F8FAFC] text-[#17243D] dark:bg-[#030817] dark:text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_8%,rgba(59,130,246,.08),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.045),transparent_42%)] dark:bg-[radial-gradient(circle_at_72%_8%,rgba(37,99,235,.18),transparent_34%),radial-gradient(circle_at_45%_100%,rgba(14,165,233,.08),transparent_42%)]" />
      <div className="relative grid min-h-screen lg:grid-cols-[230px_minmax(0,1fr)]">
        <PlatformHubSidebar activeItem="app" />
        <main className="min-w-0 px-4 py-7 sm:px-7 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[980px]">
            <Link
              href="/app"
              className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#5B6B82] hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-300"
            >
              <LuArrowLeft className="h-4 w-4" /> Danh sách app
            </Link>

            {loadError && <div className="mb-4"><ErrorNote>{loadError}</ErrorNote></div>}

            {app && (
              <>
                <header className="mb-5 flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50 text-blue-600 shadow-sm dark:border-blue-400/25 dark:bg-blue-500/10 dark:text-blue-300">
                    <LuWebhook className="h-5 w-5" />
                  </span>
                  <h1 className="text-[24px] font-bold tracking-[-0.03em] text-[#17243D] dark:text-white sm:text-[28px]">
                    {app.name}
                  </h1>
                  <ScopeBadge organization={app.organization} />
                </header>

                <div className="flex flex-col gap-5">
                  <Card>
                    <h2 className="mb-3 text-[15px] font-bold text-[#17243D] dark:text-white">Thông tin xác thực</h2>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <CopyField label="App ID" value={app.appId} />
                      <div>
                        <p className="text-[12px] font-semibold text-[#71819A] dark:text-slate-400">App Secret</p>
                        <div className="mt-1 flex items-center gap-2">
                          <code className="min-w-0 flex-1 truncate rounded-lg border border-[#E5EBF5] bg-[#F8FAFD] px-2.5 py-1.5 text-[12.5px] text-[#17243D] dark:border-slate-700 dark:bg-white/[0.03] dark:text-slate-200">
                            {showSecret ? app.appSecret : "•".repeat(24)}
                          </code>
                          <button
                            type="button"
                            onClick={() => setShowSecret((v) => !v)}
                            aria-label={showSecret ? "Ẩn secret" : "Hiện secret"}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#71819A] hover:bg-[#F1F5FB] hover:text-blue-600 dark:text-slate-400 dark:hover:bg-white/5"
                          >
                            {showSecret ? <LuEyeOff className="h-4 w-4" /> : <LuEye className="h-4 w-4" />}
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className="mt-4">
                      <SecondaryButton disabled={regenerating} onClick={() => void handleRegenerateSecret()}>
                        <LuRefreshCw className="h-4 w-4" /> Tạo lại Secret
                      </SecondaryButton>
                    </div>
                  </Card>

                  <Card>
                    <h2 className="text-[15px] font-bold text-[#17243D] dark:text-white">Đăng ký webhook mới</h2>
                    <div className="mt-3 flex flex-col gap-3">
                      <input
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        placeholder="https://example.com/webhook"
                        className="h-10 rounded-xl border border-[#E5EBF5] bg-white px-3.5 text-[13px] text-[#17243D] outline-none focus:border-blue-400 dark:border-slate-700 dark:bg-transparent dark:text-slate-100"
                      />
                      <EventTypeCheckboxes
                        eventTypes={eventTypes}
                        loadError={eventTypesError}
                        selected={events}
                        onChange={setEvents}
                      />
                      <div>
                        <PrimaryButton onClick={() => void handleCreateWebhook()} disabled={creating || !url.trim()}>
                          <LuPlus className="h-4 w-4" /> Thêm webhook
                        </PrimaryButton>
                      </div>
                      {createError && <ErrorNote>{createError}</ErrorNote>}
                    </div>
                  </Card>

                  <Card>
                    <h2 className="mb-3 text-[15px] font-bold text-[#17243D] dark:text-white">
                      Webhook ({app.webhooks.length})
                    </h2>
                    {app.webhooks.length === 0 ? (
                      <SuccessNote>Chưa có webhook nào — thêm webhook ở trên để nhận dữ liệu.</SuccessNote>
                    ) : (
                      <div className="flex flex-col gap-2.5">
                        {app.webhooks.map((webhook) => (
                          <WebhookRow
                            key={webhook.id}
                            webhook={webhook}
                            onUpdated={handleWebhookUpdated}
                            onDeleted={handleWebhookDeleted}
                            onError={setLoadError}
                          />
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
