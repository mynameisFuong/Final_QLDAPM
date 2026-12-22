"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LuCheck,
  LuExternalLink,
  LuEye,
  LuFilm,
  LuFlame,
  LuHeart,
  LuImage,
  LuLayoutGrid,
  LuList,
  LuMessageCircle,
  LuRefreshCw,
  LuSearch,
  LuSend,
  LuShare2,
  LuUpload,
  LuX,
} from "react-icons/lu";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PlatformIcon } from "@/app/platforms/components/platform-icon";
import { AlertIcon } from "@/app/workspace/components/icons";
import {
  FacebookPageAvatar,
  getFacebookPostMediaUrl,
} from "@/app/workspace/facebook/facebook-page-avatar";
import { inboxUi } from "@/app/workspace/inbox-shared";
import {
  loadYouTubeConnectionDirectory,
  type YouTubeConnectionOption,
} from "@/app/workspace/youtube/channel-directory";
import {
  uploadInChunks,
  type PendingUpload,
  type UploadTargetResult,
} from "@/app/workspace/youtube/resumable-upload";
import { apiFetch, ApiError } from "@/lib/api-client";
import { appendAccessToken } from "@/lib/auth-token-store";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import {
  choiceFilterCodec,
  textFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import type { AvailablePage } from "@/services/pageAccessService";

type ContentPlatform = "facebook" | "tiktok" | "youtube";
type PlatformFilter = "all" | ContentPlatform;
type PeriodFilter = "7" | "28" | "90" | "all";
type SortKey = "newest" | "views" | "engagement";
type PageTab = "feed" | "compose";
type ViewMode = "grid" | "table";

type UnifiedContentItem = {
  key: string;
  id: string;
  platform: ContentPlatform;
  channelId: string;
  channelName: string;
  title: string;
  thumbnail: string | null;
  url: string | null;
  publishedAt: string | null;
  publishedMs: number;
  mediaKind: "post" | "image" | "video" | "shorts";
  views: number;
  likes: number;
  comments: number;
  shares: number;
  engagements: number;
};

type FbInsightsPost = {
  id: string;
  postId: string;
  pageId: string;
  message: string | null;
  permalink: string | null;
  publishedAt: string | null;
  reach?: number | null;
  impressions?: number | null;
  views?: number | null;
  engagements?: number | null;
  reactions?: number | null;
  comments?: number | null;
  shares?: number | null;
  mediaType?: string | null;
  imageUrls?: unknown;
  videoUrl?: string | null;
  page?: { pageId: string; pageName: string; avatarUrl: string | null } | null;
};

type FbPostsApiResponse = {
  posts?: FbInsightsPost[];
  paging?: {
    page: number;
    pageSize: number;
    totalPosts: number;
    totalPages: number;
    hasNext: boolean;
  };
  summary?: {
    totalPosts: number;
    reach?: number;
    impressions?: number;
    reactions: number;
    comments: number;
    shares: number;
    engagements: number;
  };
};

function mapFbPostToUnified(post: FbInsightsPost): UnifiedContentItem {
  const imgs = Array.isArray(post.imageUrls)
    ? (post.imageUrls as unknown[]).filter((u): u is string => typeof u === "string")
    : [];
  const likes = parseNum(post.reactions);
  const comments = parseNum(post.comments);
  const shares = parseNum(post.shares);
  const engagements = parseNum(post.engagements) || likes + comments + shares;
  const views = parseNum(post.impressions) || parseNum(post.reach) || parseNum(post.views);
  const publishedAt = post.publishedAt ?? null;
  const hasImage =
    imgs.length > 0 ||
    post.mediaType === "photo" ||
    post.mediaType === "album";
  const postKey = post.postId || post.id;
  return {
    key: `facebook:${post.id || post.postId}`,
    id: postKey,
    platform: "facebook",
    channelId: post.page?.pageId ?? post.pageId,
    channelName: post.page?.pageName ?? "Facebook Page",
    title: post.message?.trim() || "(Bài viết không có nội dung chữ)",
    thumbnail: hasImage ? getFacebookPostMediaUrl(postKey, imgs[0]) : null,
    url: post.permalink ?? null,
    publishedAt,
    publishedMs: publishedAt ? Date.parse(publishedAt) || 0 : 0,
    mediaKind: post.videoUrl ? "video" : hasImage ? "image" : "post",
    views,
    likes,
    comments,
    shares,
    engagements,
  };
}

function ContentThumbnail({
  src,
  platform,
  iconClassName,
}: {
  src: string | null;
  platform: ContentPlatform;
  iconClassName: string;
}) {
  const [failed, setFailed] = useState(false);
  const [prevSrc, setPrevSrc] = useState(src);
  if (prevSrc !== src) {
    setPrevSrc(src);
    setFailed(false);
  }

  if (src && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    );
  }

  return (
    <div className="flex h-full w-full items-center justify-center">
      <PlatformIcon icon={platform} className={`${iconClassName} opacity-60`} />
    </div>
  );
}

type TikTokVideoRow = {
  id: string;
  title?: string;
  video_description?: string;
  cover_image_url?: string;
  share_url?: string;
  create_time?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  view_count?: number;
  content_type?: "VIDEO" | "PHOTO";
  account: {
    openId: string;
    displayName: string;
    username?: string;
    connectionType: "OAUTH" | "PUBLIC_CRAWL";
  };
};

type YouTubeVideoRow = {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  contentType: string;
  thumbnail: string | null;
  publishedAt: string | null;
  views: string | null;
  likes: string | null;
  comments: string | null;
};

type PublishRow = {
  key: string;
  platform: "facebook" | "youtube";
  channelName: string;
  status: "success" | "failed";
  url?: string;
  error?: string;
};

const TAB_CODEC = choiceFilterCodec<PageTab>(["feed", "compose"]);
const PLATFORM_CODEC = choiceFilterCodec<PlatformFilter>([
  "all",
  "facebook",
  "tiktok",
  "youtube",
]);
const PERIOD_CODEC = choiceFilterCodec<PeriodFilter>(["7", "28", "90", "all"]);
const SORT_CODEC = choiceFilterCodec<SortKey>([
  "newest",
  "views",
  "engagement",
]);
const VIEW_CODEC = choiceFilterCodec<ViewMode>(["grid", "table"]);

const numFmt = new Intl.NumberFormat("vi-VN");
const dateFmt = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function compactNum(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return numFmt.format(value);
}

function parseNum(value?: string | number | null): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function platformLabel(platform: ContentPlatform): string {
  if (platform === "facebook") return "Facebook";
  if (platform === "tiktok") return "TikTok";
  return "YouTube";
}

