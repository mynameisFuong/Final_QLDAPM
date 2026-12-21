"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { DashboardShell } from "@/app/components/dashboard-shell";
import { PageHeader, EmptyState, ErrorState, LoadingState } from "@/app/workspace/components";
import { buttonClass } from "@/app/components/ui-primitives";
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
  const [query, setQuery] = useState("");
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
    <DashboardShell
      platform="facebook"
      activeItem="fanpage"
      searchValue={query}
      onSearchChange={setQuery}
      mobileTitle={t("title")}
    >
      <main className="mx-auto flex w-full max-w-[1160px] flex-col gap-5 px-4 py-6 sm:px-6">
        <PageHeader
          title={t("title")}
          breadcrumbs={[
            { label: "Martech100", href: "/platforms" },
            { label: "Facebook", href: "/workspace/facebook" },
            { label: "Fanpage", href: "/workspace/facebook/pages" },
            { label: t("title") },
          ]}
          actions={
            <>
              <Link href="/workspace/facebook/pages" className={buttonClass("secondary", "sm")}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                {t("backToPages")}
              </Link>
              <button
                type="button"
                onClick={reload}
                disabled={loading}
                className={buttonClass("primary", "sm")}
              >
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
                {loading ? t("loading") : t("reload")}
              </button>
            </>
          }
        />

        {error && <ErrorState description={error} />}
        {loading && posts.length === 0 && <LoadingState />}
        {!error && !loading && posts.length === 0 && (
          <EmptyState title={t("noPostsOrComments")} />
        )}

        <ul className="flex flex-col gap-4">
          {posts.map((post) => (
            <li
              key={post.id}
              className="rounded-2xl border border-app-border bg-app-surface p-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]"
            >
              <p className="text-sm font-medium text-app-ink">
                {post.message || t("noContent")}
              </p>
              {post.createdTime && (
                <p className="mt-1 text-xs text-app-ink-muted">
                  {new Date(post.createdTime).toLocaleString("vi-VN")}
                </p>
              )}

              {post.comments.length > 0 ? (
                <ul className="mt-3 flex flex-col gap-2 border-l-2 border-app-border pl-4">
                  {post.comments.map((comment) => (
                    <li key={comment.id} className="text-sm">
                      <span className="font-semibold text-app-ink">
                        {comment.from ?? t("anonymous")}:
                      </span>{" "}
                      <span className="text-app-ink-muted">{comment.message}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-3 text-xs text-app-ink-muted">{t("noComments")}</p>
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
    </DashboardShell>
  );
}
