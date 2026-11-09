export type FacebookPage = {
  id: string;
  name: string;
  category?: string;
  pictureUrl?: string;
  /** "followers_count" — undefined when the Graph API omits it for this Page. */
  followersCount?: number;
  /**
   * Connection status from our backend's own Page record. Undefined when the
   * Page hasn't been connected/synced into the backend yet — Graph API lists
   * it, but we have no record for it.
   */
  isLinked?: boolean;
  lastSyncedAt?: string | null;
  /** Trailing 28-day totals from our own synced insights — 0 when nothing has synced yet. */
  reach28d?: number;
  impressions28d?: number;
  engagements28d?: number;
  reactions28d?: number;
  comments28d?: number;
  shares28d?: number;
};

export type PageSort =
  | "name-asc"
  | "name-desc"
  | "id-asc"
  | "reach-desc"
  | "views-desc"
  | "comments-desc"
  | "engagement-desc";

export type PostContentType = "image" | "video" | "link" | "text";

export type PostMetrics = {
  reactions?: number;
  comments?: number;
  shares?: number;
  /** Unique people reached — only populated when the post came from our synced insights (not the live Graph API fallback). */
  reach?: number;
  /** Impressions ("lượt xem") — same caveat as `reach`. */
  views?: number;
};

export type AggregatedPost = {
  id: string;
  pageId: string;
  pageName: string;
  pagePictureUrl?: string;
  message?: string;
  createdTime?: string;
  permalinkUrl?: string;
  thumbnailUrl?: string;
  videoUrl?: string;
  contentType: PostContentType;
  metrics: PostMetrics;
};
