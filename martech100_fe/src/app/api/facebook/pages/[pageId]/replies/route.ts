import { NextRequest, NextResponse } from "next/server";
import { apiErrorResponse } from "@/lib/api-server";
import { getFacebookAccessToken } from "@/lib/facebook-tokens";

const GRAPH_API_VERSION = "v26.0";
const PAGE_SIZE = 5;

type Comment = {
  id: string;
  message?: string;
  from?: { name?: string };
  created_time?: string;
};

type Post = {
  id: string;
  message?: string;
  created_time?: string;
  comments?: { data?: Comment[] };
};

type GraphApiErrorResponse = {
  error?: { message: string; type?: string; code?: number };
};

type GraphApiPageTokenResponse = GraphApiErrorResponse & {
  access_token?: string;
};

type GraphApiFeedResponse = GraphApiErrorResponse & {
  data?: Post[];
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
    previous?: string;
  };
};

export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/api/facebook/pages/[pageId]/replies">,
) {
  const { pageId } = await params;
  let userToken: string;
  try {
    userToken = await getFacebookAccessToken();
  } catch (error) {
    return apiErrorResponse(error) ?? NextResponse.json(
      { error: "Không lấy được token Facebook." },
      { status: 500 },
    );
  }

  const after = request.nextUrl.searchParams.get("after");
  const before = request.nextUrl.searchParams.get("before");

  try {
    const pageTokenUrl = new URL(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${pageId}`,
    );
    pageTokenUrl.searchParams.set("fields", "access_token");
    pageTokenUrl.searchParams.set("access_token", userToken);

    const pageTokenRes = await fetch(pageTokenUrl, { cache: "no-store" });
    const pageTokenJson: GraphApiPageTokenResponse =
      await pageTokenRes.json();

    if (!pageTokenRes.ok || pageTokenJson.error || !pageTokenJson.access_token) {
      return NextResponse.json(
        {
          error:
            pageTokenJson.error?.message ??
            "Không thể lấy access token của trang.",
        },
        { status: pageTokenRes.ok ? 502 : pageTokenRes.status },
      );
    }

    const pageToken = pageTokenJson.access_token;

    const feedUrl = new URL(
      `https://graph.facebook.com/${GRAPH_API_VERSION}/${pageId}/feed`,
    );
    feedUrl.searchParams.set(
      "fields",
      "message,created_time,comments.limit(25){message,from,created_time}",
    );
    feedUrl.searchParams.set("limit", String(PAGE_SIZE));
    if (after) feedUrl.searchParams.set("after", after);
    if (before) feedUrl.searchParams.set("before", before);
    feedUrl.searchParams.set("access_token", pageToken);

    const feedRes = await fetch(feedUrl, { cache: "no-store" });
    const feedJson: GraphApiFeedResponse = await feedRes.json();

    if (!feedRes.ok || feedJson.error) {
      return NextResponse.json(
        { error: feedJson.error?.message ?? "Không thể tải bình luận." },
        { status: feedRes.ok ? 502 : feedRes.status },
      );
    }

    const posts = (feedJson.data ?? []).map((post) => ({
      id: post.id,
      message: post.message,
      createdTime: post.created_time,
      comments: (post.comments?.data ?? []).map((comment) => ({
        id: comment.id,
        message: comment.message,
        from: comment.from?.name,
        createdTime: comment.created_time,
      })),
    }));

    return NextResponse.json({
      posts,
      paging: {
        before: feedJson.paging?.cursors?.before,
        after: feedJson.paging?.cursors?.after,
        hasPrevious: Boolean(feedJson.paging?.previous),
        hasNext: Boolean(feedJson.paging?.next),
      },
    });
  } catch {
    return NextResponse.json(
      { error: "Không thể kết nối tới Facebook Graph API." },
      { status: 502 },
    );
  }
}
