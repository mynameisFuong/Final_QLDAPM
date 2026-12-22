"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import {
  CheckSquare,
  Film,
  Search,
  Square,
  SquarePlay,
  Upload,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { ConfirmDialog } from "@/app/settings/confirm-dialog";
import { ApiError } from "@/lib/api-client";
import { textFilterCodec, useUrlFilterState } from "@/lib/use-url-filter-state";
import { VideoPageHeader, videoUi } from "@/app/workspace/video-shared";
import {
  MAX_VIDEO_BYTES,
  retryUploadTarget,
  uploadInChunks,
  type PendingUpload,
  type UploadTargetResult,
} from "./resumable-upload";
import type { UploadChannel } from "./upload-channel-picker";
import { UploadResults } from "./upload-results";

import {
  loadYouTubeConnectionDirectory,
  type YouTubeConnectionOption as ConnectionChannel,
} from "./channel-directory";

function readLocalVideoMetadata(
  file: File,
): Promise<{ seconds: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const seconds = video.duration;
      const width = video.videoWidth;
      const height = video.videoHeight;
      URL.revokeObjectURL(url);
      if (!Number.isFinite(seconds) || seconds <= 0 || !width || !height) {
        reject(new Error("Không đọc được thời lượng hoặc kích thước video."));
        return;
      }
      resolve({ seconds, width, height });
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(
        new Error("Tệp video không hợp lệ hoặc trình duyệt không đọc được."),
      );
    };
    video.src = url;
  });
}

