/**
 * Facebook Insights & Analytics domain types.
 *
 * Field names mirror the Graph API `/insights` metric names where one exists
 * (noted per field) so swapping mock data for a real response is a mapping
 * job, not a redesign.
 */

// ---------------------------------------------------------------- primitives

/** One point in a daily/weekly series. `date` is ISO-8601 (YYYY-MM-DD). */
export interface TimeSeriesPoint {
  date: string;
  value: number;
}

/**
 * A measure plus its comparison against the immediately preceding period of
 * the same length — what the KPI cards render as "+12,4% so với kỳ trước".
 */
export interface MetricDelta {
  current: number;
  previous: number;
  /** Signed percentage change. Null when `previous` is 0 (undefined growth). */
  changePercent: number | null;
}

/**
 * Which direction is "good" for this metric. Reach going up is good; spam
 * reports going up is not — the cards need to be told, never guess.
 */
export type MetricPolarity = "higher-is-better" | "lower-is-better";

export type DateRangePresetId = "7d" | "28d" | "month" | "custom";

/**
 * Where a reach came from.
 *
 * NOTE: these never add up to `all`. Graph API, verbatim: "Total page reach
 * may not always be exactly equal to the sum of paid and non-paid unique
 * values" — a person boosted *and* reached organically is one unique person
 * in the total but appears under both sources. So the UI filters to one
 * source at a time and never stacks them.
 */
export type ReachSource = "all" | "organic" | "paid" | "viral";

/** One day of reach (or impressions), split by source. */
export interface ReachSourcePoint {
  date: string;
  all: number;
  organic: number;
  paid: number;
  viral: number;
}

/** What a reaction says about how the audience felt. */
export type EngagementSentiment = "both" | "positive" | "negative";

/** One day of positive engagement set against negative feedback. */
export interface EngagementSentimentPoint {
  date: string;
  reactions: number;
  comments: number;
  shares: number;
  /** reactions + comments + shares */
  positive: number;
  /** hide, hide-all, report spam, unlike page */
  negative: number;
}

export interface DateRange {
  preset: DateRangePresetId;
  /** ISO-8601 (YYYY-MM-DD), inclusive. */
  from: string;
  to: string;
}

// -------------------------------------------------------- negative feedback

/**
 * Graph API: `page_negative_feedback_by_type` /
 * `post_negative_feedback_by_type`.
 *
 * Severity ordering (hide < hideAll < reportSpam < unlikePage) is intentional
 * and drives the warning colours — a spam report costs far more than a hide.
 */
export interface NegativeFeedbackMetric {
  /** "hide_clicks" — hid this one post. */
  hidePost: number;
  /** "hide_all_clicks" — hid every post from the Page. */
  hideAllPosts: number;
  /** "report_spam_clicks" */
  reportSpam: number;
  /** "unlike_page_clicks" — only meaningful at Page level. */
  unlikePage: number;
  /** Denominator for the rate below; usually the post/page reach. */
  reach: number;
}

/** Negative feedback bucketed by day, for the risk-trend column chart. */
export interface NegativeFeedbackTrendPoint {
  date: string;
  hidePost: number;
  hideAllPosts: number;
  reportSpam: number;
}

// ------------------------------------------------------------------- page

/** Graph API: `page_fans`, `page_fan_adds`, `page_fan_removes`. */
export interface FollowerGrowthPoint {
  date: string;
  newFollowers: number;
  unfollows: number;
  /** newFollowers - unfollows. Can be negative. */
  net: number;
}

/** Ads metrics. Null across the board when the Page ran no paid delivery. */
export interface AdsMetric {
  spend: number;
  /** Cost per link click. */
  cpc: number;
  /** Cost per messaging conversation started. */
  costPerMessage: number;
  linkClicks: number;
  messagingConversations: number;
  currency: string;
}

export interface PageMetric {
  pageId: string;
  pageName: string;
  avatarUrl: string | null;
  category: string;

  /** "page_impressions_unique" */
  reach: MetricDelta;
  /** "page_impressions" */
  impressions: MetricDelta;
  /** Net follower growth: fan_adds - fan_removes. */
  netFollowerGrowth: MetricDelta;
  followersTotal: number;
  /** Reactions + comments + shares. */
  engagement: MetricDelta;
  /** engagement / reach * 100, as a percentage. */
  engagementRate: MetricDelta;
  /** "page_content_activity" filtered to the share action — a slice of `engagement`. */
  shares: MetricDelta;
  /** New Messenger conversations started in the period. */
  newConversations: MetricDelta;
  /** Hide, hide-all, report-spam and unlike-page clicks added together. */
  negativeEngagement: MetricDelta;

