"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import { PageHeader } from "@/app/workspace/components";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { ImageIcon, VideoIcon } from "@/app/workspace/components/icons";
import { FacebookPageAvatar } from "@/app/workspace/facebook/facebook-page-avatar";
import type { AvailablePage } from "@/services/pageAccessService";
import { apiFetch, ApiError } from "@/lib/api-client";

type PostResult = {
  succeeded: { pageId: string; postId: string }[];
  failed: { pageId: string; error: string }[];
};

const MAX_PAGES = 50;
const MAX_MESSAGE_LENGTH = 63206;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const ALLOWED_VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/x-msvideo", "video/webm"];

function errorText(value: unknown) {
  return value instanceof ApiError || value instanceof Error ? value.message : "Không thể gửi bài viết tới Facebook.";
}

function mediaKind(file: File): "image" | "video" | null {
  if (ALLOWED_IMAGE_TYPES.includes(file.type)) return "image";
  if (ALLOWED_VIDEO_TYPES.includes(file.type)) return "video";
  return null;
}

export function BulkPostComposer({ pages, loadError }: { pages: AvailablePage[]; loadError?: string }) {
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useUrlFilterState("q", "", textFilterCodec);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PostResult | null>(null);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pickFile(picked: File | null) {
    setError(null);
    if (!picked) {
      setFile(null);
      setPreview("");
      return;
    }
    const kind = mediaKind(picked);
    if (!kind) {
      setError("Chỉ nhận ảnh (JPEG/PNG/GIF/WEBP) hoặc video (MP4/MOV/WEBM).");
      return;
    }
    if (kind === "image" && picked.size > MAX_IMAGE_BYTES) {
      setError("Ảnh vượt quá 10MB.");
      return;
    }
    if (kind === "video" && picked.size > MAX_VIDEO_BYTES) {
      setError("Video vượt quá 100MB.");
      return;
    }
    setFile(picked);
    setPreview(URL.createObjectURL(picked));
  }

  const visible = useMemo(
    () => pages.filter((page) => page.name.toLocaleLowerCase("vi").includes(search.toLocaleLowerCase("vi"))),
    [pages, search],
  );
  const postablePages = useMemo(
    () => pages.filter((page) => page.permissionStatus === "APPROVED" && page.credentialStatus === "AVAILABLE"),
    [pages],
  );
  const selected = useMemo(
    () => postablePages.filter((page) => selectedIds.has(page.internalPageId)),
    [postablePages, selectedIds],
  );
  const pageById = useMemo(() => new Map(pages.map((page) => [page.internalPageId, page])), [pages]);

  function toggle(pageId: string, checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (checked) next.add(pageId);
      else next.delete(pageId);
      return next;
    });
  }

  function toggleAllVisible(checked: boolean) {
    setSelectedIds((current) => {
      const next = new Set(current);
      for (const page of visible) {
        if (page.permissionStatus !== "APPROVED" || page.credentialStatus !== "AVAILABLE") continue;
        if (checked) next.add(page.internalPageId);
        else next.delete(page.internalPageId);
      }
      return next;
    });
  }

  async function submit() {
    if ((!message.trim() && !file) || !selected.length) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.set("pageIds", selected.map((page) => page.internalPageId).join(","));
      if (message.trim()) form.set("message", message.trim());
      if (file) form.set("file", file);
      const response = await apiFetch<PostResult>("facebook/pages/posts/bulk", {
        method: "POST",
        body: form,
      });
      setResult(response);
      if (!response.failed.length) {
        setMessage("");
        setSelectedIds(new Set());
        pickFile(null);
      }
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  const allVisiblePostableSelected =
    visible.some((page) => page.permissionStatus === "APPROVED" && page.credentialStatus === "AVAILABLE") &&
    visible
      .filter((page) => page.permissionStatus === "APPROVED" && page.credentialStatus === "AVAILABLE")
      .every((page) => selectedIds.has(page.internalPageId));

  return (
    <DashboardShell
      platform="facebook"
      activeItem="bulk-post"
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="Tìm Fanpage..."
      mobileTitle="Gửi bài hàng loạt"
    >
      <main className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-7">
        <PageHeader
          title="Gửi bài hàng loạt"
          description={`Soạn một bài viết (kèm ảnh hoặc video nếu muốn) và đăng cùng lúc lên nhiều Fanpage (tối đa ${MAX_PAGES} Page mỗi lần).`}
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: "Facebook", href: "/workspace/facebook" },
            { label: "Gửi bài hàng loạt" },
          ]}
        />
        {loadError && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300"
          >
            {loadError}{" "}
            <Link href="/platforms/connections?platform=facebook&manage=facebook" className="font-semibold underline">
              Kiểm tra kết nối Facebook
            </Link>
          </div>
        )}

        <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(360px,1fr)]">
          <section className="rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <h2 className="flex items-center gap-2 text-base font-bold text-app-ink">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-app-primary-soft text-xs font-bold text-app-primary-ink">1</span>
              Nội dung bài viết
            </h2>
            <textarea
              aria-label="Nội dung bài viết"
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={MAX_MESSAGE_LENGTH}
              rows={10}
              className="mt-3 w-full rounded-xl border border-slate-200 bg-transparent p-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700"
              placeholder="Viết nội dung để đăng lên các Fanpage đã chọn..."
            />
            <span className="text-xs text-slate-500">
              {new Intl.NumberFormat("vi-VN").format(message.length)} / {new Intl.NumberFormat("vi-VN").format(MAX_MESSAGE_LENGTH)} ký tự
            </span>

            {!file && (
              <label className="mt-4 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/50 p-5 text-center text-sm text-slate-600 hover:bg-blue-50 dark:border-blue-900 dark:bg-blue-950/20 dark:text-slate-300 dark:hover:bg-blue-950/40">
                <ImageIcon className="mb-2 h-7 w-7 text-blue-600" />
                <span>Thêm ảnh hoặc video (tùy chọn) — tối đa 10MB ảnh, 100MB video</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp,video/mp4,video/quicktime,video/x-msvideo,video/webm"
                  className="sr-only"
                  onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
                />
              </label>
            )}
            {file && preview && (
              <div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2 truncate text-sm text-slate-600 dark:text-slate-300">
                    {file.type.startsWith("video/") ? <VideoIcon className="h-4 w-4 shrink-0" /> : <ImageIcon className="h-4 w-4 shrink-0" />}
                    <span className="truncate">{file.name}</span> · {(file.size / 1_000_000).toFixed(1)} MB
                  </span>
                  <button type="button" onClick={() => pickFile(null)} className="shrink-0 text-xs font-medium text-red-600 hover:underline">
                    Xóa
                  </button>
                </div>
                {file.type.startsWith("video/") ? (
                  <video className="mt-3 max-h-64 w-full rounded-lg bg-black" src={preview} controls />
                ) : (
                  <img src={preview} alt="" className="mt-3 max-h-64 w-full rounded-lg object-contain" />
                )}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-app-ink">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-app-primary-soft text-xs font-bold text-app-primary-ink">2</span>
                Fanpage nhận bài ({selected.length} đã chọn)
              </h2>
              <label className={`flex items-center gap-2 text-xs text-app-ink-muted ${visible.length === 0 ? "opacity-50" : ""}`}>
                <input
                  type="checkbox"
                  checked={allVisiblePostableSelected && visible.length > 0}
                  disabled={visible.length === 0}
                  onChange={(event) => toggleAllVisible(event.target.checked)}
                  className="h-4 w-4 accent-blue-600 disabled:cursor-not-allowed"
                />
                Chọn tất cả
              </label>
            </div>
            <p className="mt-1 text-sm text-app-ink-muted">Chỉ các Page bạn có quyền đăng bài mới chọn được.</p>
            <div className="mt-4 max-h-[560px] space-y-2 overflow-y-auto">
              {visible.map((page) => {
                const canPost = page.permissionStatus === "APPROVED" && page.credentialStatus === "AVAILABLE";
                return (
                  <label
                    key={page.internalPageId}
                    className={`flex items-center gap-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700 ${canPost ? "" : "opacity-50"}`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedIds.has(page.internalPageId)}
                      disabled={!canPost || busy}
                      onChange={(event) => toggle(page.internalPageId, event.target.checked)}
                      className="h-4 w-4 accent-blue-600"
                    />
                    <FacebookPageAvatar
                      pageId={page.facebookPageId || page.internalPageId}
                      name={page.name}
                      pictureUrl={page.pictureUrl}
                      className="h-7 w-7 text-[11px]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-slate-800 dark:text-white">{page.name}</span>
                      {!canPost && (
                        <span className="block text-xs text-amber-600">
                          {page.credentialStatus !== "AVAILABLE"
                            ? "Token của Page đã hết hạn hoặc chưa kết nối."
                            : page.accessRequestStatus === "PENDING"
                              ? "Đang chờ admin cấp quyền đăng bài."
                              : "Chưa có quyền đăng bài lên Page này."}
                        </span>
                      )}
                    </span>
                  </label>
                );
              })}
              {!visible.length && (
                <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed border-app-border bg-app-muted/40 p-4">
                  <p className="text-sm text-app-ink-muted">Không tìm thấy Fanpage phù hợp.</p>
                  <Link
                    href="/platforms/connections?platform=facebook&manage=facebook"
                    className="inline-flex h-8 items-center rounded-lg bg-app-primary px-3 text-xs font-semibold text-white transition hover:bg-app-primary-hover"
                  >
                    Kết nối Fanpage →
                  </Link>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="mt-5 rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/20">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={busy || (!message.trim() && !file) || !selected.length}
              onClick={() => void submit()}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? "Đang gửi..." : `Đăng lên ${selected.length} Fanpage`}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-3 whitespace-pre-line text-sm text-red-600">
              {error}
            </p>
          )}
          {result && (
            <div className="mt-4 space-y-2 text-sm">
              {result.succeeded.length > 0 && (
                <p className="text-emerald-700 dark:text-emerald-400">
                  Đã đăng thành công lên {result.succeeded.length} Fanpage:{" "}
                  {result.succeeded.map((item) => pageById.get(item.pageId)?.name || item.pageId).join(", ")}
                </p>
              )}
              {result.failed.length > 0 && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300">
                  <p className="font-semibold">{result.failed.length} Fanpage gửi thất bại:</p>
                  <ul className="mt-1 list-disc pl-5">
                    {result.failed.map((item) => (
                      <li key={item.pageId}>
                        {pageById.get(item.pageId)?.name || item.pageId}: {item.error}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </DashboardShell>
  );
}
