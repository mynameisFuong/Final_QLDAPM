"use client";

import { MAX_VIDEO_BYTES, retryUploadTarget, uploadInChunks, type PendingUpload, type UploadTargetResult } from './resumable-upload';
import { UploadChannelPicker, type UploadChannel } from './upload-channel-picker';
import { UploadResults } from './upload-results';
import { ConfirmDialog } from '@/app/settings/confirm-dialog';
import { apiFetch, ApiError } from '@/lib/api-client';
import { useUrlFilterState, nullableTextFilterCodec, textFilterCodec, jsonFilterCodec, positiveNumberFilterCodec } from '@/lib/use-url-filter-state';

const youtubeDaysCodec = jsonFilterCodec<7 | 28 | 90 | "all">();

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Layers3,
  BarChart3,
  Eye,
  Heart,
  MessageCircle,
  SquarePlay,
  ThumbsDown,
  Upload,
  Users,
  Video,
  X,
} from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { AnalyticsDashboard, downloadAnalyticsReport, type AnalyticsResponse } from "./analytics-dashboard";
import { CommentsManager } from "./comments-manager";
import { VideoLibrary } from "./video-library";
import { TrackChannelPopover } from "./track-channel-popover";
import { OverviewActivity } from "./overview-activity";
import {
  ChannelDetail,
  ChannelDonut,
  ChannelList,
  FilterBar,
  InfoTooltip,
  PageHeader,
  QuickActions,
  StatCard,
  youtubeCardClass,
} from "./overview-components";
import type { YouTubeChannel as Channel, YouTubeVideo as VideoRow } from "./youtube-types";

const youtubeSetupOnly = process.env.NEXT_PUBLIC_USE_MOCK_AUTH === "true";

type ChannelsResponse = {
  channels?: Channel[];
  summary?: { channelTotal: number; connectedChannelTotal: number; storedVideoTotal: number };
  hasMore?: boolean;
  total?: number;
  message?: string;
};
type VideosResponse = {
  videos?: VideoRow[];
  hasMore?: boolean;
  total?: number;
  message?: string;
};

function YouTubeThumbnail({
  source,
  kind,
}: {
  source: string | null;
  kind: "channel" | "video";
}) {
  const [failed, setFailed] = useState(false);
  const isChannel = kind === "channel";

  if (!source || failed) {
    return isChannel ? (
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-700">
        <SquarePlay className="h-5 w-5" />
      </span>
    ) : (
      <Video className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 text-slate-400" />
    );
  }

  return isChannel ? (
    <Image
      unoptimized
      src={`/api/youtube/image?url=${encodeURIComponent(source)}`}
      alt=""
      width={44}
      height={44}
      onError={() => setFailed(true)}
      className="h-11 w-11 shrink-0 rounded-full object-cover"
    />
  ) : (
    <Image
      unoptimized
      src={`/api/youtube/image?url=${encodeURIComponent(source)}`}
      alt=""
      fill
      sizes="(min-width: 1536px) 250px, (min-width: 768px) 360px, 100vw"
      onError={() => setFailed(true)}
      className="object-cover"
    />
  );
}

function number(value: string | number) {
  return new Intl.NumberFormat("vi-VN", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number(value));
}

function availableNumber(value: string | number | null | undefined) {
  return value === null || value === undefined ? "—" : number(value);
}

function sumKnown(values: (number | null)[]) {
  return values.every((value) => value !== null)
    ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
}

function sumVideoMetric(videos: VideoRow[], metric: "views" | "likes" | "dislikes" | "comments") {
  if (!videos.length || videos.some((video) => video[metric] === null)) return null;
  return videos.reduce((sum, video) => sum + Number(video[metric]), 0);
}

function readLocalVideoMetadata(file: File): Promise<{ seconds: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const cleanup = () => {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const seconds = video.duration;
      const width = video.videoWidth;
      const height = video.videoHeight;
      cleanup();
      if (Number.isFinite(seconds) && seconds > 0 && width > 0 && height > 0) resolve({ seconds, width, height });
      else reject(new Error("Không đọc được thời lượng hoặc khung hình video."));
    };
    video.onerror = () => {
      cleanup();
      reject(new Error("Trình duyệt không đọc được video MP4 này."));
    };
    video.src = url;
  });
}

async function readResponse<T>(url: string, signal?: AbortSignal): Promise<T> {
  try {
    return await apiFetch<T>(url, { signal });
  } catch (error) {
    throw error instanceof ApiError ? new Error(error.message) : error;
  }
}

