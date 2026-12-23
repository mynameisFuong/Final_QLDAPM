"use client";
import { useAuth } from "@/context/AuthContext";

import Link from "next/link";
import { useUrlFilterState, textFilterCodec } from "@/lib/use-url-filter-state";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { apiFetch, ApiError } from "@/lib/api-client";
import {
  ChevronRightIcon,
  CommentIcon,
  RefreshIcon,
} from "@/app/workspace/components/icons";

type StoredComment = {
  commentId: string;
  parentCommentId: string | null;
  text: string;
  imageUrl: string | null;
  username: string | null;
  displayName: string | null;
  createdAt: string | null;
  likes: number | null;
  replies: number | null;
  status: string | null;
};

type CommentResponse = {
  comments: StoredComment[];
  storedCount: number;
  providerCommentCount: number | null;
  cursor: number | null;
  hasMore: boolean;
};

type BusinessStatus = {
  configured: boolean;
  authorized: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
  syncTruncated: boolean;
  publicReader?: {
    enabled: boolean;
    source: string;
    requiresTikTokOAuth: boolean;
    maxCommentsPerVideo: number;
  };
};

function formatDate(raw: string | null, unknownLabel: string) {
  return raw
    ? new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(raw))
    : unknownLabel;
}

export function TikTokCommentsDashboard({
  account,
  videoId,
  embedded = false,
}: {
  account: { openId: string; displayName: string };
  videoId: string;
  embedded?: boolean;
}) {
  const isAdmin = useAuth().user?.role === "admin";
  const t = useTranslations("workspaceTiktok.commentsDashboard");
  const [searchValue, setSearchValue] = useUrlFilterState(
    embedded ? "commentQ" : "q",
    "",
    textFilterCodec,
  );
  const [data, setData] = useState<CommentResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [businessStatus, setBusinessStatus] = useState<BusinessStatus | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const path = `tiktok/accounts/${encodeURIComponent(account.openId)}/videos/${encodeURIComponent(videoId)}/comments`;
  const businessPath = `tiktok/accounts/${encodeURIComponent(account.openId)}/comments`;

  const load = useCallback(
    async (cursor?: number) => {
      if (cursor === undefined) setLoading(true);
      else setLoadingMore(true);
      setError(null);
      try {
        const payload = await apiFetch<CommentResponse>(
          `${path}${cursor === undefined ? "" : `?cursor=${cursor}`}`,
        );
        setData((previous) =>
          cursor === undefined
            ? payload
            : {
                ...payload,
                comments: [...(previous?.comments ?? []), ...payload.comments],
              },
        );
      } catch (caught) {
        setError(
          caught instanceof ApiError || caught instanceof Error
            ? caught.message
            : t("loadStoredError"),
        );
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [path, t],
  );

  useEffect(() => {
    const controller = new AbortController();
    void apiFetch<CommentResponse>(path, { signal: controller.signal })
      .then((payload) => setData(payload))
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setError(
            caught instanceof ApiError || caught instanceof Error
              ? caught.message
              : t("loadStoredError"),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, t]);

  useEffect(() => {
    if (!isAdmin) return;
    const controller = new AbortController();
    void apiFetch<BusinessStatus>(`${businessPath}/status`, {
      signal: controller.signal,
    })
      .then((payload) => setBusinessStatus(payload))
      .catch(() => undefined);
    return () => controller.abort();
  }, [businessPath, isAdmin]);

  async function syncNow() {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await apiFetch<{
        fetched: number;
        imported: number;
        truncated: boolean;
      }>(`${path}/sync-public`, { method: "POST" });
      setNotice(
        t("syncSuccess", {
          fetched: payload.fetched,
          imported: payload.imported,
          truncated: payload.truncated
            ? t("syncTruncatedSuffix", {
                max:
                  businessStatus?.publicReader?.maxCommentsPerVideo ??
                  t("configuredLimit"),
              })
            : "",
        }),
      );
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : t("syncError"),
      );
    } finally {
      const status = isAdmin ? await apiFetch<BusinessStatus>(
        `${businessPath}/status`,
      ).catch(() => null) : null;
      if (status) setBusinessStatus(status);
      setSyncing(false);
    }
  }

  async function sendReply(commentId: string) {
    const text = replyText.trim();
    if (!text || text.length > 150) return;
    setSendingReply(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`${path}/${encodeURIComponent(commentId)}/replies`, {
        method: "POST",
        body: JSON.stringify({ text }),
      });
      setReplyingTo(null);
      setReplyText("");
      setNotice(t("sendReplySuccess"));
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError || caught instanceof Error
          ? caught.message
          : t("sendReplyError"),
      );
    } finally {
      setSendingReply(false);
    }
  }

  const commentThreads = useMemo(() => {
    const comments = data?.comments ?? [];
    const query = searchValue.trim().toLocaleLowerCase("vi");
    const matches = (comment: StoredComment) =>
      `${comment.text} ${comment.username || ""} ${comment.displayName || ""}`
        .toLocaleLowerCase("vi")
        .includes(query);
    const replies = new Map<string, StoredComment[]>();
    for (const comment of comments) {
      if (!comment.parentCommentId) continue;
      replies.set(comment.parentCommentId, [
        ...(replies.get(comment.parentCommentId) ?? []),
        comment,
      ]);
    }
    const roots = comments.filter((comment) => !comment.parentCommentId);
    const knownIds = new Set(roots.map((comment) => comment.commentId));
    for (const comment of comments) {
      if (comment.parentCommentId && !knownIds.has(comment.parentCommentId))
        roots.push(comment);
    }
    return roots
      .map((comment) => ({
        comment,
        replies: replies.get(comment.commentId) ?? [],
      }))
      .filter(
        (thread) =>
          !query || matches(thread.comment) || thread.replies.some(matches),
      );
  }, [data?.comments, searchValue]);

  const Wrapper = embedded ? "div" : "main";
  const content = (
    <div>
      <Wrapper
        className={
          embedded
            ? "min-w-0"
            : "mx-auto w-full max-w-[1050px] px-4 py-5 sm:px-6 lg:px-7"
        }
      >
        {!embedded && (
          <>
            <nav
              aria-label="Breadcrumb"
              className="mb-3 flex flex-wrap items-center gap-1.5 text-xs text-[#71819A] dark:text-slate-400"
            >
              <Link
                href="/platforms/connections?platform=tiktok&manage=tiktok"
                className="hover:text-blue-600"
              >
                TikTok
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <Link
                href={`/workspace/tiktok/accounts/${encodeURIComponent(account.openId)}/videos`}
                className="hover:text-blue-600"
              >
                {account.displayName}
              </Link>
              <ChevronRightIcon className="h-3.5 w-3.5" />
              <span>{t("breadcrumbCurrent")}</span>
            </nav>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h1 className="text-[28px] font-bold text-[#17243D] dark:text-white">
                  {t("title")}
                </h1>
                <p className="mt-1 break-all text-sm text-[#71819A] dark:text-slate-400">
                  {t("subtitle", { account: account.displayName, videoId })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3 text-[13px] font-semibold text-app-ink transition hover:border-blue-300 hover:bg-app-muted disabled:opacity-50"
              >
                <RefreshIcon className="h-4 w-4" />
                {t("reloadButton")}
              </button>
            </div>
          </>
        )}
        {embedded && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label={t("searchPlaceholder")}
              placeholder={t("searchPlaceholder")}
              value={searchValue}
              onChange={(e) => setSearchValue(e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl border border-app-border bg-app-field px-3 text-[13px] text-app-ink"
            />
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-app-border bg-app-surface px-3 text-[13px] font-semibold text-app-ink transition hover:border-blue-300 hover:bg-app-muted disabled:opacity-50"
            >
              <RefreshIcon className="h-4 w-4" />
              {t("reloadButton")}
            </button>
          </div>
        )}
        {!isAdmin && (
          <button type="button" disabled={syncing} onClick={() => void syncNow()}
            className="mt-4 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {syncing ? t("readingComments") : t("readComments")}
          </button>
        )}
        {isAdmin && (
          <section className="mt-5 rounded-2xl border border-[#E5EBF5] bg-white p-5 dark:border-slate-800 dark:bg-[#111F35]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold text-[#17243D] dark:text-white">
                  {t("publicReaderTitle")}
                </h2>
                <p className="mt-1 text-sm text-[#71819A] dark:text-slate-400">
                  {businessStatus?.publicReader?.enabled
                    ? t("publicReaderEnabled", {
                        source: businessStatus.publicReader.source,
                        max: businessStatus.publicReader.maxCommentsPerVideo,
                      })
                    : t("publicReaderDisabled")}
                </p>
                <p className="mt-1 text-xs text-[#8492A8] dark:text-[#B8C7DC]">
                  {t("publicReaderNotice")}
                </p>
                {businessStatus?.authorized && (
                  <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                    {t("businessAuthorizedNotice")}
                  </p>
                )}
              </div>
              {businessStatus?.publicReader?.enabled && (
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  disabled={syncing}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <RefreshIcon
                    className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`}
                  />
                  {syncing ? t("readingComments") : t("readComments")}
                </button>
              )}
            </div>
            {!businessStatus?.authorized && businessStatus?.configured && (
              <div className="mt-4 border-t border-[#E5EBF5] pt-4 text-xs text-[#71819A] dark:border-slate-800 dark:text-slate-400">
                {t("grantBusinessPrompt")}
                <a
                  href={`/platforms/connections?platform=tiktok&manage=tiktok&openId=${encodeURIComponent(account.openId)}`}
                  className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  {t("grantBusinessLink")}
                </a>
                .
              </div>
            )}
          </section>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/20 dark:text-rose-300"
          >
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-emerald-300"
          >
            {notice}
          </p>
        )}

        <section className="mt-5 rounded-2xl border border-[#E5EBF5] bg-white p-5 dark:border-slate-800 dark:bg-[#111F35]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-[#17243D] dark:text-white">
              {t("savedCommentsTitle", { count: data?.storedCount ?? "…" })}
            </h2>
            <span className="text-xs text-[#71819A] dark:text-slate-400">
              {t("providerCommentCount", {
                count: data?.providerCommentCount ?? "—",
              })}
            </span>
          </div>
          {loading ? (
            <div className="mt-4 h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
          ) : commentThreads.length ? (
            <div className="mt-4 divide-y divide-[#E5EBF5] dark:divide-slate-800">
              {commentThreads.map(({ comment, replies }) => (
                <article key={comment.commentId} className="py-4 first:pt-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                    <strong className="text-[#17243D] dark:text-white">
                      {comment.displayName ||
                        comment.username ||
                        t("defaultUserName")}
                    </strong>
                    {comment.username && (
                      <span className="text-[#8492A8]">
                        @{comment.username}
                      </span>
                    )}
                    <span className="text-xs text-[#8492A8]">
                      {formatDate(comment.createdAt, t("unknownDate"))}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#415674] dark:text-slate-200">
                    {comment.text}
                  </p>
                  {comment.imageUrl && (
                    <a
                      href={comment.imageUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-block break-all text-xs text-blue-600 hover:underline dark:text-blue-400"
                    >
                      {t("viewAttachedImage")}
                    </a>
                  )}
                  <div className="mt-2 flex items-center gap-3 text-xs text-[#8492A8]">
                    <span>
                      {t("likesAndReplies", {
                        likes: comment.likes ?? 0,
                        replies: Math.max(comment.replies ?? 0, replies.length),
                      })}
                      {comment.status
                        ? t("statusSuffix", { status: comment.status })
                        : ""}
                    </span>
                    {isAdmin && businessStatus?.authorized && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingTo(comment.commentId);
                          setReplyText("");
                          setError(null);
                        }}
                        className="font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
                      >
                        {t("replyButton")}
                      </button>
                    )}
                  </div>
                  {replies.length > 0 && (
                    <div className="ml-4 mt-3 space-y-3 border-l-2 border-[#E5EBF5] pl-4 dark:border-slate-700">
                      {replies.map((reply) => (
                        <div key={reply.commentId}>
                          <div className="flex flex-wrap items-center gap-x-2 text-xs">
                            <strong className="text-[#31435F] dark:text-slate-100">
                              {reply.displayName ||
                                reply.username ||
                                account.displayName}
                            </strong>
                            {reply.username && (
                              <span className="text-[#8492A8]">
                                @{reply.username}
                              </span>
                            )}
                            <span className="text-[#8492A8]">
                              {formatDate(reply.createdAt, t("unknownDate"))}
                            </span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#526581] dark:text-slate-300">
                            {reply.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                  {isAdmin && replyingTo === comment.commentId && (
                    <div className="mt-3 rounded-xl bg-[#F7F9FC] p-3 dark:bg-slate-900">
                      <textarea
                        autoFocus
                        value={replyText}
                        onChange={(event) =>
                          setReplyText(event.target.value.slice(0, 150))
                        }
                        maxLength={150}
                        rows={3}
                        aria-label={t("replyAriaLabel", {
                          name:
                            comment.displayName ||
                            comment.username ||
                            t("defaultUserName"),
                        })}
                        placeholder={t("replyPlaceholder")}
                        className="w-full resize-none rounded-lg border border-[#DCE4F1] bg-white px-3 py-2 text-sm text-[#31435F] outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-[#8492A8]">
                          {t("charCount", { count: replyText.length })}
                        </span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyingTo(null);
                              setReplyText("");
                            }}
                            disabled={sendingReply}
                            className="h-9 rounded-lg border border-[#DCE4F1] px-3 text-xs font-semibold text-[#526581] disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            {t("cancel")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void sendReply(comment.commentId)}
                            disabled={sendingReply || !replyText.trim()}
                            className="h-9 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {sendingReply ? t("sending") : t("sendReply")}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="mt-5 flex min-h-32 flex-col items-center justify-center rounded-xl border border-dashed border-[#DCE4F0] text-center text-sm text-[#8492A8] dark:border-slate-700">
              <CommentIcon className="mb-2 h-6 w-6" />
              {searchValue ? t("noCommentsSearch") : t("noComments")}
            </div>
          )}
          {data?.hasMore && (
            <button
              type="button"
              onClick={() => void load(data.cursor ?? undefined)}
              disabled={loadingMore}
              className="mt-4 w-full rounded-xl border border-[#DCE4F1] py-2.5 text-sm font-semibold text-[#415674] disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
            >
              {loadingMore ? t("loadingMore") : t("loadMoreComments")}
            </button>
          )}
        </section>
      </Wrapper>
    </div>
  );
  return embedded ? (
    content
  ) : (
    <DashboardShell
      platform="tiktok"
      activeItem="tiktok-comments"
      mobileTitle={t("mobileTitle")}
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("searchPlaceholder")}
    >
      {content}
    </DashboardShell>
  );
}
