"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { apiFetch } from "@/lib/api-client";
import { useUrlFilterState } from "@/lib/use-url-filter-state";
import type { AccountsResponse } from "@/lib/tiktok-account-store";
import type { TikTokAllVideosResponse } from "../videos/tiktok-videos-overview";
import { TikTokCommentsDashboard } from "../accounts/[openId]/videos/[videoId]/comments/tiktok-comments-dashboard";
import { channelCodec, textFilterCodec } from "../workspace-filters";
import {
  TikTokPageHeader,
  videoControl,
  videoPanel,
  videoButton,
} from "../workspace-ui";

export function TikTokCommentsWorkspace() {
  const t = useTranslations("workspaceTiktok.unified");
  const [channel, setChannel] = useUrlFilterState(
    "channel",
    "all",
    channelCodec,
  );
  const [video, setVideo] = useUrlFilterState("video", "", textFilterCodec);
  const [query, setQuery] = useUrlFilterState("q", "", textFilterCodec);
  const [, setCommentQuery] = useUrlFilterState(
    "commentQ",
    "",
    textFilterCodec,
  );
  const [accounts, setAccounts] = useState<AccountsResponse["accounts"]>([]);
  const [data, setData] = useState<TikTokAllVideosResponse>({
    videos: [],
    total: 0,
    hasMore: false,
  });
  const [selected, setSelected] = useState<
    TikTokAllVideosResponse["videos"][number] | null
  >(null);
  const moreController = useRef<AbortController | null>(null);
  const filterKey = `${channel}\0${query}`;
  const [loadedFilter, setLoadedFilter] = useState("");
  const visibleVideos = loadedFilter === filterKey ? data.videos : [];
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void apiFetch<AccountsResponse>("tiktok/accounts", {
      signal: controller.signal,
    })
      .then((result) => setAccounts(result.accounts))
      .catch((e) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : t("loadError"));
      });
    return () => controller.abort();
  }, [t]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      if (channel !== "all") params.set("account", channel);
      void apiFetch<TikTokAllVideosResponse>(`tiktok/videos?${params}`, {
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted) {
            setData(result);
            setLoadedFilter(filterKey);
            setError(null);
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted)
            setError(e instanceof Error ? e.message : t("loadError"));
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 250);
    return () => {
      controller.abort();
      moreController.current?.abort();
      window.clearTimeout(timer);
    };
  }, [channel, query, filterKey, t]);
  // A deep link can target a video outside the first page. Its account is enough
  // to open the existing comment API; do not silently select a different video.
  const matchedVideo =
    video && channel === "all"
      ? visibleVideos.find((v) => v.id === video)
      : undefined;
  const selectedAccount =
    selected?.id === video &&
    (channel === "all" || selected.account.openId === channel)
      ? selected.account
      : (matchedVideo?.account ?? accounts.find((a) => a.openId === channel));
  async function more() {
    if (loading || loadedFilter !== filterKey || data.cursor === undefined)
      return;
    const controller = new AbortController();
    moreController.current?.abort();
    moreController.current = controller;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        q: query,
        cursor: String(data.cursor),
      });
      if (channel !== "all") params.set("account", channel);
      const result = await apiFetch<TikTokAllVideosResponse>(
        `tiktok/videos?${params}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted) return;
      setData((current) => ({
        ...result,
        videos: [...current.videos, ...result.videos],
      }));
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : t("loadError"));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-comments"
      searchValue=""
      onSearchChange={() => undefined}
      showSearch={false}
      mobileTitle={t("commentsTitle")}
    >
      <main className="mx-auto max-w-[1500px] px-4 py-5 sm:px-6 lg:px-7">
        <TikTokPageHeader page="comments" />
        <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className={videoPanel}>
            <select
              aria-label={t("channel")}
              className={`w-full ${videoControl}`}
              value={channel}
              onChange={(e) => {
                setLoading(true);
                setChannel(e.target.value);
                setVideo("");
                setCommentQuery("");
                setSelected(null);
              }}
            >
              <option value="all">{t("allChannels")}</option>
              {accounts.map((a) => (
                <option key={a.openId} value={a.openId}>
                  {a.displayName}
                </option>
              ))}
            </select>
            <input
              aria-label={t("searchVideos")}
              placeholder={t("searchVideos")}
              className={`mt-3 w-full ${videoControl}`}
              value={query}
              onChange={(e) => {
                setLoading(true);
                setQuery(e.target.value);
              }}
            />
            {error && (
              <p role="alert" className="mt-3 text-sm text-rose-600">
                {error}
              </p>
            )}
            <div className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto">
              {visibleVideos.map((v) => (
                <button
                  key={`${v.account.openId}:${v.id}`}
                  aria-pressed={
                    v.id === video &&
                    v.account.openId === selectedAccount?.openId
                  }
                  className={`w-full rounded-xl border p-3 text-left text-sm dark:text-slate-200 ${v.id === video && v.account.openId === selectedAccount?.openId ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10" : "border-slate-100 dark:border-slate-700"}`}
                  onClick={() => {
                    setSelected(v);
                    setChannel(v.account.openId);
                    setVideo(v.id);
                    if (v.id !== video) setCommentQuery("");
                  }}
                >
                  <span className="line-clamp-2 font-medium">
                    {v.title || v.video_description || v.id}
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {v.account.displayName} · {t("commentsMetric")}:{" "}
                    {v.comment_count ?? 0}
                  </span>
                </button>
              ))}
            </div>
            {!visibleVideos.length && (
              <p className="mt-4 text-sm text-slate-500">
                {t(loading ? "loading" : "empty")}
              </p>
            )}
            {loadedFilter === filterKey && data.hasMore && (
              <button
                disabled={loading}
                className={`mt-3 w-full ${videoButton}`}
                onClick={() => void more()}
              >
                {t(loading ? "loading" : "more")}
              </button>
            )}
          </aside>
          <section className="min-w-0">
            {video && selectedAccount ? (
              <TikTokCommentsDashboard
                key={`${selectedAccount.openId}:${video}`}
                account={selectedAccount}
                videoId={video}
                embedded
              />
            ) : (
              <p className={videoPanel}>{t("chooseVideo")}</p>
            )}
          </section>
        </div>
      </main>
    </DashboardShell>
  );
}