export function YouTubeDemo({ view = "overview" }: { view?: "overview" | "videos" | "upload" | "comments" }) {
  const router = useRouter();
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [selectedId, setSelectedId] = useUrlFilterState("channel", null, nullableTextFilterCodec);
  const [channelLoading, setChannelLoading] = useState(true);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [newChannelId, setNewChannelId] = useState("");
  const [adding, setAdding] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [channelPage, setChannelPage] = useUrlFilterState("page", 1, positiveNumberFilterCodec);
  const [channelHasMore, setChannelHasMore] = useState(false);
  const [channelTotal, setChannelTotal] = useState(0);
  const [channelSummary, setChannelSummary] = useState<ChannelsResponse["summary"]>(undefined);
  const [videos, setVideos] = useState<VideoRow[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [videoHasMore, setVideoHasMore] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadMetadata, setUploadMetadata] = useState<{ seconds: number; width: number; height: number } | null>(null);
  const [uploadKind, setUploadKind] = useState<"video" | "shorts">("video");
  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadPrivacy, setUploadPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [uploadMadeForKids, setUploadMadeForKids] = useState("");
  const [uploading, setUploading] = useState(false);
  const [uploadConfirmation, setUploadConfirmation] = useState<{ title: string; description: string; label: string } | null>(null);
  const confirmationResolver = useRef<((confirmed: boolean) => void) | null>(null);
  const confirmUploadAction = (title: string, description: string, label: string) => new Promise<boolean>((resolve) => {
    confirmationResolver.current?.(false);
    confirmationResolver.current = resolve;
    setUploadConfirmation({ title, description, label });
  });
  const resolveUploadConfirmation = (confirmed: boolean) => {
    setUploadConfirmation(null);
    confirmationResolver.current?.(confirmed);
    confirmationResolver.current = null;
  };
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPhase, setUploadPhase] = useState('');
  const pendingUpload = useRef<PendingUpload | null>(null);
  const [uploadMode, setUploadMode] = useState<'single' | 'multiple'>('single');
  const [uploadChannels, setUploadChannels] = useState<UploadChannel[]>([]);
  const [uploadResults, setUploadResults] = useState<UploadTargetResult[]>([]);
  const [resultChannels, setResultChannels] = useState<UploadChannel[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<{ url: string; privacyStatus: string } | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const openUploadDialog = () => {
    if (uploading) return;
    const completed = uploadResults.length > 0 && uploadResults.every((target) => target.state === 'completed');
    if (completed) {
      setUploadFile(null);
      setUploadMetadata(null);
      setUploadTitle('');
      setUploadDescription('');
      setUploadPrivacy('private');
      setUploadMadeForKids('');
      setUploadKind('video');
      setUploadMode('single');
      setUploadChannels([]);
      setUploadResults([]);
      setResultChannels([]);
      setUploadProgress(0);
      setUploadPhase('');
      pendingUpload.current = null;
      if (uploadInputRef.current) uploadInputRef.current.value = '';
    }
    setUploadError(null);
    setUploadSuccess(null);
    setUploadOpen(true);
  };
  const autoSyncedIds = useRef(new Set<string>());
  const [analyticsDays, setAnalyticsDays] = useUrlFilterState<7 | 28 | 90 | "all">("days", 28, youtubeDaysCodec);
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [analyticsChannelId, setAnalyticsChannelId] = useState<string | null>(null);
  const [analyticsLoadedDays, setAnalyticsLoadedDays] = useState<7 | 28 | 90 | "all" | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [analyticsSyncing, setAnalyticsSyncing] = useState(false);
  const autoSyncedAnalyticsIds = useRef(new Set<string>());

  useEffect(() => {
    if (!uploadOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !uploading) setUploadOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [uploadOpen, uploading]);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("youtube");
    if (result === "connected" || result === "error") window.location.replace(`/workspace/youtube/connections?youtube=${result}`);
  }, []);

  const loadChannels = useCallback(async (signal?: AbortSignal, page = 1) => {
    setChannelLoading(true);
    setChannelError(null);
    try {
      const data = await readResponse<ChannelsResponse>(
        `youtube/channels?page=${page}`,
        signal,
      );
      if (signal?.aborted) return;
      const loaded = data.channels ?? [];
      setChannels(loaded);
      setChannelPage(page);
      setChannelHasMore(Boolean(data.hasMore));
      setChannelTotal(data.total ?? loaded.length);
      setChannelSummary(data.summary);
      setSelectedId((current) =>
        loaded.some((channel) => channel.id === current)
          ? current
          : (loaded[0]?.id ?? null),
      );
    } catch (error) {
      if (signal?.aborted) return;
      setChannelError(
        error instanceof Error ? error.message : "Không thể tải kênh YouTube.",
      );
    } finally {
      if (!signal?.aborted) setChannelLoading(false);
    }
  }, [setChannelPage, setSelectedId]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the fetch synchronizes this view with the YouTube API
    void loadChannels(controller.signal, channelPage);
    return () => controller.abort();
  }, [loadChannels, channelPage]);

  const selected =
    channels.find((channel) => channel.id === selectedId) ?? null;
  const uploadShortEligible = Boolean(uploadMetadata && uploadMetadata.seconds <= 180 && uploadMetadata.height >= uploadMetadata.width);
  const uploadMatchesKind = Boolean(uploadMetadata && (uploadKind === "shorts" ? uploadShortEligible : !uploadShortEligible));
  const loadVideos = useCallback(
    async (channelId: string, page: number, signal?: AbortSignal) => {
      setVideosLoading(true);
      setVideoError(null);
      try {
        const url = `youtube/channels/${encodeURIComponent(channelId)}/videos?page=${page}`;
        const data = await readResponse<VideosResponse>(url, signal);
        if (signal?.aborted) return;
        setVideos(data.videos ?? []);
        setVideoHasMore(Boolean(data.hasMore));
        setVideoError(data.message ?? null);
      } catch (error) {
        if (signal?.aborted) return;
        setVideos([]);
        setVideoHasMore(false);
        setVideoError(
          error instanceof Error ? error.message : "Không thể tải video.",
        );
      } finally {
        if (!signal?.aborted) setVideosLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedId || (view !== "overview" && view !== "videos" && view !== "comments")) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch starts when the selected channel or page changes
    void loadVideos(selectedId, pageIndex + 1, controller.signal);
    return () => controller.abort();
  }, [selectedId, pageIndex, loadVideos, view]);

  const syncAnalytics = useCallback(async (channelId: string, days: 7 | 28 | 90 | "all") => {
    setAnalyticsSyncing(true);
    setAnalyticsError(null);
    try {
      const result = await apiFetch<{ status?: string; message?: string }>(
        `youtube/channels/${encodeURIComponent(channelId)}/analytics/sync${days === "all" ? "?days=all" : ""}`,
        { method: "POST" },
      );
      if (result.status !== "ready") throw new Error(result.message ?? "Chưa thể đồng bộ Analytics; kiểm tra quyền kết nối kênh và thử lại.");
      const report = await readResponse<AnalyticsResponse>(`youtube/channels/${encodeURIComponent(channelId)}/analytics?days=${days}`);
      setAnalytics(report);
      setAnalyticsChannelId(channelId);
      setAnalyticsLoadedDays(days);
    } catch (error) {
      setAnalyticsError(error instanceof Error ? error.message : "Không đồng bộ được Analytics.");
    } finally {
      setAnalyticsSyncing(false);
    }
  }, []);

  useEffect(() => {
    if (view !== "overview" || !selectedId) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- selection changes the remote report being read
    setAnalytics(null);
    setAnalyticsChannelId(null);
    setAnalyticsLoadedDays(null);
    setAnalyticsError(null);
    setAnalyticsLoading(true);
    void readResponse<AnalyticsResponse>(
      `youtube/channels/${encodeURIComponent(selectedId)}/analytics?days=${analyticsDays}`,
      controller.signal,
    ).then((data) => {
      if (!controller.signal.aborted) {
        setAnalytics(data);
        setAnalyticsChannelId(selectedId);
        setAnalyticsLoadedDays(analyticsDays);
        if (data.status === "ready" && !data.lastSyncedAt && selected?.managementStatus === "CONNECTED" && !autoSyncedAnalyticsIds.current.has(selectedId)) {
          autoSyncedAnalyticsIds.current.add(selectedId);
          void syncAnalytics(selectedId, analyticsDays);
        }
      }
    }).catch((error) => {
      if (!controller.signal.aborted) setAnalyticsError(error instanceof Error ? error.message : "Không tải được Analytics.");
    }).finally(() => {
      if (!controller.signal.aborted) setAnalyticsLoading(false);
    });
    return () => controller.abort();
  }, [view, selectedId, analyticsDays, selected?.managementStatus, syncAnalytics]);

  const chooseChannel = (id: string) => {
    if (uploading) return;
    if (id === selectedId) return;
    setSelectedId(id);
    setUploadOpen(false);
    setPageIndex(0);
    setVideos([]);
    setVideoHasMore(false);
    setUploadFile(null);
    setUploadMetadata(null);
    setUploadError(null);
    setUploadSuccess(null);
  };

  const uploadVideo = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || selected.managementStatus !== "CONNECTED" || !uploadFile) return;
    const targets = uploadMode === 'multiple' ? uploadChannels : [{ channelId: selected.id, title: selected.title, thumbnail: selected.thumbnail }];
    if (!targets.length) { setUploadError('Chọn ít nhất một kênh để đăng video.'); return; }
    setUploadError(null);
    setUploadSuccess(null);
    if (uploadFile.size > MAX_VIDEO_BYTES || uploadFile.type !== "video/mp4" || !uploadFile.name.toLowerCase().endsWith(".mp4")) {
      setUploadError("Chọn video MP4 không quá 1 GB.");
      return;
    }
    try {
      const metadata = uploadMetadata ?? await readLocalVideoMetadata(uploadFile);
      const shortEligible = metadata.seconds <= 180 && metadata.height >= metadata.width;
      if (uploadKind === "shorts" && !shortEligible) {
        setUploadError("Shorts cần video vuông/dọc và dài không quá 3 phút.");
        return;
      }
      if (uploadKind === "video" && shortEligible) {
        setUploadError("YouTube có thể tự phân loại tệp này là Shorts. Hãy chọn Shorts hoặc dùng video ngang/dài hơn 3 phút.");
        return;
      }
      const privacyLabel = { private: 'Riêng tư', unlisted: 'Không công khai', public: 'Công khai' }[uploadPrivacy];
      const confirmed = await confirmUploadAction('Xác nhận đăng video', `Bạn sắp đăng ${uploadKind === "shorts" ? "Shorts" : "video thường"} “${uploadTitle.trim()}” lên ${targets.length} kênh: ${targets.map((target) => target.title).join(', ')}. Chế độ hiển thị: ${privacyLabel}.`, `Đăng lên ${targets.length} kênh`);
      if (!confirmed) return;
      setUploading(true);
      setUploadProgress(0);
      setUploadPhase('Đang chuẩn bị upload');
      setResultChannels(targets);
      setUploadResults([]);
      const outcome = await uploadInChunks(uploadFile, targets[0].channelId, {
        title: uploadTitle.trim(), description: uploadDescription.trim(), privacyStatus: uploadPrivacy,
        madeForKids: uploadMadeForKids, uploadKind,
      }, pendingUpload, (percent, label) => { setUploadProgress(percent); setUploadPhase(label); }, targets.map((target) => target.channelId), setUploadResults);
      if (outcome.state === 'failed') {
        setUploadError('Một số kênh chưa đăng thành công. Xem kết quả bên dưới và chỉ thử lại kênh lỗi.');
      } else {
        if (uploadMode === 'single' && outcome.result) setUploadSuccess(outcome.result);
        setUploadFile(null);
        setUploadMetadata(null);
        if (uploadInputRef.current) uploadInputRef.current.value = "";
      }
      await Promise.all([loadVideos(selected.id, 1), loadChannels(undefined, channelPage)]);
      setPageIndex(0);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Upload không thành công.");
    } finally {
      setUploading(false);
    }
  };

  const retryChannelUpload = async (target: UploadTargetResult) => {
    if (uploading) return;
    const reviewed = target.state === 'needs_review';
    if (!await confirmUploadAction(reviewed ? 'Kiểm tra trước khi đăng lại' : 'Thử lại kênh lỗi', reviewed ? 'Kết quả lần trước chưa chắc chắn. Chỉ xác nhận sau khi bạn đã kiểm tra YouTube Studio và chắc chắn video chưa được đăng lên kênh này. Đăng lại có thể tạo video trùng nếu video đã tồn tại.' : 'Video sẽ được đăng lại riêng lên kênh này. Các kênh đã thành công sẽ được giữ nguyên.', reviewed ? 'Đã kiểm tra, đăng lại' : 'Thử lại kênh này')) return;
    setUploading(true); setUploadError(null);
    try {
      const outcome = await retryUploadTarget(target.channelId, reviewed, pendingUpload, (percent, label) => { setUploadProgress(percent); setUploadPhase(label); }, setUploadResults);
      if (outcome.state === 'failed') setUploadError('Vẫn còn kênh chưa đăng thành công. Xem kết quả từng kênh.');
      else { setUploadFile(null); setUploadMetadata(null); if (uploadInputRef.current) uploadInputRef.current.value = ''; }
      if (selected) await Promise.all([loadVideos(selected.id, 1), loadChannels(undefined, channelPage)]);
    } catch (error) { setUploadError(error instanceof Error ? error.message : 'Không thử lại được upload.'); }
    finally { setUploading(false); }
  };

  const addChannel = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAdding(true);
    setChannelError(null);
    try {
      const data = await apiFetch<{ id: string }>("youtube/channels", {
        method: "POST",
        body: JSON.stringify({ channelId: newChannelId.trim() }),
      });
      setNewChannelId("");
      await loadChannels();
      setSelectedId(data.id);
    } catch (error) {
      setChannelError(error instanceof ApiError || error instanceof Error ? error.message : "Không thêm được kênh.");
    } finally {
      setAdding(false);
    }
  };

  const syncChannel = async (channelId: string) => {
    setSyncing(true);
    setChannelError(null);
    setSyncNotice(null);
    try {
      const data = await apiFetch<{ synced?: number; unavailable?: number }>(
        `youtube/channels/${encodeURIComponent(channelId)}/sync`,
        { method: "POST" },
      );
      await Promise.all([loadChannels(undefined, channelPage), loadVideos(channelId, pageIndex + 1)]);
      setSyncNotice(`Đã cập nhật ${data.synced ?? 0} video từ YouTube${data.unavailable ? `; ${data.unavailable} video không còn khả dụng đã được ẩn` : ""}.`);
    } catch (error) {
      setChannelError(error instanceof ApiError || error instanceof Error ? error.message : "Không đồng bộ được kênh.");
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (
      youtubeSetupOnly ||
      (view !== "overview" && view !== "videos") ||
      !selected ||
      selected.managementStatus !== "CONNECTED" ||
      (selected.lastSyncedAt && Date.now() - new Date(selected.lastSyncedAt).getTime() < 30 * 60 * 1000) ||
      autoSyncedIds.current.has(selected.id)
    ) return;
    autoSyncedIds.current.add(selected.id);
    void syncChannel(selected.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only one stale selected channel sync per page session
  }, [selected?.id, selected?.lastSyncedAt, selected?.managementStatus, view]);

  const activeAnalytics = analyticsChannelId === selectedId && analyticsLoadedDays === analyticsDays ? analytics : null;
  const canExportAnalytics = Boolean(
    selectedId
    && selected?.managementStatus === "CONNECTED"
    && activeAnalytics?.status === "ready"
    && (activeAnalytics.rows?.length ?? 0) > 0,
  );
  const topVideos = useMemo(
    () => videos.filter((video) => video.views !== null).sort((a, b) => Number(b.views) - Number(a.views)).slice(0, 3),
    [videos],
  );

  return (
    <DashboardShell
      platform="youtube"
      activeItem={view === "overview" ? "youtube" : `youtube-${view}`}
      searchValue={query}
      onSearchChange={setQuery}
      searchPlaceholder="Tìm kênh YouTube, ID hoặc @handle..."
      mobileTitle="YouTube"
    >
      <ConfirmDialog open={Boolean(uploadConfirmation)} title={uploadConfirmation?.title ?? ''} description={uploadConfirmation?.description ?? ''} confirmLabel={uploadConfirmation?.label ?? 'Xác nhận'} cancelLabel="Hủy" onConfirm={() => resolveUploadConfirmation(true)} onCancel={() => resolveUploadConfirmation(false)} />
      <main className={`mx-auto w-full px-4 py-5 sm:px-6 sm:py-6 lg:px-8 ${view === "videos" || view === "comments" ? "max-w-[1440px]" : "max-w-[1500px]"}`}>
        <PageHeader
          title={view === "overview" ? "Tổng quan YouTube" : view === "videos" ? "Thư viện video" : view === "upload" ? "Upload video" : "Bình luận YouTube"}
          description={view === "overview" ? "Toàn cảnh kênh, video và hiệu quả từ dữ liệu YouTube đã kết nối." : view === "videos" ? "Duyệt và tìm video theo từng kênh đã kết nối." : view === "upload" ? "Chọn kênh đích trước khi mở cửa sổ đăng video." : "Không gian quản lý thảo luận của các kênh YouTube."}
          canUpload={view !== "comments" && selected?.managementStatus === "CONNECTED"}
          busy={channelLoading || syncing}
          onUpload={openUploadDialog}
          onRefresh={() => selected ? void syncChannel(selected.id) : void loadChannels()}
          syncFirst={view === "videos"}
          compact={view === "comments"}
        />

        {view === "overview" && (
          <FilterBar
            channels={channels}
            selected={selected ?? null}
            loading={channelLoading}
            days={analyticsDays}
            syncing={analyticsSyncing}
            canExport={canExportAnalytics}
            onSelect={chooseChannel}
            onDaysChange={setAnalyticsDays}
            onSync={() => { if (selectedId) void syncAnalytics(selectedId, analyticsDays); }}
            onExport={() => { if (selectedId && activeAnalytics) downloadAnalyticsReport(activeAnalytics, selected?.title, selectedId); }}
          />
        )}


        {channelError && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
          >
            {channelError}
          </div>
        )}
        {syncNotice && !channelError && (
          <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
            {syncNotice}
          </p>
        )}
        {youtubeSetupOnly && (
          <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Đang dùng đăng nhập mô phỏng trên localhost nên chưa thể kết nối YouTube. Sau khi điền OAuth trong backend và đăng nhập bằng tài khoản backend thật, hãy tắt NEXT_PUBLIC_USE_MOCK_AUTH.
          </p>
        )}

        {view === "overview" && <section className="mb-6" aria-label="KPI toàn hệ thống">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-yt-ink">Toàn hệ thống</h2><p className="mt-1 text-sm text-yt-muted">Tổng hợp trên toàn bộ kênh đã lưu, không phụ thuộc kênh đang chọn</p></div><div className="flex items-center gap-2"><a href="#chi-tiet-kenh" className="rounded-xl border border-yt-border px-3 py-2 text-xs font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10">Đi tới chi tiết kênh</a><InfoTooltip text={channelSummary ? "Số liệu được đếm trên toàn bộ dữ liệu. Kênh đã kết nối là các kênh có quyền OAuth của tài khoản Martech100 hiện tại." : "Backend chưa trả thống kê tổng hợp nên một số ô chỉ phản ánh trang kênh đang hiển thị."} /></div></div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Kênh trong hệ thống" value={channelSummary?.channelTotal ?? channelTotal} icon={Layers3} tone="blue" loading={channelLoading} />
            <StatCard label={channelSummary ? "Kênh đã kết nối" : "Kênh kết nối · trang này"} value={channelSummary?.connectedChannelTotal ?? channels.filter((channel) => channel.managementStatus === "CONNECTED").length} icon={Users} tone="emerald" loading={channelLoading} />
            <StatCard label={channelSummary ? "Video khả dụng đã lưu" : "Video đã lưu · trang này"} value={channelSummary?.storedVideoTotal ?? sumKnown(channels.map((channel) => channel.storedVideoCount))} icon={Film} tone="red" loading={channelLoading} />
            <StatCard label="Kênh trên trang hiện tại" value={channels.length} icon={Video} tone="amber" loading={channelLoading} />
          </div>
        </section>}

        {view === "overview" && <AnalyticsDashboard analytics={activeAnalytics} loading={analyticsLoading} error={analyticsError} channel={selected?.title} days={analyticsDays} onConnect={() => router.push("/workspace/youtube/connections")} onSync={() => { if (selectedId) void syncAnalytics(selectedId, analyticsDays); }} syncing={analyticsSyncing} />}

        {view === "overview" && <div className="mb-5 grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]">
          <section className={`${youtubeCardClass} p-5 sm:p-6`} aria-label="Phân bố video theo kênh">
            <div className="flex flex-wrap items-start justify-between gap-2"><div className="flex items-center gap-1"><div><h2 className="font-semibold text-yt-ink">Phân bổ video</h2><p className="mt-1 text-xs text-yt-muted">Video khả dụng đã lưu theo kênh</p></div><InfoTooltip text="Biểu đồ thể hiện video hệ thống đã đồng bộ. Kênh có 0 video không tạo lát cắt nhưng vẫn được liệt kê mờ trong chú giải." /></div><span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">{channels.length} kênh</span></div>
            <ChannelDonut channels={channels} />
          </section>
          <section className={`${youtubeCardClass} p-5 sm:p-6`} aria-label="Quản lý nhanh YouTube">
            <h2 className="font-semibold text-yt-ink">Quản lý nhanh</h2><p className="mt-1 text-xs text-yt-muted">Đi tới công việc của kênh đang chọn</p><QuickActions />
          </section>
        </div>}

        {view === "overview" && <OverviewActivity />}

        {view === "videos" && <VideoLibrary trackAction={<TrackChannelPopover value={newChannelId} onChange={setNewChannelId} onSubmit={addChannel} busy={adding} disabled={youtubeSetupOnly} />} />}
        {view !== "videos" && <div className={`grid gap-6 ${view === "comments" ? "lg:grid-cols-[320px_minmax(0,1fr)]" : "xl:grid-cols-[350px_minmax(0,1fr)]"}`}>
          <ChannelList channels={channels} selectedId={selectedId} query={query} loading={channelLoading} page={channelPage} total={channelTotal} hasMore={channelHasMore} onQueryChange={setQuery} onSelect={chooseChannel} onPageChange={(page) => void loadChannels(undefined, page)} compact={view === "comments"} />

          <ChannelDetail channel={selected ?? null} syncing={syncing} onSync={() => { if (selected) void syncChannel(selected.id); }} compact={view === "comments"}>
            {selected && <>

                {view === "overview" && <section className="border-b border-[#E5EBF5] bg-[#FAFBFE] p-5 dark:border-slate-800 dark:bg-slate-900/30 sm:p-6" aria-label="Dashboard hiệu quả kênh">
                  <div className="mb-4 flex items-start gap-3">
                    <span className="rounded-xl bg-red-50 p-2.5 text-red-600 dark:bg-red-500/10"><BarChart3 className="h-5 w-5" /></span>
                    <div className="min-w-0 flex-1"><div className="flex items-center gap-1"><h3 className="font-semibold text-yt-ink">Tổng quan kênh</h3><InfoTooltip text={`YouTube báo ${availableNumber(selected.videoCount)} video công khai; hệ thống đã lưu ${availableNumber(selected.storedVideoCount)} video khả dụng. Các chỉ số video là tổng tích lũy của trang hiện tại, không phải Analytics theo kỳ. Dấu — nghĩa là dữ liệu chưa khả dụng.`} /></div><p className="text-xs text-yt-muted">Thống kê tại lần đồng bộ gần nhất</p></div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                    {[
                      { label: "Người đăng ký kênh (công khai)", value: availableNumber(selected.subscribers), icon: Users },
                      { label: `Lượt xem video · trang ${pageIndex + 1}`, value: availableNumber(videosLoading ? null : sumVideoMetric(videos, "views")), icon: Eye },
                      { label: `Lượt thích video · trang ${pageIndex + 1}`, value: availableNumber(videosLoading ? null : sumVideoMetric(videos, "likes")), icon: Heart },
                      { label: `Không thích video · trang ${pageIndex + 1}`, value: availableNumber(videosLoading ? null : sumVideoMetric(videos, "dislikes")), icon: ThumbsDown },
                      { label: "Video đã lưu", value: availableNumber(selected.storedVideoCount), icon: Film },
                    ].map(({ label, value, icon: Icon }) => <div key={label} className="rounded-xl border border-[#E5EBF5] bg-white p-4 dark:border-slate-700 dark:bg-[#111827]"><div className="flex items-center gap-2 text-xs text-[#71819A]"><Icon className="h-4 w-4 text-red-600" />{label}</div><p className="mt-2 text-2xl font-bold">{value}</p></div>)}
                  </div>
                  <p className="mt-3 text-xs text-yt-muted">{selected.lastSyncedAt ? `Lần đồng bộ: ${new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(selected.lastSyncedAt))}.` : "Kênh chưa được đồng bộ video."}</p>
                  <div className="mt-5 rounded-xl border border-[#E5EBF5] bg-white p-4 dark:border-slate-700 dark:bg-[#111827]">
                    <div className="flex flex-wrap items-baseline justify-between gap-2"><h4 className="text-sm font-bold">Video nổi bật theo lượt xem</h4><span className="text-xs text-[#71819A]">Trong {videos.length} video của trang hiện tại</span></div>
                    {videosLoading ? <p className="mt-4 text-sm text-[#71819A]">Đang tải số liệu...</p> : topVideos.length ? <div className="mt-3 space-y-2">{topVideos.map((video, index) => <a key={video.id} href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50 dark:hover:bg-slate-800"><span className="w-5 text-center text-xs font-bold text-red-600">{index + 1}</span><span className="relative h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"><YouTubeThumbnail source={video.thumbnail} kind="video" /></span><span className="min-w-0 flex-1 truncate text-sm font-medium">{video.title}</span><span className="flex shrink-0 items-center gap-1 text-xs text-[#64748B]"><Eye className="h-3.5 w-3.5" />{availableNumber(video.views)}</span><span className="hidden shrink-0 items-center gap-1 text-xs text-[#64748B] sm:flex"><Heart className="h-3.5 w-3.5" />{availableNumber(video.likes)}</span><span className="hidden shrink-0 items-center gap-1 text-xs text-[#64748B] lg:flex"><MessageCircle className="h-3.5 w-3.5" />{availableNumber(video.comments)}</span></a>)}</div> : <p className="mt-4 text-sm text-[#71819A]">{videos.length ? "Các video trang này chưa có thống kê lượt xem." : "Chưa có video đã đồng bộ trong trang này."}</p>}
                    {(pageIndex > 0 || videoHasMore) && <div className="mt-4 flex items-center justify-between border-t border-[#EDF1F7] pt-3 text-xs dark:border-slate-800"><span className="text-[#71819A]">Trang video {pageIndex + 1}</span><div className="flex gap-2"><button type="button" disabled={pageIndex === 0 || videosLoading} onClick={() => setPageIndex((page) => page - 1)} className="inline-flex items-center gap-1 rounded-lg border border-[#DCE4F0] px-2.5 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700"><ChevronLeft className="h-4 w-4" />Trước</button><button type="button" disabled={!videoHasMore || videosLoading} onClick={() => setPageIndex((page) => page + 1)} className="inline-flex items-center gap-1 rounded-lg border border-[#DCE4F0] px-2.5 py-1.5 font-semibold disabled:opacity-40 dark:border-slate-700">Tiếp<ChevronRight className="h-4 w-4" /></button></div></div>}
                  </div>
                  <p className="mt-3 text-xs leading-5 text-[#71819A]">Không có biểu đồ tăng trưởng theo ngày cho kênh công khai: YouTube Data API chỉ trả số tích lũy hiện tại. Thời gian xem và tăng trưởng theo ngày cần quyền chủ kênh qua YouTube Analytics API.</p>
                </section>}

                {view === "upload" && <div className="p-5 sm:p-6"><div className="rounded-2xl border border-dashed border-red-200 bg-red-50/50 p-8 text-center dark:border-red-500/30 dark:bg-red-500/5"><span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-red-600 shadow-sm dark:bg-slate-800"><Upload className="h-6 w-6" /></span><h3 className="mt-4 text-lg font-bold">Đăng video lên {selected.title}</h3><p className="mx-auto mt-2 max-w-md text-sm text-[#64748B]">Tệp MP4 tối đa 1 GB. Bạn sẽ kiểm tra tiêu đề, quyền riêng tư và xác nhận kênh trước khi đăng.</p>{selected.managementStatus === "CONNECTED" ? <button type="button" onClick={openUploadDialog} className="mt-5 inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white hover:bg-red-700"><Upload className="h-4 w-4" /> Chọn video để upload</button> : <p className="mt-5 text-sm font-medium text-amber-700">Kênh này chỉ đang được theo dõi. Hãy kết nối tài khoản Google có quyền quản trị kênh để upload.</p>}</div></div>}

                {view === "comments" && <div className="p-4 sm:p-5"><CommentsManager key={selected.id} channelId={selected.id} channelTitle={selected.title} connected={selected.managementStatus === "CONNECTED"} videos={videos} videosLoading={videosLoading} videoPage={pageIndex + 1} videoHasMore={videoHasMore} onVideoPageChange={(page) => setPageIndex(page - 1)} />{videoError && <p role="alert" className="mt-3 text-sm text-amber-700">{videoError}</p>}</div>}

                {selected.managementStatus === "CONNECTED" && uploadOpen && createPortal(
                  <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !uploading) setUploadOpen(false); }}>
                  <form onSubmit={uploadVideo} role="dialog" aria-modal="true" aria-label="Upload video YouTube" className="max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#111827] sm:p-6">
                    <div className="flex items-start justify-between gap-3"><div><h3 className="text-lg font-bold">Đăng lên YouTube</h3><p className="mt-1 text-sm text-[#64748B]">{uploadMode === 'multiple' ? <>Đăng cùng một video lên <strong>{uploadChannels.length} kênh đã chọn</strong></> : <>Kênh đích: <strong>{selected.title}</strong></>}</p></div><button type="button" aria-label="Đóng cửa sổ upload" disabled={uploading} onClick={() => setUploadOpen(false)} className="rounded-lg p-2 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button></div>
                    <p className="mt-1 text-xs text-[#71819A]">Tệp MP4 tối đa 1 GB. Shorts tối đa 3 phút.</p>
                    <fieldset disabled={uploading} className="min-w-0">
                    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Số kênh đăng video">
                      <button type="button" aria-pressed={uploadMode === 'single'} onClick={() => setUploadMode('single')} className={`h-10 rounded-xl border px-3 text-sm font-semibold ${uploadMode === 'single' ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'}`}>Đăng lên một kênh</button>
                      <button type="button" aria-pressed={uploadMode === 'multiple'} onClick={() => { setUploadMode('multiple'); if (!uploadChannels.length) setUploadChannels([{ channelId: selected.id, title: selected.title, thumbnail: selected.thumbnail }]); }} className={`h-10 rounded-xl border px-3 text-sm font-semibold ${uploadMode === 'multiple' ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300' : 'border-slate-200 dark:border-slate-700'}`}>Đăng lên nhiều kênh</button>
                    </div>
                    {uploadMode === 'multiple' && <UploadChannelPicker selected={uploadChannels} onChange={setUploadChannels} disabled={uploading} />}
                    <fieldset className="mt-5"><legend className="mb-2 text-sm font-semibold">Bạn muốn đăng loại nào?</legend><div className="grid gap-3 sm:grid-cols-2"><label className={`cursor-pointer rounded-2xl border p-4 transition ${uploadKind === "video" ? "border-red-400 bg-red-50 dark:bg-red-500/10" : "border-[#DCE4F0] hover:border-red-200 dark:border-slate-700"}`}><input type="radio" name="uploadKind" value="video" checked={uploadKind === "video"} onChange={() => { setUploadKind("video"); setUploadError(null); }} className="sr-only" /><span className="flex items-center gap-2 font-bold"><Film className="h-5 w-5 text-red-600" />Video thường</span><span className="mt-1 block text-xs text-[#71819A]">Video ngang hoặc dài hơn 3 phút</span></label><label className={`cursor-pointer rounded-2xl border p-4 transition ${uploadKind === "shorts" ? "border-red-400 bg-red-50 dark:bg-red-500/10" : "border-[#DCE4F0] hover:border-red-200 dark:border-slate-700"}`}><input type="radio" name="uploadKind" value="shorts" checked={uploadKind === "shorts"} onChange={() => { setUploadKind("shorts"); setUploadError(null); }} className="sr-only" /><span className="flex items-center gap-2 font-bold"><SquarePlay className="h-5 w-5 text-red-600" />Shorts</span><span className="mt-1 block text-xs text-[#71819A]">Video vuông hoặc dọc · tối đa 3 phút</span></label></div></fieldset>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2">
                      <label className="text-sm font-medium sm:col-span-2">
                        Tệp MP4
                        <input
                          key={selected.id}
                          ref={uploadInputRef}
                          type="file"
                          accept="video/mp4,.mp4"
                          onChange={(event) => {
                            const file = event.target.files?.[0] ?? null;
                            setUploadFile(file);
                            setUploadMetadata(null);
                            setUploadError(null);
                            setUploadSuccess(null);
                            if (file) void readLocalVideoMetadata(file).then((metadata) => {
                              if (uploadInputRef.current?.files?.[0] === file) setUploadMetadata(metadata);
                            }).catch((error) => {
                              if (uploadInputRef.current?.files?.[0] === file) setUploadError(error instanceof Error ? error.message : "Không đọc được thông tin video.");
                            });
                          }}
                          className="mt-1 block w-full rounded-xl border border-[#DCE4F0] bg-white p-2 text-sm text-[#1F2937] file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:file:bg-slate-700 dark:file:text-slate-100"
                        />
                      </label>
                      {uploadFile && <p className={`text-xs sm:col-span-2 ${uploadMetadata && !uploadMatchesKind ? "font-semibold text-amber-700" : "text-[#64748B]"}`}>{uploadMetadata ? `Đã đọc tệp: ${uploadMetadata.width}×${uploadMetadata.height} · ${Math.ceil(uploadMetadata.seconds)} giây · ${uploadShortEligible ? "YouTube có thể xếp vào Shorts" : "phù hợp Video thường"}${!uploadMatchesKind ? ". Hãy đổi loại upload cho phù hợp." : ""}` : "Đang đọc thời lượng và khung hình..."}</p>}
                      <label className="text-sm font-medium sm:col-span-2">
                        Tiêu đề
                        <input required maxLength={100} value={uploadTitle} onChange={(event) => setUploadTitle(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#DCE4F0] bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900" />
                      </label>
                      <label className="text-sm font-medium sm:col-span-2">
                        Mô tả
                        <textarea value={uploadDescription} onChange={(event) => setUploadDescription(event.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-[#DCE4F0] bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-900" />
                      </label>
                      <label className="text-sm font-medium">
                        Chế độ hiển thị
                        <select value={uploadPrivacy} onChange={(event) => setUploadPrivacy(event.target.value as typeof uploadPrivacy)} className="mt-1 h-10 w-full rounded-xl border border-[#DCE4F0] bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                          <option value="private">Riêng tư</option>
                          <option value="unlisted">Không công khai</option>
                          <option value="public">Công khai</option>
                        </select>
                      </label>
                      <label className="text-sm font-medium">
                        Dành cho trẻ em?
                        <select required value={uploadMadeForKids} onChange={(event) => setUploadMadeForKids(event.target.value)} className="mt-1 h-10 w-full rounded-xl border border-[#DCE4F0] bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900">
                          <option value="">Chọn một mục</option>
                          <option value="false">Không</option>
                          <option value="true">Có</option>
                        </select>
                      </label>
                    </div>
                    <p className="mt-3 text-xs text-amber-700">YouTube tự quyết định nhãn Shorts theo tệp thực tế; lựa chọn ở đây giúp kiểm tra trước khi gửi. Dự án API chưa xác minh có thể bị YouTube buộc đăng ở chế độ riêng tư.</p>
                    </fieldset>
                    <UploadResults targets={uploadResults} channels={resultChannels} busy={uploading} size={uploadFile?.size ?? 0} onRetry={(target) => void retryChannelUpload(target)} />
                    {uploadError && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{uploadError}</p>}
                    {uploadSuccess && <p role="status" className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-800">Đã gửi video ({uploadSuccess.privacyStatus}). <a className="underline" href={uploadSuccess.url} target="_blank" rel="noreferrer">Mở trên YouTube</a></p>}
                    {uploading && <div className="mt-4" role="status"><div className="mb-2 flex justify-between gap-2 text-xs text-slate-600 dark:text-slate-300"><span>{uploadPhase}</span><span>{uploadProgress}%</span></div><progress aria-label="Tiến trình upload video" value={uploadProgress} max={100} className="h-2 w-full accent-blue-600" /><p className="mt-1 text-xs text-slate-500">Giữ trang này mở trong khi upload.</p></div>}
                    <div className="mt-5 flex justify-end gap-2"><button type="button" disabled={uploading} onClick={() => setUploadOpen(false)} className="rounded-xl border border-[#DCE4F0] px-4 py-2.5 text-sm font-semibold disabled:opacity-50">Đóng</button><button type="submit" disabled={uploading || !uploadFile || !uploadMatchesKind || !uploadTitle.trim() || !uploadMadeForKids || (uploadMode === 'multiple' && !uploadChannels.length)} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                      {uploading ? "Đang upload, vui lòng chờ..." : uploadMode === 'multiple' ? `Đăng lên ${uploadChannels.length} kênh` : uploadKind === "shorts" ? "Đăng Shorts" : "Đăng video"}
                    </button></div>
                  </form>
                  </div>,
                  document.body,
                )}

            </>}
          </ChannelDetail>
        </div>}
      </main>
    </DashboardShell>
  );
}
