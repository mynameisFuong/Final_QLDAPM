import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse, fetchFromApi } from "@/lib/api-server";
import type { AggregatedPost, PostContentType } from "@/app/workspace/facebook/types";

type BackendPostRow = {
  postId: string;
  message: string | null;
  permalink: string | null;
  mediaType: string | null;
  imageUrls: string[] | null;
  videoUrl: string | null;
  publishedAt: string;
  reach: number;
  impressions: number;
  reactions: number;
  comments: number;
  shares: number;
  engagements: number;
  isVideo: boolean;
  page: { pageId: string; pageName: string; avatarUrl: string | null };
};

type BackendPostsResponse = {
  posts?: BackendPostRow[];
  paging?: {
    page: number;
    totalPages: number;
    totalPosts: number;
    hasPrevious: boolean;
    hasNext: boolean;
  };
  /** Summed over every post matching the filter, not just the page on the wire. */
  summary?: {
    totalPosts: number;
    reactions: number;
    comments: number;
    shares: number;
    engagements: number;
  };
};

function contentTypeFromRow(row: BackendPostRow): PostContentType {
  if (row.isVideo || row.mediaType === "video") return "video";
  if (row.mediaType === "link" || row.mediaType === "share") return "link";
  if (row.mediaType === "photo" || row.mediaType === "album" || (row.imageUrls?.length ?? 0) > 0) {
    return "image";
  }
  return "text";
}

function mapPost(row: BackendPostRow): AggregatedPost {
  return {
    id: row.postId,
    pageId: row.page.pageId,
    pageName: row.page.pageName,
    pagePictureUrl: row.page.avatarUrl ?? undefined,
    message: row.message ?? undefined,
    createdTime: row.publishedAt,
    permalinkUrl: row.permalink ?? undefined,
    thumbnailUrl: row.imageUrls?.[0],
    videoUrl: row.videoUrl ?? undefined,
    contentType: contentTypeFromRow(row),
    metrics: {
      reactions: row.reactions,
      comments: row.comments,
      shares: row.shares,
      reach: row.reach,
      views: row.impressions,
    },
  };
}

/**
 * Posts across every connected page, read from our own already-synced
 * database (no live Graph API call) — backs `channels/posts`. Maps the
 * backend's `page_post_insights` row shape onto the frontend's
 * `AggregatedPost`. The legacy `/api/facebook/posts` route delegates here.
 */
export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.toString();

  try {
    const data = await fetchFromApi<BackendPostsResponse>(
      `/insights/posts${query ? `?${query}` : ""}`,
    );
    return NextResponse.json({
      posts: (data.posts ?? []).map(mapPost),
      paging: data.paging,
      summary: data.summary,
    });
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json({ error: "Không lấy được danh sách bài viết." }, { status: 500 })
    );
  }
}