function platformPillClass(platform: ContentPlatform): string {
  if (platform === "facebook") {
    return "border-[#1877F2]/25 bg-[#1877F2]/10 text-[#1565D8] dark:border-[#1877F2]/35 dark:text-[#7FB2FF]";
  }
  if (platform === "tiktok") {
    return "border-slate-300 bg-slate-900/5 text-slate-800 dark:border-white/15 dark:bg-white/10 dark:text-slate-100";
  }
  return "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/15 dark:text-red-300";
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "—" : dateFmt.format(date);
}

function readLocalVideoDuration(file: File): Promise<{ seconds: number; width: number; height: number }> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const info = {
        seconds: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
      };
      URL.revokeObjectURL(url);
      resolve(info);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ seconds: 0, width: 0, height: 0 });
    };
    video.src = url;
  });
}

export function OmnichannelPostsDashboard() {
  const [tab, setTab] = useUrlFilterState<PageTab>("tab", "feed", TAB_CODEC);
  const [platform, setPlatform] = useUrlFilterState<PlatformFilter>(
    "platform",
    "all",
    PLATFORM_CODEC,
  );
  const [channelKey, setChannelKey] = useUrlFilterState<string>(
    "channel",
    "all",
    textFilterCodec,
  );
  const [period, setPeriod] = useUrlFilterState<PeriodFilter>(
    "period",
    "28",
    PERIOD_CODEC,
  );
  const [sort, setSort] = useUrlFilterState<SortKey>(
    "sort",
    "newest",
    SORT_CODEC,
  );
  const [view, setView] = useUrlFilterState<ViewMode>("view", "grid", VIEW_CODEC);
  const [query, setQuery] = useUrlFilterState<string>("q", "", textFilterCodec);

  const [items, setItems] = useState<UnifiedContentItem[]>([]);
  const [fbSummary, setFbSummary] = useState<FbPostsApiResponse["summary"] | null>(null);
  const [fbPage, setFbPage] = useState(1);
  const [fbHasMore, setFbHasMore] = useState(false);
  const [loadingMoreFb, setLoadingMoreFb] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);

  // Composer targets
  const [fbPages, setFbPages] = useState<AvailablePage[]>([]);
  const [ytChannels, setYtChannels] = useState<YouTubeConnectionOption[]>([]);
  const [ttAccounts, setTtAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [targetsLoading, setTargetsLoading] = useState(false);

  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string>("");
  const [ytPrivacy, setYtPrivacy] = useState<"public" | "unlisted" | "private">("public");
  const [selectedFbIds, setSelectedFbIds] = useState<Set<string>>(() => new Set());
  const [selectedYtIds, setSelectedYtIds] = useState<Set<string>>(() => new Set());
  const [publishing, setPublishing] = useState(false);
  const [publishPhase, setPublishPhase] = useState("");
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishRows, setPublishRows] = useState<PublishRow[]>([]);
  const pendingYtUpload = useRef<PendingUpload | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const buildFbPostsQuery = useCallback(
    (pageNum: number) => {
      const params = new URLSearchParams({
        page: String(pageNum),
        pageSize: "200",
        sortBy: "publishedAt",
        order: "desc",
      });
      if (period !== "all") {
        const to = new Date();
        const from = new Date(to);
        from.setDate(from.getDate() - (Number(period) - 1));
        params.set("from", from.toISOString().slice(0, 10));
        params.set("to", to.toISOString().slice(0, 10));
      }
      return `insights/posts?${params.toString()}`;
    },
    [period],
  );

  const loadFeed = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setNowMs(Date.now());
      setVisibleCount(60);
      const warnings: string[] = [];

      const [fbRes, ttRes, ytRes] = await Promise.allSettled([
        apiFetch<FbPostsApiResponse>(buildFbPostsQuery(1)),
        apiFetch<{ videos?: TikTokVideoRow[] }>("tiktok/videos"),
        apiFetch<{ videos?: YouTubeVideoRow[] }>("youtube/videos?page=1&sort=newest"),
      ]);

      const merged: UnifiedContentItem[] = [];

      if (fbRes.status === "fulfilled") {
        setFbSummary(fbRes.value.summary ?? null);
        setFbPage(fbRes.value.paging?.page ?? 1);
        setFbHasMore(Boolean(fbRes.value.paging?.hasNext));
        for (const post of fbRes.value.posts ?? []) {
          merged.push(mapFbPostToUnified(post));
        }
      } else {
        setFbSummary(null);
        setFbHasMore(false);
        warnings.push("Không tải được danh sách bài viết Facebook.");
      }

    if (ttRes.status === "fulfilled") {
      for (const video of ttRes.value.videos ?? []) {
        const likes = parseNum(video.like_count);
        const comments = parseNum(video.comment_count);
        const shares = parseNum(video.share_count);
        const views = parseNum(video.view_count);
        const publishedMs = video.create_time ? video.create_time * 1000 : 0;
        const publishedAt = publishedMs ? new Date(publishedMs).toISOString() : null;
        const artworkUrl =
          video.account?.openId && video.id
            ? appendAccessToken(
                `/api/tiktok/accounts/${encodeURIComponent(video.account.openId)}/videos/${encodeURIComponent(video.id)}/artwork`,
              )
            : video.cover_image_url ?? null;
        merged.push({
          key: `tiktok:${video.account?.openId ?? ""}:${video.id}`,
          id: video.id,
          platform: "tiktok",
          channelId: video.account?.openId ?? "tiktok",
          channelName: video.account?.displayName || video.account?.username || "TikTok",
          title: video.title?.trim() || video.video_description?.trim() || "(Video TikTok)",
          thumbnail: artworkUrl,
          url: video.share_url ?? null,
          publishedAt,
          publishedMs,
          mediaKind: video.content_type === "PHOTO" ? "image" : "video",
          views,
          likes,
          comments,
          shares,
          engagements: likes + comments + shares,
        });
      }
    } else {
      warnings.push("Không tải được danh sách video TikTok.");
    }

    if (ytRes.status === "fulfilled") {
      for (const video of ytRes.value.videos ?? []) {
        const likes = parseNum(video.likes);
        const comments = parseNum(video.comments);
        const views = parseNum(video.views);
        const publishedAt = video.publishedAt ?? null;
        merged.push({
          key: `youtube:${video.id}`,
          id: video.id,
          platform: "youtube",
          channelId: video.channelId,
          channelName: video.channelTitle || "YouTube",
          title: video.title?.trim() || "(Video YouTube)",
          thumbnail: video.thumbnail ?? null,
          url: `https://www.youtube.com/watch?v=${encodeURIComponent(video.id)}`,
          publishedAt,
          publishedMs: publishedAt ? Date.parse(publishedAt) || 0 : 0,
          mediaKind: video.contentType?.toLowerCase() === "shorts" ? "shorts" : "video",
          views,
          likes,
          comments,
          shares: 0,
          engagements: likes + comments,
        });
      }
    } else {
      warnings.push("Không tải được danh sách video YouTube.");
    }

    setItems(merged);
    setLoadWarnings(warnings);
    setLoading(false);
    setRefreshing(false);
  }, [buildFbPostsQuery]);

  const loadMoreContent = useCallback(async () => {
    const nextVisible = visibleCount + 60;
    setVisibleCount(nextVisible);
    const loadedFb = items.filter((item) => item.platform === "facebook").length;
    if (
      (platform === "all" || platform === "facebook") &&
      fbHasMore &&
      !loadingMoreFb &&
      nextVisible >= loadedFb - 40
    ) {
      setLoadingMoreFb(true);
      try {
        const nextPage = fbPage + 1;
        const res = await apiFetch<FbPostsApiResponse>(buildFbPostsQuery(nextPage));
        const nextFbItems = (res.posts ?? []).map(mapFbPostToUnified);
        setItems((prev) => {
          const seen = new Set(prev.map((i) => i.key));
          const unique = nextFbItems.filter((i) => !seen.has(i.key));
          return [...prev, ...unique];
        });
        setFbPage(res.paging?.page ?? nextPage);
        setFbHasMore(Boolean(res.paging?.hasNext));
      } catch {
        // Keep already-loaded items intact if pagination fetch fails.
      } finally {
        setLoadingMoreFb(false);
      }
    }
  }, [buildFbPostsQuery, fbHasMore, fbPage, items, loadingMoreFb, platform, visibleCount]);

  const loadComposerTargets = useCallback(async () => {
    setTargetsLoading(true);
    const [fbRes, ytRes, ttRes] = await Promise.allSettled([
      apiFetch<AvailablePage[] | { pages?: AvailablePage[] }>("facebook/available-pages"),
      loadYouTubeConnectionDirectory(),
      apiFetch<AccountsResponse>("tiktok/accounts"),
    ]);

    if (fbRes.status === "fulfilled") {
      const list = Array.isArray(fbRes.value)
        ? fbRes.value
        : (fbRes.value.pages ?? []);
      setFbPages(list);
    }
    if (ytRes.status === "fulfilled") {
      setYtChannels(ytRes.value);
    }
    if (ttRes.status === "fulfilled") {
      setTtAccounts(ttRes.value.accounts ?? []);
    }
    setTargetsLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch after mount
    void loadFeed(false);
  }, [loadFeed]);

  useEffect(() => {
    if (tab !== "compose") return;
    if (fbPages.length > 0 || ytChannels.length > 0 || ttAccounts.length > 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lazy-load composer targets when switching to compose tab
    void loadComposerTargets();
  }, [fbPages.length, loadComposerTargets, tab, ttAccounts.length, ytChannels.length]);

  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);

  const channelOptions = useMemo(() => {
    const map = new Map<string, { key: string; platform: ContentPlatform; name: string }>();
    for (const item of items) {
      if (platform !== "all" && item.platform !== platform) continue;
      const key = `${item.platform}:${item.channelId}`;
      if (!map.has(key)) {
        map.set(key, { key, platform: item.platform, name: item.channelName });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [items, platform]);

  const filteredItems = useMemo(() => {
    const cutoff =
      period === "all" ? 0 : nowMs - Number(period) * 24 * 60 * 60 * 1000;
    const needle = query.trim().toLocaleLowerCase("vi");
    const rows = items.filter((item) => {
      if (platform !== "all" && item.platform !== platform) return false;
      if (channelKey !== "all" && `${item.platform}:${item.channelId}` !== channelKey) {
        return false;
      }
      if (cutoff > 0 && item.publishedMs > 0 && item.publishedMs < cutoff) {
        return false;
      }
      if (needle) {
        const hay = `${item.title} ${item.channelName}`.toLocaleLowerCase("vi");
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    return [...rows].sort((a, b) => {
      if (sort === "views") return b.views - a.views || b.publishedMs - a.publishedMs;
      if (sort === "engagement") return b.engagements - a.engagements || b.publishedMs - a.publishedMs;
      return b.publishedMs - a.publishedMs;
    });
  }, [channelKey, items, nowMs, period, platform, query, sort]);

  const kpis = useMemo(() => {
    const useServerFbSummary =
      Boolean(fbSummary) &&
      channelKey === "all" &&
      !query.trim() &&
      (platform === "all" || platform === "facebook");

    let count = 0;
    let totalViews = 0;
    let totalEngagements = 0;
    const byPlatform: Record<ContentPlatform, number> = {
      facebook: 0,
      tiktok: 0,
      youtube: 0,
    };

    if (useServerFbSummary && fbSummary) {
      const fbViews = Math.max(fbSummary.impressions ?? 0, fbSummary.reach ?? 0);
      const fbEng =
        fbSummary.engagements ||
        fbSummary.reactions + fbSummary.comments + fbSummary.shares;
      count += fbSummary.totalPosts;
      totalViews += fbViews;
      totalEngagements += fbEng;
      byPlatform.facebook += fbEng || fbViews || fbSummary.totalPosts;
    }

    for (const item of filteredItems) {
      if (useServerFbSummary && item.platform === "facebook") continue;
      count += 1;
      totalViews += item.views;
      totalEngagements += item.engagements;
      byPlatform[item.platform] += item.engagements || item.views || 1;
    }

    const topPlatform = (Object.entries(byPlatform) as [ContentPlatform, number][])
      .sort((a, b) => b[1] - a[1])[0];
    return {
      count,
      totalViews,
      totalEngagements,
      engagementRate:
        totalViews > 0 ? ((totalEngagements / totalViews) * 100).toFixed(2) : "0",
      topPlatform: topPlatform && topPlatform[1] > 0 ? platformLabel(topPlatform[0]) : "—",
    };
  }, [channelKey, fbSummary, filteredItems, platform, query]);

  const isVideoFile = Boolean(file && file.type.startsWith("video/"));
  const postableFbPages = useMemo(
    () =>
      fbPages.filter(
        (p) =>
          p.permissionStatus === "APPROVED" && p.credentialStatus === "AVAILABLE",
      ),
    [fbPages],
  );
  const tiktokOAuthCount = useMemo(
    () => ttAccounts.filter((a) => a.connectionType === "OAUTH").length,
    [ttAccounts],
  );

  const handlePickFile = (next: File | null) => {
    if (filePreview) URL.revokeObjectURL(filePreview);
    setFile(next);
    setPublishError(null);
    if (!next) {
      setFilePreview("");
      setSelectedYtIds(new Set());
      return;
    }
    setFilePreview(URL.createObjectURL(next));
    if (!next.type.startsWith("video/")) {
      setSelectedYtIds(new Set());
    } else if (!title.trim()) {
      setTitle(next.name.replace(/\.[^.]+$/, "").slice(0, 100));
    }
  };

  const canPublish =
    !publishing &&
    (selectedFbIds.size > 0 || (isVideoFile && selectedYtIds.size > 0)) &&
    (Boolean(caption.trim()) || Boolean(title.trim()) || Boolean(file));

  const handlePublish = async () => {
    if (!canPublish) return;
    if (selectedYtIds.size > 0 && (!file || !isVideoFile)) {
      setPublishError("Đăng lên YouTube yêu cầu chọn tệp video.");
      return;
    }
    if (selectedYtIds.size > 0 && !title.trim() && !caption.trim()) {
      setPublishError("Vui lòng nhập tiêu đề hoặc nội dung cho video YouTube.");
      return;
    }

    setPublishing(true);
    setPublishError(null);
    setPublishRows([]);
    const results: PublishRow[] = [];

    const combinedText = [title.trim(), caption.trim()].filter(Boolean).join("\n\n");

    // 1. Facebook Pages bulk post
    if (selectedFbIds.size > 0) {
      setPublishPhase(`Đang đăng lên ${selectedFbIds.size} Fanpage Facebook…`);
      const pageMap = new Map(fbPages.map((p) => [p.internalPageId, p]));
      try {
        const form = new FormData();
        form.set("pageIds", [...selectedFbIds].join(","));
        if (combinedText) form.set("message", combinedText);
        if (file) form.set("file", file);
        const res = await apiFetch<{
          succeeded: { pageId: string; postId: string }[];
          failed: { pageId: string; error: string }[];
        }>("facebook/pages/posts/bulk", { method: "POST", body: form });

        for (const ok of res.succeeded ?? []) {
          const pg = pageMap.get(ok.pageId);
          results.push({
            key: `fb:${ok.pageId}`,
            platform: "facebook",
            channelName: pg?.name ?? ok.pageId,
            status: "success",
            url: `https://www.facebook.com/${ok.postId}`,
          });
        }
        for (const fail of res.failed ?? []) {
          const pg = pageMap.get(fail.pageId);
          results.push({
            key: `fb:${fail.pageId}`,
            platform: "facebook",
            channelName: pg?.name ?? fail.pageId,
            status: "failed",
            error: fail.error,
          });
        }
      } catch (caught) {
        const message =
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : "Đăng lên Facebook thất bại.";
        for (const id of selectedFbIds) {
          const pg = pageMap.get(id);
          results.push({
            key: `fb:${id}`,
            platform: "facebook",
            channelName: pg?.name ?? id,
            status: "failed",
            error: message,
          });
        }
      }
      setPublishRows([...results]);
    }

    // 2. YouTube channels resumable upload
    if (selectedYtIds.size > 0 && file && isVideoFile) {
      setPublishPhase(`Đang tải video lên ${selectedYtIds.size} kênh YouTube…`);
      const ytIds = [...selectedYtIds];
      const ytMap = new Map(ytChannels.map((c) => [c.channelId, c]));
      const meta = await readLocalVideoDuration(file);
      const uploadKind: "shorts" | "video" =
        meta.seconds > 0 && meta.seconds <= 180 && meta.height >= meta.width
          ? "shorts"
          : "video";
      const ytTitle = (title.trim() || caption.trim()).slice(0, 100);
      const ytResults: UploadTargetResult[] = [];
      try {
        await uploadInChunks(
          file,
          ytIds[0],
          {
            title: ytTitle,
            description: caption.trim(),
            privacyStatus: ytPrivacy,
            madeForKids: "false",
            uploadKind,
          },
          pendingYtUpload,
          (percent, label) => {
            setPublishPhase(`YouTube (${percent}%): ${label}`);
          },
          ytIds,
          (targets) => {
            ytResults.splice(0, ytResults.length, ...targets);
          },
        );
        if (ytResults.length > 0) {
          for (const item of ytResults) {
            const ch = ytMap.get(item.channelId);
            results.push({
              key: `yt:${item.channelId}`,
              platform: "youtube",
              channelName: ch?.title ?? item.channelId,
              status: item.state === "completed" ? "success" : "failed",
              url: item.result?.url,
              error: item.error ?? undefined,
            });
          }
        } else {
          for (const id of ytIds) {
            results.push({
              key: `yt:${id}`,
              platform: "youtube",
              channelName: ytMap.get(id)?.title ?? id,
              status: "success",
            });
          }
        }
      } catch (caught) {
        const message =
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : "Tải video lên YouTube thất bại.";
        for (const id of ytIds) {
          results.push({
            key: `yt:${id}`,
            platform: "youtube",
            channelName: ytMap.get(id)?.title ?? id,
            status: "failed",
            error: message,
          });
        }
      }
      setPublishRows([...results]);
    }

    setPublishPhase("");
    setPublishing(false);
    if (results.length > 0 && results.every((r) => r.status === "success")) {
      setTitle("");
      setCaption("");
      handlePickFile(null);
      setSelectedFbIds(new Set());
      setSelectedYtIds(new Set());
      if (fileInputRef.current) fileInputRef.current.value = "";
      void loadFeed(true);
    }
  };

  return (
    <DashboardShell
      platform="omnichannel"
      activeItem="omnichannel-posts"
      activeSubItem={tab === "compose" ? "omnichannel-compose" : "omnichannel-feed"}
      searchValue=""
      onSearchChange={() => undefined}
      showSearch={false}
      mobileTitle="Bài viết đa kênh"
    >
      <main id="main-content" className="mx-auto flex w-full max-w-[1600px] flex-col gap-5 px-4 py-5 sm:px-6">
        {/* Header */}
        <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <nav aria-label="Breadcrumb" className="mb-1.5 flex items-center gap-1.5 text-[12px] font-medium text-app-ink-muted">
              <Link href="/platforms" className="inline-flex min-h-[26px] items-center hover:text-app-ink">Martech100</Link>
              <span aria-hidden="true">›</span>
              <span>All Channels</span>
              <span aria-hidden="true">›</span>
              <span className="font-semibold text-app-ink">{tab === "compose" ? "Đăng đa kênh" : "Bài viết đa kênh"}</span>
            </nav>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className={`text-2xl font-bold tracking-tight sm:text-3xl ${inboxUi.textPrimary}`}>
                Bài viết đa kênh
              </h1>
              <span
                className={`inline-flex h-8 items-center gap-2 rounded-full border border-[#E3E9F3] bg-white pl-1.5 pr-3 text-xs font-semibold dark:border-[rgba(120,160,220,0.16)] dark:bg-[#0F1B2E] ${inboxUi.textPrimary}`}
              >
                <PlatformIcon icon="channels" className="h-4 w-4 text-[#1877F2] dark:text-[#60A5FA]" />
                All Channels
              </span>
            </div>
            <p className={`mt-1 text-sm ${inboxUi.textSecondary}`}>
              Quản lý toàn bộ bài viết &amp; video từ Facebook, TikTok, YouTube và đăng nội dung đa kênh tập trung.
            </p>
          </div>
          {tab === "feed" && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadFeed(true)}
                disabled={refreshing || loading}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DCE4F0] bg-white px-3 text-xs font-semibold transition hover:bg-[#F3F7FD] disabled:opacity-50 dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33] dark:hover:bg-white/[0.06] ${inboxUi.textPrimary}`}
              >
                <LuRefreshCw className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`} />
                Làm mới
              </button>
            </div>
          )}
        </header>

        {/* Tabs (mobile/tablet only; desktop uses sidebar submenu) */}
        <div className={`flex items-center gap-1 border-b lg:hidden ${inboxUi.divider}`}>
          {(
            [
              { id: "feed", label: "Quản lý bài viết & video" },
              { id: "compose", label: "Đăng đa kênh" },
            ] as const
          ).map((entry) => {
            const active = tab === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTab(entry.id)}
                className={`relative px-4 py-2.5 text-sm font-semibold transition ${
                  active
                    ? "text-[#1877F2] dark:text-[#60A5FA]"
                    : `${inboxUi.textSecondary} hover:text-[#17243D] dark:hover:text-white`
                }`}
              >
                {entry.label}
                {active && (
                  <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[#1877F2] dark:bg-[#60A5FA]" />
                )}
              </button>
            );
          })}
        </div>

        {loadWarnings.length > 0 && tab === "feed" && (
          <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
            <AlertIcon className="h-4 w-4 shrink-0" />
            <span>{loadWarnings.join(" ")}</span>
          </div>
        )}

        {tab === "feed" ? (
          <>
            {/* KPI strip */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                {
                  label: "Tổng bài viết & video",
                  value: numFmt.format(kpis.count),
                  sub: "Facebook · TikTok · YouTube",
                  icon: <LuFilm className="h-4 w-4 text-[#1877F2]" />,
                },
                {
                  label: "Tổng lượt xem / tiếp cận",
                  value: compactNum(kpis.totalViews),
                  sub: `${numFmt.format(kpis.totalViews)} lượt`,
                  icon: <LuEye className="h-4 w-4 text-violet-500" />,
                },
                {
                  label: "Tổng tương tác",
                  value: compactNum(kpis.totalEngagements),
                  sub: `Tỷ lệ ${kpis.engagementRate}%`,
                  icon: <LuHeart className="h-4 w-4 text-rose-500" />,
                },
                {
                  label: "Kênh hiệu quả nhất",
                  value: kpis.topPlatform,
                  sub: "Theo tương tác trong bộ lọc",
                  icon: <LuFlame className="h-4 w-4 text-amber-500" />,
                },
              ].map((card) => (
                <div key={card.label} className={`${inboxUi.panel} p-4`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-xs font-medium ${inboxUi.textSecondary}`}>
                      {card.label}
                    </span>
                    <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${inboxUi.inset}`}>
                      {card.icon}
                    </span>
                  </div>
                  <p className={`mt-2 text-2xl font-bold tabular-nums ${inboxUi.textPrimary}`}>
                    {loading ? "…" : card.value}
                  </p>
                  <p className={`mt-0.5 text-xs ${inboxUi.textMuted}`}>{card.sub}</p>
                </div>
              ))}
            </div>

            {/* Filter toolbar */}
            <div className={`${inboxUi.panel} flex flex-wrap items-center gap-2 p-3`}>
              <div className={`inline-flex h-9 shrink-0 items-center rounded-xl p-0.5 ${inboxUi.inset}`}>
                {(
                  [
                    { id: "all", label: "Tất cả", icon: null },
                    { id: "facebook", label: "Facebook", icon: "facebook" as const },
                    { id: "tiktok", label: "TikTok", icon: "tiktok" as const },
                    { id: "youtube", label: "YouTube", icon: "youtube" as const },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setPlatform(opt.id);
                      setChannelKey("all");
                    }}
                    className={`inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition ${
                      platform === opt.id
                        ? "bg-white text-[#17243D] shadow-sm dark:bg-[#1877F2]/20 dark:text-white"
                        : `${inboxUi.textSecondary} hover:text-[#17243D] dark:hover:text-white`
                    }`}
                  >
                    {opt.icon && <PlatformIcon icon={opt.icon} className="h-3.5 w-3.5" />}
                    {opt.label}
                  </button>
                ))}
              </div>

              <select
                value={channelKey}
                onChange={(e) => setChannelKey(e.target.value)}
                aria-label="Lọc theo kênh"
                className={`h-9 max-w-[144px] shrink-0 rounded-xl border px-2 text-[12px] font-medium ${inboxUi.inset} ${inboxUi.textPrimary}`}
              >
                <option value="all">Tất cả kênh ({channelOptions.length})</option>
                {channelOptions.map((c) => (
                  <option key={c.key} value={c.key}>
                    [{platformLabel(c.platform)}] {c.name}
                  </option>
                ))}
              </select>

              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value as PeriodFilter)}
                aria-label="Khoảng thời gian"
                className={`h-9 shrink-0 rounded-xl border px-2 text-[12px] font-medium ${inboxUi.inset} ${inboxUi.textPrimary}`}
              >
                <option value="7">7 ngày</option>
                <option value="28">28 ngày</option>
                <option value="90">90 ngày</option>
                <option value="all">Tất cả</option>
              </select>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
                aria-label="Sắp xếp"
                className={`h-9 shrink-0 rounded-xl border px-2 text-[12px] font-medium ${inboxUi.inset} ${inboxUi.textPrimary}`}
              >
                <option value="newest">Mới nhất</option>
                <option value="views">Lượt xem</option>
                <option value="engagement">Tương tác</option>
              </select>

              <div className="relative min-w-[120px] flex-1">
                <LuSearch className={`pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 ${inboxUi.textMuted}`} />
                <input
                  aria-label="Tìm bài viết"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm bài viết..."
                  className={`h-9 w-full rounded-xl border pl-8 pr-2.5 text-[12px] ${inboxUi.inset} ${inboxUi.textPrimary}`}
                />
              </div>

              <div className={`inline-flex h-9 shrink-0 items-center rounded-xl p-0.5 ${inboxUi.inset}`}>
                <button
                  type="button"
                  onClick={() => setView("grid")}
                  aria-label="Hiển thị dạng lưới"
                  aria-pressed={view === "grid"}
                  title="Dạng lưới"
                  className={`flex h-full w-8 items-center justify-center rounded-lg ${
                    view === "grid"
                      ? "bg-white text-[#1877F2] shadow-sm dark:bg-[#1877F2]/20"
                      : inboxUi.textMuted
                  }`}
                >
                  <LuLayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setView("table")}
                  aria-label="Hiển thị dạng bảng"
                  aria-pressed={view === "table"}
                  title="Dạng bảng"
                  className={`flex h-full w-8 items-center justify-center rounded-lg ${
                    view === "table"
                      ? "bg-white text-[#1877F2] shadow-sm dark:bg-[#1877F2]/20"
                      : inboxUi.textMuted
                  }`}
                >
                  <LuList className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Content list */}
            {loading ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <div key={idx} className={`${inboxUi.panel} h-64 animate-pulse p-4`} />
                ))}
              </div>
            ) : filteredItems.length === 0 ? (
              <div className={`${inboxUi.panel} flex flex-col items-center justify-center gap-3 px-6 py-16 text-center`}>
                <LuFilm className={`h-8 w-8 ${inboxUi.textMuted}`} />
                <p className={`text-sm font-semibold ${inboxUi.textPrimary}`}>
                  Không có bài viết hoặc video nào khớp bộ lọc
                </p>
                <p className={`max-w-md text-xs ${inboxUi.textMuted}`}>
                  Thử đổi khoảng thời gian sang &ldquo;Tất cả&rdquo;, kết nối thêm kênh hoặc tạo bài viết mới.
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                  <Link
                    href="/platforms/connections?platform=all"
                    className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold ${inboxUi.primaryButton}`}
                  >
                    Kết nối kênh →
                  </Link>
                  <button
                    type="button"
                    onClick={() => setTab("compose")}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#DCE4F0] bg-white px-4 text-xs font-semibold transition hover:bg-[#F3F7FD] dark:border-[rgba(120,160,220,0.2)] dark:bg-[#0F1D33] ${inboxUi.textPrimary}`}
                  >
                    Đăng đa kênh
                  </button>
                </div>
              </div>
            ) : view === "grid" ? (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {filteredItems.slice(0, visibleCount).map((item) => (
                    <article
                      key={item.key}
                      className={`${inboxUi.panel} flex flex-col overflow-hidden transition hover:border-[#1877F2]/40`}
                    >
                      <div className="relative aspect-video w-full bg-slate-100 dark:bg-[#0D1A30]">
                        <ContentThumbnail
                          src={item.thumbnail}
                          platform={item.platform}
                          iconClassName="h-8 w-8"
                        />
                        <span
                          className={`absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold backdrop-blur-sm ${platformPillClass(item.platform)}`}
                        >
                          <PlatformIcon icon={item.platform} className="h-3 w-3" />
                          {platformLabel(item.platform)}
                        </span>
                      </div>
                      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
                        <p className={`line-clamp-2 text-[13px] font-semibold leading-5 ${inboxUi.textPrimary}`}>
                          {item.title}
                        </p>
                        <div className={`flex items-center justify-between text-[11.5px] ${inboxUi.textMuted}`}>
                          <span className="truncate">{item.channelName}</span>
                          <span className="shrink-0">{formatDate(item.publishedAt)}</span>
                        </div>
                        <div className={`mt-auto flex items-center justify-between border-t pt-2.5 text-xs ${inboxUi.divider} ${inboxUi.textSecondary}`}>
                          <div className="flex items-center gap-3 tabular-nums">
                            <span className="inline-flex items-center gap-1" title="Lượt xem / Tiếp cận">
                              <LuEye className="h-3.5 w-3.5" />
                              {compactNum(item.views)}
                            </span>
                            <span className="inline-flex items-center gap-1" title="Thích / Cảm xúc">
                              <LuHeart className="h-3.5 w-3.5" />
                              {compactNum(item.likes)}
                            </span>
                            <span className="inline-flex items-center gap-1" title="Bình luận">
                              <LuMessageCircle className="h-3.5 w-3.5" />
                              {compactNum(item.comments)}
                            </span>
                          </div>
                          {item.url && (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[#1877F2] hover:underline dark:text-[#60A5FA]"
                            >
                              Mở
                              <LuExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
                {(filteredItems.length > visibleCount ||
                  ((platform === "all" || platform === "facebook") && fbHasMore)) && (
                  <div className="flex items-center justify-center gap-3 pt-1">
                    <span className={`text-xs ${inboxUi.textMuted}`}>
                      Đang hiển thị {numFmt.format(Math.min(visibleCount, filteredItems.length))} /{" "}
                      {numFmt.format(Math.max(filteredItems.length, kpis.count))} bài viết &amp; video
                    </span>
                    <button
                      type="button"
                      disabled={loadingMoreFb}
                      onClick={() => void loadMoreContent()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE4F0] bg-white px-4 py-2 text-xs font-semibold text-[#1877F2] transition hover:bg-[#F5F8FD] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-[#60A5FA] dark:hover:bg-slate-800"
                    >
                      {loadingMoreFb ? "Đang tải thêm..." : "Tải thêm bài viết"}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className={`${inboxUi.panel} overflow-x-auto`}>
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className={`border-b text-[11px] uppercase tracking-wide ${inboxUi.divider} ${inboxUi.textMuted}`}>
                      <tr>
                        <th className="px-4 py-3">Nội dung</th>
                        <th className="px-3 py-3">Nền tảng</th>
                        <th className="px-3 py-3">Kênh / Page</th>
                        <th className="px-3 py-3">Ngày đăng</th>
                        <th className="px-3 py-3 text-right">Xem / Tiếp cận</th>
                        <th className="px-3 py-3 text-right">Thích</th>
                        <th className="px-3 py-3 text-right">Bình luận</th>
                        <th className="px-3 py-3 text-right">Chia sẻ</th>
                        <th className="px-4 py-3 text-right">Liên kết</th>
                      </tr>
                    </thead>
                    <tbody className={`divide-y ${inboxUi.divider}`}>
                      {filteredItems.slice(0, visibleCount).map((item) => (
                        <tr key={item.key} className="hover:bg-[#F5F8FD]/70 dark:hover:bg-white/[0.03]">
                          <td className="max-w-[320px] px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="h-9 w-14 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                                <ContentThumbnail
                                  src={item.thumbnail}
                                  platform={item.platform}
                                  iconClassName="h-4 w-4"
                                />
                              </div>
                              <span className={`line-clamp-2 font-medium ${inboxUi.textPrimary}`}>
                                {item.title}
                              </span>
                            </div>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${platformPillClass(item.platform)}`}>
                              <PlatformIcon icon={item.platform} className="h-3 w-3" />
                              {platformLabel(item.platform)}
                            </span>
                          </td>
                          <td className={`max-w-[160px] truncate px-3 py-3 ${inboxUi.textSecondary}`}>
                            {item.channelName}
                          </td>
                          <td className={`whitespace-nowrap px-3 py-3 ${inboxUi.textMuted}`}>
                            {formatDate(item.publishedAt)}
                          </td>
                          <td className={`px-3 py-3 text-right font-semibold tabular-nums ${inboxUi.textPrimary}`}>
                            {numFmt.format(item.views)}
                          </td>
                          <td className={`px-3 py-3 text-right tabular-nums ${inboxUi.textSecondary}`}>
                            {numFmt.format(item.likes)}
                          </td>
                          <td className={`px-3 py-3 text-right tabular-nums ${inboxUi.textSecondary}`}>
                            {numFmt.format(item.comments)}
                          </td>
                          <td className={`px-3 py-3 text-right tabular-nums ${inboxUi.textSecondary}`}>
                            <span className="inline-flex items-center gap-1">
                              <LuShare2 className="h-3 w-3 opacity-60" />
                              {numFmt.format(item.shares)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {item.url ? (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-[#1877F2] hover:underline dark:text-[#60A5FA]"
                              >
                                Mở <LuExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {(filteredItems.length > visibleCount ||
                  ((platform === "all" || platform === "facebook") && fbHasMore)) && (
                  <div className="flex items-center justify-center gap-3 pt-1">
                    <span className={`text-xs ${inboxUi.textMuted}`}>
                      Đang hiển thị {numFmt.format(Math.min(visibleCount, filteredItems.length))} /{" "}
                      {numFmt.format(Math.max(filteredItems.length, kpis.count))} bài viết &amp; video
                    </span>
                    <button
                      type="button"
                      disabled={loadingMoreFb}
                      onClick={() => void loadMoreContent()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE4F0] bg-white px-4 py-2 text-xs font-semibold text-[#1877F2] transition hover:bg-[#F5F8FD] disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-[#60A5FA] dark:hover:bg-slate-800"
                    >
                      {loadingMoreFb ? "Đang tải thêm..." : "Tải thêm bài viết"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          /* Cross-platform composer */
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left: Content & Media */}
            <section className={`${inboxUi.panel} flex flex-col gap-4 p-5 lg:col-span-7`}>
              <div>
                <h2 className={`text-base font-bold ${inboxUi.textPrimary}`}>
                  Soạn nội dung đăng đa kênh
                </h2>
                <p className={`mt-0.5 text-xs ${inboxUi.textMuted}`}>
                  Nhập 1 lần để đăng song song lên nhiều Fanpage Facebook và kênh YouTube (khi đính kèm video).
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="omni-compose-title" className={`block text-xs font-semibold ${inboxUi.textSecondary}`}>
                  Tiêu đề (dùng làm tiêu đề YouTube &amp; dòng mở đầu Facebook)
                </label>
                <input
                  id="omni-compose-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={100}
                  placeholder="Ví dụ: Giới thiệu sản phẩm mới hoặc chia sẻ mẹo hữu ích..."
                  className={`h-10 w-full rounded-xl border px-3.5 text-sm ${inboxUi.inset} ${inboxUi.textPrimary}`}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="omni-compose-caption" className={`block text-xs font-semibold ${inboxUi.textSecondary}`}>
                  Nội dung / Mô tả bài viết
                </label>
                <textarea
                  id="omni-compose-caption"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={5}
                  placeholder="Nhập nội dung bài đăng, hashtag, kêu gọi hành động..."
                  className={`w-full rounded-xl border p-3.5 text-sm ${inboxUi.inset} ${inboxUi.textPrimary}`}
                />
              </div>

              <div className="space-y-2">
                <label className={`block text-xs font-semibold ${inboxUi.textSecondary}`}>
                  Ảnh hoặc Video đính kèm
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,video/*"
                  className="hidden"
                  onChange={(e) => handlePickFile(e.target.files?.[0] ?? null)}
                />
                {!file ? (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#CBD7EA] px-4 py-8 text-center transition hover:border-[#1877F2] dark:border-slate-700 dark:hover:border-[#60A5FA]`}
                  >
                    <LuUpload className="h-6 w-6 text-[#1877F2]" />
                    <span className={`text-sm font-semibold ${inboxUi.textPrimary}`}>
                      Chọn tệp ảnh hoặc video từ máy tính
                    </span>
                    <span className={`text-xs ${inboxUi.textMuted}`}>
                      Ảnh (JPG/PNG/WebP) đăng Facebook · Video (MP4/MOV) đăng được cả Facebook &amp; YouTube
                    </span>
                  </button>
                ) : (
                  <div className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${inboxUi.inset}`}>
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1877F2]/10 text-[#1877F2]">
                        {isVideoFile ? <LuFilm className="h-5 w-5" /> : <LuImage className="h-5 w-5" />}
                      </span>
                      <div className="min-w-0">
                        <p className={`truncate text-sm font-semibold ${inboxUi.textPrimary}`}>
                          {file.name}
                        </p>
                        <p className={`text-xs ${inboxUi.textMuted}`}>
                          {(file.size / (1024 * 1024)).toFixed(2)} MB · {isVideoFile ? "Video" : "Hình ảnh"}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handlePickFile(null);
                        if (fileInputRef.current) fileInputRef.current.value = "";
                      }}
                      className={`flex h-8 w-8 items-center justify-center rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 ${inboxUi.textSecondary}`}
                    >
                      <LuX className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {isVideoFile && selectedYtIds.size > 0 && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200/70 bg-red-50/50 p-3 dark:border-red-500/20 dark:bg-red-500/10">
                  <span className={`text-xs font-semibold ${inboxUi.textPrimary}`}>
                    Chế độ hiển thị YouTube:
                  </span>
                  {(
                    [
                      { id: "public", label: "Công khai" },
                      { id: "unlisted", label: "Không công khai" },
                      { id: "private", label: "Riêng tư" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setYtPrivacy(opt.id)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        ytPrivacy === opt.id
                          ? "bg-red-600 text-white"
                          : "bg-white text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {publishError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
                  <AlertIcon className="h-4 w-4 shrink-0" />
                  <span>{publishError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className={`text-xs ${inboxUi.textMuted}`}>
                  Đã chọn: <strong>{selectedFbIds.size}</strong> Fanpage FB ·{" "}
                  <strong>{selectedYtIds.size}</strong> kênh YouTube
                </span>
                <button
                  type="button"
                  disabled={!canPublish}
                  onClick={() => void handlePublish()}
                  className={`inline-flex h-10 items-center gap-2 rounded-xl px-5 text-sm font-semibold ${inboxUi.primaryButton}`}
                >
                  {publishing ? (
                    <LuRefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <LuSend className="h-4 w-4" />
                  )}
                  {publishing ? publishPhase || "Đang đăng…" : "Đăng ngay"}
                </button>
              </div>

              {publishRows.length > 0 && (
                <div className={`space-y-2 rounded-xl border p-3.5 ${inboxUi.inset}`}>
                  <p className={`text-xs font-bold ${inboxUi.textPrimary}`}>
                    Kết quả đăng ({publishRows.filter((r) => r.status === "success").length}/{publishRows.length} thành công)
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {publishRows.map((row) => (
                      <li key={row.key} className="flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2">
                          <PlatformIcon icon={row.platform} className="h-3.5 w-3.5 shrink-0" />
                          <span className={`truncate font-medium ${inboxUi.textPrimary}`}>
                            {row.channelName}
                          </span>
                        </span>
                        {row.status === "success" ? (
                          <span className="inline-flex shrink-0 items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                            <LuCheck className="h-3.5 w-3.5" />
                            Thành công
                            {row.url && (
                              <a
                                href={row.url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-[#1877F2] hover:underline"
                              >
                                <LuExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </span>
                        ) : (
                          <span className="truncate text-rose-600 dark:text-rose-400">
                            {row.error || "Thất bại"}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {/* Right: Destination pickers */}
            <aside className="flex flex-col gap-4 lg:col-span-5">
              {/* Facebook Pages */}
              <div className={`${inboxUi.panel} p-4`}>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <PlatformIcon icon="facebook" className="h-4 w-4" />
                    <h3 className={`text-sm font-bold ${inboxUi.textPrimary}`}>
                      Fanpage Facebook ({postableFbPages.length})
                    </h3>
                  </div>
                  {postableFbPages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedFbIds.size === postableFbPages.length) {
                          setSelectedFbIds(new Set());
                        } else {
                          setSelectedFbIds(
                            new Set(postableFbPages.map((p) => p.internalPageId)),
                          );
                        }
                      }}
                      className="text-xs font-semibold text-[#1877F2] hover:underline dark:text-[#60A5FA]"
                    >
                      {selectedFbIds.size === postableFbPages.length ? "Bỏ chọn" : "Chọn tất cả"}
                    </button>
                  )}
                </div>
                {targetsLoading ? (
                  <p className={`text-xs ${inboxUi.textMuted}`}>Đang tải danh sách Fanpage…</p>
                ) : postableFbPages.length === 0 ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className={`text-xs ${inboxUi.textMuted}`}>
                      Chưa có Fanpage nào sẵn sàng đăng bài.
                    </p>
                    <Link
                      href="/platforms/connections?platform=facebook&manage=facebook"
                      className="text-xs font-semibold text-app-primary-ink hover:underline"
                    >
                      Kết nối kênh Facebook →
                    </Link>
                  </div>
                ) : (
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {postableFbPages.map((page) => {
                      const checked = selectedFbIds.has(page.internalPageId);
                      return (
                        <label
                          key={page.internalPageId}
                          className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs transition ${
                            checked
                              ? "border-[#1877F2]/50 bg-[#1877F2]/[0.06] dark:bg-[#1877F2]/15"
                              : `border-transparent ${inboxUi.inset}`
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={publishing}
                            onChange={(e) => {
                              setSelectedFbIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(page.internalPageId);
                                else next.delete(page.internalPageId);
                                return next;
                              });
                            }}
                            className="h-4 w-4 accent-[#1877F2]"
                          />
                          <FacebookPageAvatar
                            pageId={page.facebookPageId || page.internalPageId}
                            name={page.name}
                            pictureUrl={page.pictureUrl}
                            className="h-7 w-7 text-[11px]"
                          />
                          <span className={`truncate font-medium ${inboxUi.textPrimary}`}>
                            {page.name}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* YouTube Channels */}
              <div className={`${inboxUi.panel} p-4`}>
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <PlatformIcon icon="youtube" className="h-4 w-4" />
                    <h3 className={`text-sm font-bold ${inboxUi.textPrimary}`}>
                      Kênh YouTube ({ytChannels.length})
                    </h3>
                  </div>
                  {!isVideoFile && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
                      Cần chọn tệp video
                    </span>
                  )}
                </div>
                {targetsLoading ? (
                  <p className={`text-xs ${inboxUi.textMuted}`}>Đang tải danh sách kênh YouTube…</p>
                ) : ytChannels.length === 0 ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className={`text-xs ${inboxUi.textMuted}`}>
                      Chưa có kênh YouTube OAuth nào được kết nối.
                    </p>
                    <Link
                      href="/platforms/connections?platform=youtube&manage=youtube"
                      className="text-xs font-semibold text-app-primary-ink hover:underline"
                    >
                      Kết nối kênh YouTube →
                    </Link>
                  </div>
                ) : (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                    {ytChannels.map((ch) => {
                      const checked = selectedYtIds.has(ch.channelId);
                      return (
                        <label
                          key={ch.channelId}
                          className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-xs transition ${
                            !isVideoFile
                              ? "cursor-not-allowed opacity-50"
                              : checked
                                ? "cursor-pointer border-red-400/60 bg-red-500/[0.06]"
                                : `cursor-pointer border-transparent ${inboxUi.inset}`
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!isVideoFile || publishing}
                            onChange={(e) => {
                              setSelectedYtIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(ch.channelId);
                                else next.delete(ch.channelId);
                                return next;
                              });
                            }}
                            className="h-4 w-4 accent-red-600"
                          />
                          <span className={`truncate font-medium ${inboxUi.textPrimary}`}>
                            {ch.title}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* TikTok direct composer shortcut */}
              <div className={`${inboxUi.panel} p-4`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <PlatformIcon icon="tiktok" className="h-4 w-4" />
                    <h3 className={`text-sm font-bold ${inboxUi.textPrimary}`}>
                      TikTok ({tiktokOAuthCount} kênh OAuth)
                    </h3>
                  </div>
                  <Link
                    href="/workspace/tiktok/posts"
                    className="inline-flex min-h-[26px] items-center gap-1 text-xs font-semibold text-app-primary-ink hover:underline"
                  >
                    Mở trình đăng TikTok
                    <LuExternalLink className="h-3 w-3" />
                  </Link>
                </div>
                <p className={`mt-2 text-xs leading-5 ${inboxUi.textMuted}`}>
                  TikTok yêu cầu khai báo riêng quyền riêng tư, Duet/Stitch và thương mại theo chính sách Creator Info — bấm liên kết trên để đăng trực tiếp lên TikTok.
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>
    </DashboardShell>
  );
}
