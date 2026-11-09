"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { PaginationControls } from "@/app/components/pagination-controls";

type Comment = {
  id: string;
  message?: string;
  from?: string;
  createdTime?: string;
};

type Post = {
  id: string;
  message?: string;
  createdTime?: string;
  comments: Comment[];
};

type Paging = {
  before?: string;
  after?: string;
  hasPrevious: boolean;
  hasNext: boolean;
};

export default function PageRepliesPage() {
  const t = useTranslations("channels.repliesPage");
  const params = useParams<{ pageId: string }>();
  const pageId = params.pageId;

  const [posts, setPosts] = useState<Post[]>([]);
  const [paging, setPaging] = useState<Paging | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cursorHistory, setCursorHistory] = useState<(string | undefined)[]>([
    undefined,
  ]);
  const [pageIndex, setPageIndex] = useState(0);

  const loadReplies = useCallback(
    async (after?: string) => {
      setLoading(true);
      setError(null);
      try {
        const url = new URL(
          `/api/facebook/pages/${pageId}/replies`,
          window.location.origin,
        );
        if (after) url.searchParams.set("after", after);
        const res = await fetch(url, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error ?? t("genericError"));
        }
        setPosts(json.posts ?? []);
        setPaging(json.paging ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : t("genericError"));
        setPosts([]);
        setPaging(null);
      } finally {
        setLoading(false);
      }
    },
    [pageId, t],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount and cursor change
    loadReplies(cursorHistory[pageIndex]);
  }, [loadReplies, cursorHistory, pageIndex]);

  const goToNextPage = () => {
    if (!paging?.after) return;
    setCursorHistory((history) => {
      const next = [...history];
      next[pageIndex + 1] = paging.after;
      return next;
    });
    setPageIndex((index) => index + 1);
  };

  const goToPreviousPage = () => {
    setPageIndex((index) => Math.max(0, index - 1));
  };

  const reload = () => loadReplies(cursorHistory[pageIndex]);

  return (
    <div className="flex flex-col flex-1 items-center bg-zinc-50 font-sans dark:bg-black">
      <main className="flex w-full max-w-2xl flex-col gap-6 py-24 px-6">
        <Link
          href="/workspace/facebook/pages"
          className="text-sm font-medium text-zinc-600 hover:underline dark:text-zinc-400"
        >
          {t("backToPages")}
        </Link>

        <div className="flex items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-black dark:text-zinc-50">
            {t("title")}
          </h1>
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="flex h-10 items-center justify-center rounded-full bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-[#383838] disabled:opacity-50 dark:hover:bg-[#ccc]"
          >
            {loading ? t("loading") : t("reload")}
          </button>
        </div>

        {error && (
          <p className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
            {error}
          </p>
        )}

        {!error && !loading && posts.length === 0 && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            {t("noPostsOrComments")}
          </p>
        )}

        <ul className="flex flex-col gap-4">
          {posts.map((post) => (
            <li
              key={post.id}
              className="rounded-xl border border-black/[.08] p-4 dark:border-white/[.145]"
            >
              <p className="text-black dark:text-zinc-50">
                {post.message || t("noContent")}
              </p>
              {post.createdTime && (
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-500">
                  {new Date(post.createdTime).toLocaleString("vi-VN")}
                </p>
              )}

              {post.comments.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-2 border-l-2 border-black/[.08] pl-4 dark:border-white/[.145]">
                  {post.comments.map((comment) => (
                    <li key={comment.id} className="text-sm">
                      <span className="font-medium text-black dark:text-zinc-50">
                        {comment.from ?? t("anonymous")}:
                      </span>{" "}
                      <span className="text-zinc-700 dark:text-zinc-300">
                        {comment.message}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-sm text-zinc-500 dark:text-zinc-500">
                  {t("noComments")}
                </p>
              )}
            </li>
          ))}
        </ul>

        {paging && (
          <PaginationControls
            hasPrevious={pageIndex > 0}
            hasNext={paging.hasNext}
            onPrevious={goToPreviousPage}
            onNext={goToNextPage}
            disabled={loading}
            label={t("pageLabel", { page: pageIndex + 1 })}
          />
        )}
      </main>
    </div>
  );
}
