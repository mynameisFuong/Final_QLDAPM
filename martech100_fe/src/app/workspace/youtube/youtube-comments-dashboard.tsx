"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { RefreshCw, Users } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { apiFetch, ApiError } from "@/lib/api-client";
import { loadYouTubeChannelDirectory } from "./channel-directory";
import {
  nullableTextFilterCodec,
  useUrlFilterState,
} from "@/lib/use-url-filter-state";
import { VideoPageHeader, videoUi } from "@/app/workspace/video-shared";
import { CommentsManager } from "./comments-manager";
import type { YouTubeChannel, YouTubeVideo } from "./youtube-types";

export function YouTubeCommentsDashboard() {
  const t = useTranslations("workspaceYoutube");
  const [channelId, setChannelId] = useUrlFilterState(
    "channel",
    null,
    nullableTextFilterCodec,
  );

  const [channels, setChannels] = useState<YouTubeChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [videos, setVideos] = useState<YouTubeVideo[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videoPage, setVideoPage] = useState(1);
  const [videoHasMore, setVideoHasMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void loadYouTubeChannelDirectory(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const list = res;
        setChannels(list);
        if (!channelId && list.length > 0) {
          const preferred =
            list.find((c) => c.managementStatus === "CONNECTED") ?? list[0];
          setChannelId(preferred.id);
        }
      })
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : "Không tải được danh sách kênh YouTube.",
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setChannelsLoading(false);
      });
    return () => controller.abort();
  }, [channelId, setChannelId]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === channelId) ?? null,
    [channelId, channels],
  );

  const loadVideos = useCallback(
    async (targetChannelId: string, pageNum: number, signal?: AbortSignal) => {
      setVideosLoading(true);
      setError(null);
      try {
        const data = await apiFetch<{
          videos?: YouTubeVideo[];
          hasMore?: boolean;
        }>(
          `youtube/channels/${encodeURIComponent(targetChannelId)}/videos?page=${pageNum}`,
          { signal },
        );
        if (!signal?.aborted) {
          setVideos(data.videos ?? []);
          setVideoHasMore(Boolean(data.hasMore));
        }
      } catch (caught) {
        if (!signal?.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : "Không tải được video của kênh.",
          );
        }
      } finally {
        if (!signal?.aborted) setVideosLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!channelId) return;
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch videos for selected YouTube channel
    void loadVideos(channelId, videoPage, controller.signal);
    return () => controller.abort();
  }, [channelId, loadVideos, videoPage]);

  const handleSyncChannel = async () => {
    if (!channelId || syncing) return;
    setSyncing(true);
    setError(null);
    try {
      await apiFetch(`youtube/channels/${encodeURIComponent(channelId)}/sync`, {
        method: "POST",
      });
      await loadVideos(channelId, videoPage);
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : "Không thể đồng bộ kênh.",
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <DashboardShell
      platform="youtube"
      activeItem="youtube-comments"
      searchValue=""
      onSearchChange={() => {}}
      searchPlaceholder={t("comments.title")}
      mobileTitle={t("comments.title")}
    >
      <main className="mx-auto w-full max-w-[1500px] space-y-5 px-4 py-5 sm:px-6 lg:px-8">
        <VideoPageHeader
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: t("nav.youtube"), href: "/workspace/youtube" },
            { label: t("nav.comments") },
          ]}
          title={t("comments.title")}
          description={t("comments.description")}
          actions={
            <>
              <select
                aria-label={t("comments.selectChannel")}
                value={channelId ?? ""}
                disabled={channelsLoading || channels.length === 0}
                onChange={(event) => {
                  setChannelId(event.target.value || null);
                  setVideoPage(1);
                }}
                className={`h-9 max-w-[260px] px-3 text-xs font-semibold ${videoUi.input}`}
              >
                {channels.length === 0 && (
                  <option value="">Chưa có kênh YouTube</option>
                )}
                {channels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    {ch.title}
                    {ch.managementStatus === "CONNECTED"
                      ? " (OAuth)"
                      : " (Công khai)"}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!channelId || syncing}
                onClick={() => void handleSyncChannel()}
                className={`h-9 ${videoUi.secondaryButton} ${videoUi.focusRing}`}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                />
                {syncing ? t("common.syncing") : t("common.sync")}
              </button>
            </>
          }
        />

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {channelsLoading ? (
          <div className="h-96 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/[0.06]" />
        ) : !selectedChannel ? (
          <div
            className={`${videoUi.card} flex flex-col items-center justify-center gap-3 px-6 py-14 text-center`}
          >
            <Users className={`h-8 w-8 ${videoUi.textMuted}`} />
            <p className={`max-w-md text-sm ${videoUi.textSecondary}`}>
              {t("common.noChannels")}
            </p>
            <Link
              href="/platforms/connections?platform=youtube&manage=youtube"
              className={`h-9 ${videoUi.primaryButton}`}
            >
              {t("common.goToAccounts")}
            </Link>
          </div>
        ) : (
          <section className={`${videoUi.card} p-4 sm:p-5`}>
            <CommentsManager
              key={selectedChannel.id}
              channelId={selectedChannel.id}
              channelTitle={selectedChannel.title}
              connected={selectedChannel.managementStatus === "CONNECTED"}
              videos={videos}
              videosLoading={videosLoading}
              videoPage={videoPage}
              videoHasMore={videoHasMore}
              onVideoPageChange={setVideoPage}
            />
          </section>
        )}
      </main>
    </DashboardShell>
  );
}