  /** Null when the Page has no ad spend in the selected range. */
  ads: AdsMetric | null;

  followerGrowthTrend: FollowerGrowthPoint[];
  engagementRateTrend: TimeSeriesPoint[];
  negativeFeedbackTrend: NegativeFeedbackTrendPoint[];
  negativeFeedback: NegativeFeedbackMetric;

  /** Period totals per reach source, for the KPI card under the filter. */
  reachBySource: Record<ReachSource, MetricDelta>;
  /** Daily reach split by source; `all` is the canonical total series. */
  reachSourceTrend: ReachSourcePoint[];
  impressionsSourceTrend: ReachSourcePoint[];
  engagementSentimentTrend: EngagementSentimentPoint[];
}

// ------------------------------------------------------------------- post

export type PostMediaType = "status" | "photo" | "video" | "reel" | "link";

/** Graph API: `post_reactions_by_type_total`. */
export interface ReactionBreakdown {
  like: number;
  love: number;
  haha: number;
  wow: number;
  sad: number;
  angry: number;
}

/**
 * One sample of the audience-retention curve.
 * Graph API approximates this via `post_video_retention_graph`.
 */
export interface VideoRetentionData {
  /** Seconds elapsed from playback start. */
  second: number;
  /** Share of the starting audience still watching, 0–100. */
  retentionPercent: number;
}

export interface VideoMetric {
  /** "post_video_views" — 3-second views. */
  views3s: number;
  /** "post_video_views_60s_excludes_shorter" */
  views1min: number;
  /** Seconds. "post_video_avg_time_watched" (API returns ms). */
  avgWatchTimeSeconds: number;
  /** Total length of the video, seconds. */
  durationSeconds: number;
  retentionCurve: VideoRetentionData[];
}

export interface PostMetric {
  postId: string;
  pageId: string;
  pageName: string;
  /** The post copy (message field). May be empty for media-only posts. */
  message: string;
  thumbnailUrl: string | null;
  permalink: string;
  mediaType: PostMediaType;
  /** ISO-8601 timestamp. */
  createdTime: string;

  reach: number;
  impressions: number;
  reactions: ReactionBreakdown;
  /** Sum of every reaction type. */
  reactionsTotal: number;
  comments: number;
  shares: number;
  engagement: number;
  /** engagement / reach * 100 */
  engagementRate: number;

  /** "post_clicks" filtered to link clicks. */
  linkClicks: number;
  /** linkClicks / impressions * 100 */
  ctr: number;

  /** Present only for video/reel posts. */
  video: VideoMetric | null;
  negativeFeedback: NegativeFeedbackMetric;
  /** Present only when the post was boosted. */
  ads: AdsMetric | null;
}

/** A Page option for the dashboard's scope selector. */
export interface PageOption {
  pageId: string;
  pageName: string;
  avatarUrl: string | null;
}

// --------------------------------------------------------------- homepage

/** One day of the homepage's activity trend. */
export interface PlatformDailyPoint {
  date: string;
  posts: number;
  comments: number;
  shares: number;
  newConversations: number;
}

/** One row of the homepage's "Top Fanpage" leaderboard. */
export interface PlatformTopPage {
  pageId: string;
  pageName: string;
  avatarUrl: string | null;
  posts: number;
  comments: number;
  shares: number;
  newConversations: number;
}

/** One row of the homepage's "recent activity" feed. */
export interface PlatformRecentPost {
  postId: string;
  pageId: string;
  pageName: string;
  message: string | null;
  permalink: string | null;
  publishedAt: string;
  reach: number;
  engagements: number;
  comments: number;
  reactions: number;
  shares: number;
  mediaType: string | null;
  /** The post's own photo, when it has one — null for a text/link/video-only post. */
  thumbnailUrl: string | null;
  videoUrl: string | null;
}

/** Platform-wide roll-up across every linked Page, for the homepage. */
export interface PlatformOverview {
  range: { from: string; to: string };
  totals: {
    posts: number;
    comments: number;
    reactions: number;
    shares: number;
    newConversations: number;
    reach: number;
    engagements: number;
  };
  daily: PlatformDailyPoint[];
  topPages: PlatformTopPage[];
  recentPosts: PlatformRecentPost[];
}