export function YouTubeUploadDashboard() {
  const t = useTranslations("workspaceYoutube");
  const [channelSearch, setChannelSearch] = useUrlFilterState(
    "q",
    "",
    textFilterCodec,
  );

  const [connections, setConnections] = useState<ConnectionChannel[]>([]);
  const [loadingChannels, setLoadingChannels] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [metadata, setMetadata] = useState<{
    seconds: number;
    width: number;
    height: number;
  } | null>(null);
  const [uploadKind, setUploadKind] = useState<"video" | "shorts">("video");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [privacy, setPrivacy] = useState<"private" | "unlisted" | "public">(
    "private",
  );
  const [madeForKids, setMadeForKids] = useState("false");

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState("");
  const [results, setResults] = useState<UploadTargetResult[]>([]);
  const [resultChannels, setResultChannels] = useState<UploadChannel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pendingUpload = useRef<PendingUpload | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    label: string;
  } | null>(null);
  const confirmResolver = useRef<((ok: boolean) => void) | null>(null);

  const askConfirm = (titleText: string, desc: string, label: string) =>
    new Promise<boolean>((resolve) => {
      confirmResolver.current?.(false);
      confirmResolver.current = resolve;
      setConfirmState({ title: titleText, description: desc, label });
    });

  const resolveConfirm = (ok: boolean) => {
    setConfirmState(null);
    confirmResolver.current?.(ok);
    confirmResolver.current = null;
  };

  useEffect(() => {
    const controller = new AbortController();
    void loadYouTubeConnectionDirectory(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const list = res;
        setConnections(list);
        if (list.length === 1) setSelectedIds([list[0].channelId]);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoadingChannels(false);
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const visibleChannels = useMemo(() => {
    const q = channelSearch.trim().toLocaleLowerCase("vi");
    if (!q) return connections;
    return connections.filter(
      (ch) =>
        ch.title.toLocaleLowerCase("vi").includes(q) ||
        (ch.handle ?? "").toLocaleLowerCase("vi").includes(q),
    );
  }, [channelSearch, connections]);

  const selectedChannels = useMemo<UploadChannel[]>(
    () =>
      connections
        .filter((ch) => selectedIds.includes(ch.channelId))
        .map((ch) => ({
          channelId: ch.channelId,
          title: ch.title,
          thumbnail: ch.thumbnail,
        })),
    [connections, selectedIds],
  );

  const shortEligible = Boolean(
    metadata && metadata.seconds <= 180 && metadata.height >= metadata.width,
  );
  const matchesKind =
    !metadata || (uploadKind === "shorts" ? shortEligible : !shortEligible);

  const handleFileChange = (nextFile: File | null) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(nextFile);
    setMetadata(null);
    setError(null);
    setNotice(null);
    if (!nextFile) {
      setPreviewUrl("");
      return;
    }
    if (nextFile.size > MAX_VIDEO_BYTES) {
      setError("Tệp video vượt quá giới hạn 1 GB.");
      setPreviewUrl("");
      return;
    }
    setPreviewUrl(URL.createObjectURL(nextFile));
    if (!title.trim()) {
      setTitle(nextFile.name.replace(/\.[^.]+$/, "").slice(0, 100));
    }
    void readLocalVideoMetadata(nextFile)
      .then((meta) => {
        setMetadata(meta);
        if (meta.seconds <= 180 && meta.height >= meta.width) {
          setUploadKind("shorts");
        } else {
          setUploadKind("video");
        }
      })
      .catch((caught) => {
        setError(
          caught instanceof Error
            ? caught.message
            : "Không đọc được thông tin tệp video.",
        );
      });
  };

  const toggleChannel = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!file || !selectedChannels.length || !title.trim() || uploading) return;
    if (!matchesKind) {
      setError(
        uploadKind === "shorts"
          ? "Shorts cần video dọc/vuông và tối đa 3 phút."
          : "Video này phù hợp Shorts — hãy chuyển loại sang Shorts hoặc chọn video ngang/dài hơn 3 phút.",
      );
      return;
    }

    const privacyLabel = {
      private: "Riêng tư",
      unlisted: "Không công khai",
      public: "Công khai",
    }[privacy];

    const ok = await askConfirm(
      "Xác nhận đăng video lên YouTube",
      `Bạn sắp đăng “${title.trim()}” lên ${selectedChannels.length} kênh: ${selectedChannels.map((c) => c.title).join(", ")}. Chế độ: ${privacyLabel}.`,
      `Đăng lên ${selectedChannels.length} kênh`,
    );
    if (!ok) return;

    setUploading(true);
    setError(null);
    setNotice(null);
    setProgress(0);
    setPhase("Đang chuẩn bị tải lên…");
    setResultChannels(selectedChannels);
    setResults([]);

    try {
      const outcome = await uploadInChunks(
        file,
        selectedChannels[0].channelId,
        {
          title: title.trim(),
          description: description.trim(),
          privacyStatus: privacy,
          madeForKids,
          uploadKind,
        },
        pendingUpload,
        (percent, label) => {
          setProgress(percent);
          setPhase(label);
        },
        selectedChannels.map((c) => c.channelId),
        setResults,
      );
      if (outcome.state === "failed") {
        setError(
          "Một số kênh chưa đăng thành công. Kiểm tra danh sách bên phải để thử lại từng kênh lỗi.",
        );
      } else {
        setNotice(
          `Đã đăng video thành công lên ${selectedChannels.length} kênh YouTube.`,
        );
        setFile(null);
        setPreviewUrl("");
        setMetadata(null);
        if (inputRef.current) inputRef.current.value = "";
      }
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Đăng video lên YouTube thất bại.",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRetry = async (target: UploadTargetResult) => {
    if (uploading) return;
    const reviewed = target.state === "needs_review";
    const ok = await askConfirm(
      reviewed ? "Kiểm tra trước khi đăng lại" : "Thử lại kênh lỗi",
      reviewed
        ? "Chỉ xác nhận nếu bạn đã kiểm tra YouTube Studio và chắc chắn video chưa được đăng lên kênh này."
        : "Video sẽ được đăng lại riêng cho kênh này.",
      reviewed ? "Đã kiểm tra, đăng lại" : "Thử lại",
    );
    if (!ok) return;
    setUploading(true);
    setError(null);
    try {
      const outcome = await retryUploadTarget(
        target.channelId,
        reviewed,
        pendingUpload,
        (percent, label) => {
          setProgress(percent);
          setPhase(label);
        },
        setResults,
      );
      if (outcome.state === "failed") {
        setError("Vẫn còn kênh chưa đăng thành công.");
      } else {
        setNotice("Đã đăng lại thành công.");
      }
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Không thể thử lại upload.",
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube-upload"
      searchValue={channelSearch}
      onSearchChange={setChannelSearch}
      searchPlaceholder="Tìm kênh, video YouTube..."
      mobileTitle={t("upload.title")}
    >
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ""}
        description={confirmState?.description ?? ""}
        confirmLabel={confirmState?.label ?? "Xác nhận"}
        cancelLabel="Hủy"
        onConfirm={() => resolveConfirm(true)}
        onCancel={() => resolveConfirm(false)}
      />

      <main className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: t("nav.youtube"), href: "/workspace/youtube" },
            { label: t("nav.upload") },
          ]}
          title={t("upload.title")}
          description={t("upload.description")}
        />

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
          >
            {error}
          </div>
        )}
        {notice && !error && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
          >
            {notice}
          </div>
        )}

        {/* Unified 2-column direct composer */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="grid gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(340px,1fr)]"
        >
          {/* Left column: File + Metadata */}
          <section className={`${videoUi.card} space-y-4 p-5 sm:p-6`}>
            <div>
              <h2 className={`flex items-center gap-2 text-[15px] font-bold ${videoUi.textPrimary}`}>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-app-primary-soft text-xs font-bold text-app-primary-ink">1</span>
                {t("upload.leftTitle")}
              </h2>
              <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
                Hỗ trợ tệp MP4 tối đa 1 GB. Hệ thống tự nhận diện tỷ lệ Video
                thường / Shorts.
              </p>
            </div>

            <fieldset disabled={uploading} className="space-y-4">
              <div>
                <span
                  className={`mb-1.5 block text-xs font-semibold ${videoUi.textSecondary}`}
                >
                  Tệp video MP4
                </span>
                <label
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    if (!uploading) {
                      handleFileChange(event.dataTransfer.files?.[0] ?? null);
                    }
                  }}
                  className="flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-app-border bg-app-canvas/60 p-5 text-center transition hover:border-app-primary/50 hover:bg-app-primary-soft/50"
                >
                  <Upload
                    className="mb-2 h-7 w-7 text-app-primary-ink"
                    aria-hidden="true"
                  />
                  <span className={`text-sm font-semibold ${videoUi.textPrimary}`}>
                    {file
                      ? `${file.name} · ${(file.size / (1024 * 1024)).toFixed(1)} MB`
                      : "Kéo thả tệp MP4 vào đây hoặc nhấn để chọn"}
                  </span>
                  <span className={`mt-1 text-xs ${videoUi.textMuted}`}>
                    Hỗ trợ MP4 tối đa 1 GB · Tự động nhận diện Video thường hoặc Shorts
                  </span>
                  <input
                    ref={inputRef}
                    type="file"
                    accept="video/mp4,.mp4"
                    aria-label="Chọn tệp video MP4"
                    onChange={(event) =>
                      handleFileChange(event.target.files?.[0] ?? null)
                    }
                    className="sr-only"
                  />
                </label>
                {metadata && (
                  <p
                    className={`mt-1.5 text-xs ${
                      matchesKind
                        ? videoUi.textMuted
                        : "font-semibold text-amber-600 dark:text-amber-300"
                    }`}
                  >
                    {metadata.width}×{metadata.height} ·{" "}
                    {Math.ceil(metadata.seconds)} giây ·{" "}
                    {shortEligible
                      ? "Phù hợp YouTube Shorts"
                      : "Phù hợp Video thường"}
                  </p>
                )}
              </div>

              {previewUrl && (
                <div className="overflow-hidden rounded-xl bg-black">
                  <video
                    src={previewUrl}
                    controls
                    className="mx-auto max-h-64 w-full object-contain"
                  />
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition ${
                    uploadKind === "video"
                      ? "border-[#2563EB] bg-blue-50/70 dark:border-[#60A5FA] dark:bg-blue-500/15"
                      : `${videoUi.divider} hover:bg-slate-50 dark:hover:bg-white/[0.03]`
                  }`}
                >
                  <input
                    type="radio"
                    name="uploadKind"
                    checked={uploadKind === "video"}
                    onChange={() => setUploadKind("video")}
                    className="sr-only"
                  />
                  <Film className="h-5 w-5 text-[#2563EB]" />
                  <div>
                    <p className={`text-xs font-bold ${videoUi.textPrimary}`}>
                      Video thường
                    </p>
                    <p className={`text-xs ${videoUi.textMuted}`}>
                      Ngang hoặc dài hơn 3 phút
                    </p>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition ${
                    uploadKind === "shorts"
                      ? "border-[#2563EB] bg-blue-50/70 dark:border-[#60A5FA] dark:bg-blue-500/15"
                      : `${videoUi.divider} hover:bg-slate-50 dark:hover:bg-white/[0.03]`
                  }`}
                >
                  <input
                    type="radio"
                    name="uploadKind"
                    checked={uploadKind === "shorts"}
                    onChange={() => setUploadKind("shorts")}
                    className="sr-only"
                  />
                  <SquarePlay className="h-5 w-5 text-red-500" />
                  <div>
                    <p className={`text-xs font-bold ${videoUi.textPrimary}`}>
                      YouTube Shorts
                    </p>
                    <p className={`text-xs ${videoUi.textMuted}`}>
                      Dọc / vuông · tối đa 3 phút
                    </p>
                  </div>
                </label>
              </div>

              <div>
                <label
                  htmlFor="yt-upload-title"
                  className={`mb-1.5 block text-xs font-semibold ${videoUi.textSecondary}`}
                >
                  Tiêu đề *
                </label>
                <input
                  id="yt-upload-title"
                  required
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Nhập tiêu đề video (tối đa 100 ký tự)…"
                  className={`h-10 w-full px-3 text-sm ${videoUi.input}`}
                />
              </div>

              <div>
                <label
                  htmlFor="yt-upload-desc"
                  className={`mb-1.5 block text-xs font-semibold ${videoUi.textSecondary}`}
                >
                  Mô tả
                </label>
                <textarea
                  id="yt-upload-desc"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Mô tả nội dung, #hashtag, liên kết…"
                  className={`w-full p-3 text-sm ${videoUi.input}`}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="yt-upload-privacy"
                    className={`mb-1.5 block text-xs font-semibold ${videoUi.textSecondary}`}
                  >
                    Chế độ hiển thị
                  </label>
                  <select
                    id="yt-upload-privacy"
                    value={privacy}
                    onChange={(e) =>
                      setPrivacy(e.target.value as typeof privacy)
                    }
                    className={`h-10 w-full px-3 text-xs font-semibold ${videoUi.input}`}
                  >
                    <option value="private">Riêng tư</option>
                    <option value="unlisted">Không công khai</option>
                    <option value="public">Công khai</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="yt-upload-kids"
                    className={`mb-1.5 block text-xs font-semibold ${videoUi.textSecondary}`}
                  >
                    Dành cho trẻ em?
                  </label>
                  <select
                    id="yt-upload-kids"
                    value={madeForKids}
                    onChange={(e) => setMadeForKids(e.target.value)}
                    className={`h-10 w-full px-3 text-xs font-semibold ${videoUi.input}`}
                  >
                    <option value="false">Không dành cho trẻ em</option>
                    <option value="true">Có, dành cho trẻ em</option>
                  </select>
                </div>
              </div>
            </fieldset>
          </section>

          {/* Right column: Target channels & Progress */}
          <section
            className={`${videoUi.card} flex flex-col justify-between gap-5 p-5 sm:p-6`}
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2
                    className={`flex items-center gap-2 text-[15px] font-bold ${videoUi.textPrimary}`}
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-app-primary-soft text-xs font-bold text-app-primary-ink">2</span>
                    {t("upload.rightTitle")}
                  </h2>
                  <p className={`mt-0.5 text-xs ${videoUi.textMuted}`}>
                    Đã chọn{" "}
                    <strong className={videoUi.textPrimary}>
                      {selectedChannels.length}
                    </strong>{" "}
                    / {connections.length} kênh OAuth
                  </p>
                </div>
                {connections.length > 1 && (
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.length === connections.length
                          ? []
                          : connections.map((c) => c.channelId),
                      )
                    }
                    className="text-xs font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                  >
                    {selectedIds.length === connections.length
                      ? "Bỏ chọn hết"
                      : "Chọn tất cả"}
                  </button>
                )}
              </div>

              <label
                className={`flex h-9 items-center gap-2 px-3 ${videoUi.input}`}
              >
                <Search
                  className={`h-3.5 w-3.5 shrink-0 ${videoUi.textMuted}`}
                />
                <input
                  type="search"
                  value={channelSearch}
                  onChange={(e) => setChannelSearch(e.target.value)}
                  placeholder="Tìm kênh OAuth…"
                  className="w-full bg-transparent text-xs outline-none"
                />
              </label>

              {loadingChannels ? (
                <div className="space-y-2">
                  {[1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-white/[0.06]"
                    />
                  ))}
                </div>
              ) : connections.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  <p>{t("upload.noConnectedChannels")}</p>
                  <Link
                    href="/platforms/connections?platform=youtube&manage=youtube"
                    className="mt-2 inline-block font-semibold text-[#2563EB] hover:underline dark:text-[#60A5FA]"
                  >
                    Đi tới Kết nối kênh YouTube →
                  </Link>
                </div>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {visibleChannels.map((ch) => {
                    const checked = selectedIds.includes(ch.channelId);
                    return (
                      <button
                        key={ch.channelId}
                        type="button"
                        disabled={uploading}
                        onClick={() => toggleChannel(ch.channelId)}
                        className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                          checked
                            ? "border-[#2563EB] bg-blue-50/70 dark:border-[#60A5FA] dark:bg-blue-500/15"
                            : `${videoUi.divider} hover:bg-slate-50 dark:hover:bg-white/[0.03]`
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-[#2563EB] dark:text-[#60A5FA]" />
                        ) : (
                          <Square
                            className={`h-4 w-4 shrink-0 ${videoUi.textMuted}`}
                          />
                        )}
                        {ch.thumbnail ? (
                          <Image
                            unoptimized
                            src={`/api/youtube/image?url=${encodeURIComponent(ch.thumbnail)}`}
                            alt=""
                            width={32}
                            height={32}
                            className="h-8 w-8 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-500/15 text-red-500">
                            <SquarePlay className="h-4 w-4" />
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate text-xs font-bold ${videoUi.textPrimary}`}
                          >
                            {ch.title}
                          </p>
                          <p
                            className={`truncate text-[11px] ${videoUi.textMuted}`}
                          >
                            {ch.handle ?? ch.channelId}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {uploading && (
                <div
                  className={`rounded-xl p-3.5 ${videoUi.inset}`}
                  role="status"
                >
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className={videoUi.textSecondary}>{phase}</span>
                    <strong className={`tabular-nums ${videoUi.textPrimary}`}>
                      {progress}%
                    </strong>
                  </div>
                  <progress
                    value={progress}
                    max={100}
                    className="h-2 w-full accent-[#2563EB]"
                  />
                  <p className={`mt-1 text-[11px] ${videoUi.textMuted}`}>
                    Giữ tab này mở trong lúc tải video lên YouTube.
                  </p>
                </div>
              )}

              <UploadResults
                targets={results}
                channels={resultChannels}
                busy={uploading}
                size={file?.size ?? 0}
                onRetry={(target) => void handleRetry(target)}
              />
            </div>

            <div className={`border-t pt-4 ${videoUi.divider}`}>
              <button
                type="submit"
                disabled={
                  uploading ||
                  !file ||
                  !title.trim() ||
                  selectedChannels.length === 0 ||
                  !matchesKind
                }
                className={`h-11 w-full text-sm ${videoUi.primaryButton} ${videoUi.focusRing}`}
              >
                <Upload className="h-4 w-4" />
                {uploading
                  ? "Đang tải lên YouTube…"
                  : selectedChannels.length > 1
                    ? `Đăng lên ${selectedChannels.length} kênh`
                    : "Đăng video lên YouTube"}
              </button>
            </div>
          </section>
        </form>
      </main>
    </DashboardShell>
  );
}
