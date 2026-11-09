import { KpiDefinition } from './insights.types';

/**
 * The default KPI catalog: every marketing number this module can produce,
 * declared once. Nothing else in the module names a Graph metric.
 *
 * Each entry lists its Graph metric candidates in *semantic* priority order
 * (best measure first) — the sync requests them all and uses whichever
 * Facebook still answers, so a retired name costs nothing but a one-off
 * rejection. See KpiDefinition.
 *
 * Reference: https://developers.facebook.com/docs/graph-api/reference/insights/
 *
 * INVARIANT: every candidate in one chain must measure the SAME quantity.
 * A chain may fall back to a narrower or less precise measure of the same
 * thing; it must never fall back to a different thing. Substituting page
 * profile views for content impressions, or an engagement count for reach,
 * produces a number that looks plausible and is simply wrong — so those live
 * in their own KPIs (`profileViews`, `engagedFollowers`) instead.
 *
 * Verified on 2026-10-01 by probing every name against the live v26.0 API
 * (`npm run insights:refresh-metrics`), NOT by reading the reference — the
 * reference is stale here: it still lists `page_impressions_paid_unique`,
 * `page_posts_impressions_unique` and the rest of that family as available,
 * and the API rejects every one of them with "(#100) The value must be a
 * valid insights metric" on all six period values.
 *
 *   - Unique reach is almost entirely gone. `page_impressions_unique`, the
 *     `page_posts_impressions_*_unique` family and `post_impressions_unique`
 *     are all dead. The ONE surviving unique-people metric is
 *     `page_total_media_view_unique` (unique media viewers), confirmed
 *     returning non-zero data, so `reach` resolves to that — narrower than
 *     page-wide reach, but a true distinct-people count.
 *     `reachOrganic` / `reachPaid` / `reachViral` have no live source at all
 *     and stay at 0; paid reach is available separately from the Ads API
 *     (`page_ads_insights.reach`).
 *     Non-unique impressions survive only as `page_posts_impressions_organic`.
 *   - Negative feedback (`page_negative_feedback*`, `post_negative_feedback*`)
 *     is gone at both levels. The KPIs, columns and endpoint are kept so the
 *     numbers reappear by themselves if Meta restores the metrics; until
 *     then GET /insights/metrics reports them under `unsupportedMetrics` and
 *     they read zero.
 */

/** Page-level, period=day unless stated otherwise. */
export const PAGE_KPIS: KpiDefinition[] = [
  // --- Reach & impressions (lượt tiếp cận) ------------------------------
  {
    key: 'reach',
    label: 'Lượt tiếp cận (người dùng duy nhất)',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'reach',
    unit: 'count',
    sources: [
      // All four of these are dead on v26 (rejected on every period). Kept,
      // and kept first, because they are the better measure and cost only a
      // single rejected call per 24h — the registry blocklists them after the
      // first miss and the chain recovers by itself if Meta restores them.
      { metric: 'page_impressions_unique' },
      { metric: 'page_posts_impressions_unique' },
      { metric: 'page_impressions_nonviral_unique' },
      { metric: 'page_posts_impressions_nonviral_unique' },
      // LIVE on v26 and the only unique-people metric left: distinct people
      // who viewed the Page's media. Narrower than reach (media only), but it
      // counts distinct people, which is what makes it a valid fallback here
      // under the same-quantity invariant above.
      { metric: 'page_total_media_view_unique' },
    ],
  },
  {
    key: 'reachOrganic',
    label: 'Tiếp cận tự nhiên',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'reachOrganic',
    unit: 'count',
    sources: [
      { metric: 'page_impressions_organic_unique' },
      // Live on v26: people who saw a Page post through unpaid distribution.
      { metric: 'page_posts_impressions_organic_unique' },
      { metric: 'page_impressions_nonviral_unique' },
    ],
  },
  {
    key: 'reachPaid',
    label: 'Tiếp cận từ quảng cáo',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'reachPaid',
    unit: 'count',
    sources: [
      { metric: 'page_impressions_paid_unique' },
      { metric: 'page_posts_impressions_paid_unique' },
    ],
  },
  {
    key: 'reachViral',
    label: 'Tiếp cận lan truyền',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'reachViral',
    unit: 'count',
    sources: [
      { metric: 'page_impressions_viral_unique' },
      { metric: 'page_posts_impressions_viral_unique' },
    ],
  },
  {
    key: 'impressions',
    label: 'Lượt hiển thị',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'impressions',
    unit: 'count',
    sources: [
      { metric: 'page_impressions' },
      { metric: 'page_posts_impressions' },
      // Live on v26. Organic-only, so this under-reports a page running ads,
      // but it does measure content impressions.
      //
      // `page_views_total` used to sit here as a last resort: it is page
      // *profile* views, a different quantity, so on a page with no post
      // impressions this reported profile views as content impressions.
      // It is now its own KPI (`profileViews`) — see the invariant above.
      { metric: 'page_posts_impressions_organic' },
    ],
  },
  {
    // Unique media viewers, surfaced on its own as well as backing `reach`,
    // so a dashboard can show the real measure behind the reach number.
    key: 'mediaViewersUnique',
    label: 'Người xem media (duy nhất)',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'page_total_media_view_unique' }],
  },
  {
    // Page *profile* views — how many times the Page itself was opened. Not
    // content impressions; see the invariant in the file header.
    key: 'profileViews',
    label: 'Lượt xem trang',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'page_views_total' }],
  },
  {
    // Distinct followers who engaged. Counts engagement, not exposure, so it
    // is not a reach fallback.
    key: 'engagedFollowers',
    label: 'Người theo dõi có tương tác',
    group: 'engagement',
    level: 'page',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'page_lifetime_engaged_followers_unique' }],
  },
  {
    key: 'impressionsOrganic',
    label: 'Hiển thị tự nhiên',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'impressionsOrganic',
    unit: 'count',
    sources: [
      { metric: 'page_impressions_organic' },
      { metric: 'page_impressions_nonviral' },
      { metric: 'page_posts_impressions_organic' },
    ],
  },
  {
    key: 'impressionsPaid',
    label: 'Hiển thị từ quảng cáo',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'impressionsPaid',
    unit: 'count',
    sources: [{ metric: 'page_impressions_paid' }],
  },
  {
    key: 'impressionsViral',
    label: 'Hiển thị lan truyền',
    group: 'reach',
    level: 'page',
    strategy: 'first',
    column: 'impressionsViral',
    unit: 'count',
    sources: [{ metric: 'page_impressions_viral' }],
  },

  // --- Followers (lượng follower tăng thực tế) --------------------------
  {
    key: 'followsGross',
    label: 'Lượt theo dõi mới (gộp)',
    group: 'followers',
    level: 'page',
    strategy: 'first',
    column: 'followsGross',
    unit: 'count',
    sources: [{ metric: 'page_daily_follows' }, { metric: 'page_fan_adds' }],
  },
  {
    key: 'followsUnique',
    label: 'Người theo dõi mới',
    group: 'followers',
    level: 'page',
    strategy: 'first',
    column: 'followsUnique',
    unit: 'count',
    sources: [
      { metric: 'page_daily_follows_unique' },
      { metric: 'page_fan_adds_unique' },
      // Returns a {paid, unpaid} breakdown; the sync sums it.
      { metric: 'page_fan_adds_by_paid_non_paid_unique' },
    ],
  },
  {
    key: 'unfollows',
    label: 'Lượt bỏ theo dõi',
    group: 'followers',
    level: 'page',
    strategy: 'first',
    column: 'unfollows',
    unit: 'count',
    sources: [
      { metric: 'page_daily_unfollows_unique' },
      { metric: 'page_fan_removes_unique' },
      { metric: 'page_fan_removes' },
    ],
  },
  {
    key: 'totalFollowers',
    label: 'Tổng người theo dõi',
    group: 'followers',
    level: 'page',
    strategy: 'first',
    column: 'totalFollowers',
    unit: 'count',
    sources: [
      { metric: 'page_follows', period: 'day' },
      { metric: 'page_fans', period: 'lifetime' },
    ],
  },

  // --- Engagement (tổng tương tác) --------------------------------------
  {
    key: 'engagements',
    label: 'Tổng tương tác',
    group: 'engagement',
    level: 'page',
    strategy: 'first',
    column: 'engagements',
    unit: 'count',
    sources: [
      { metric: 'page_post_engagements' },
      { metric: 'page_engaged_users' },
    ],
  },
  {
    key: 'reactions',
    label: 'Cảm xúc',
    group: 'engagement',
    level: 'page',
    strategy: 'sum',
    column: 'reactions',
    unit: 'count',
    sources: [
      { metric: 'page_actions_post_reactions_like_total' },
      { metric: 'page_actions_post_reactions_love_total' },
      { metric: 'page_actions_post_reactions_wow_total' },
      { metric: 'page_actions_post_reactions_haha_total' },
      { metric: 'page_actions_post_reactions_sorry_total' },
      { metric: 'page_actions_post_reactions_anger_total' },
    ],
  },
  {
    key: 'reactionsByType',
    label: 'Cảm xúc theo loại',
    group: 'engagement',
    level: 'page',
    strategy: 'first',
    breakdown: true,
    unit: 'count',
    sources: [{ metric: 'page_actions_post_reactions_total' }],
  },
  {
    key: 'ctaClicks',
    label: 'Lượt bấm nút kêu gọi hành động',
    group: 'clicks',
    level: 'page',
    strategy: 'first',
    column: 'ctaClicks',
    unit: 'count',
    sources: [
      { metric: 'page_total_actions' },
      { metric: 'page_cta_clicks_logged_in_total' },
    ],
  },

  // --- Negative sentiment (ẩn bài, report...) ---------------------------
  {
    key: 'negativeFeedback',
    label: 'Phản hồi tiêu cực',
    group: 'negative',
    level: 'page',
    strategy: 'first',
    column: 'negativeFeedback',
    unit: 'count',
    sources: [{ metric: 'page_negative_feedback' }],
  },
  {
    key: 'negativeFeedbackUnique',
    label: 'Người phản hồi tiêu cực',
    group: 'negative',
    level: 'page',
    strategy: 'first',
    column: 'negativeFeedbackUnique',
    unit: 'count',
    sources: [{ metric: 'page_negative_feedback_unique' }],
  },
  {
    key: 'negativeFeedbackByType',
    label: 'Phản hồi tiêu cực theo loại (ẩn bài, báo xấu, bỏ thích)',
    group: 'negative',
    level: 'page',
    strategy: 'first',
    column: 'negativeFeedbackByType',
    breakdown: true,
    sources: [
      { metric: 'page_negative_feedback_by_type' },
      { metric: 'page_negative_feedback_by_type_unique' },
    ],
  },

  // --- Video (lượt view & giữ chân) -------------------------------------
  {
    key: 'videoViews',
    label: 'Lượt xem video',
    group: 'video',
    level: 'page',
    strategy: 'first',
    column: 'videoViews',
    unit: 'count',
    sources: [{ metric: 'page_video_views' }],
  },
  {
    key: 'videoViews3s',
    label: 'Lượt xem video 3 giây',
    group: 'video',
    level: 'page',
    strategy: 'first',
    column: 'videoViews3s',
    unit: 'count',
    sources: [{ metric: 'page_video_views_3s' }],
  },
  {
    key: 'videoViewsOrganic',
    label: 'Lượt xem video tự nhiên',
    group: 'video',
    level: 'page',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'page_video_views_organic' }],
  },
  {
    key: 'videoViewsPaid',
    label: 'Lượt xem video từ quảng cáo',
    group: 'video',
    level: 'page',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'page_video_views_paid' }],
  },
  {
    key: 'videoRepeatViews',
    label: 'Lượt xem lại video',
    group: 'video',
    level: 'page',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'page_video_repeat_views' }],
  },
  {
    key: 'videoViews10s',
    label: 'Lượt xem video 10 giây',
    group: 'video',
    level: 'page',
    strategy: 'first',
    column: 'videoViews10s',
    unit: 'count',
    sources: [{ metric: 'page_video_views_10s' }],
  },
  {
    key: 'videoViewsComplete',
    label: 'Lượt xem video hoàn tất (30s)',
    group: 'video',
    level: 'page',
    strategy: 'first',
    column: 'videoViewsComplete',
    unit: 'count',
    sources: [{ metric: 'page_video_complete_views_30s' }],
  },
  {
    key: 'videoViewTimeSec',
    label: 'Tổng thời gian xem video (giây)',
    group: 'video',
    level: 'page',
    strategy: 'first',
    column: 'videoViewTimeSec',
    unit: 'seconds',
    // page_video_view_time is reported in milliseconds.
    divisor: 1000,
    sources: [{ metric: 'page_video_view_time' }],
  },

  // --- Inbox -------------------------------------------------------------
  // Messaging insights are the least stable corner of the API, so the inbox
  // KPI falls back to counting the /conversations edge (see
  // InsightsSyncService.syncConversations) when none of these resolve.
  {
    key: 'newConversations',
    label: 'Hội thoại mới (inbox)',
    group: 'inbox',
    level: 'page',
    strategy: 'first',
    column: 'newConversations',
    unit: 'count',
    sources: [
      { metric: 'page_messages_new_conversations_unique' },
      { metric: 'page_messages_total_messaging_connections' },
    ],
  },
  {
    key: 'newMessages',
    label: 'Tin nhắn mới',
    group: 'inbox',
    level: 'page',
    strategy: 'first',
    column: 'newMessages',
    unit: 'count',
    sources: [{ metric: 'page_messages_total_messaging_connections' }],
  },
];

/** Post-level. The `insights` edge of a post takes no `period`. */
export const POST_KPIS: KpiDefinition[] = [
  {
    key: 'reach',
    label: 'Tiếp cận bài viết',
    group: 'reach',
    level: 'post',
    strategy: 'first',
    column: 'reach',
    unit: 'count',
    sources: [
      // Both dead on v26 ("Deprecated above Graph API v25"), kept first so the
      // true measures return by themselves if Meta restores them.
      { metric: 'post_impressions_unique' },
      { metric: 'post_impressions_organic_unique' },
      // Live on v26, and the closest surviving unique-people count for a
      // single post: distinct viewers of its media. Reads 0 on text-only
      // posts, so it is a floor, not a like-for-like replacement.
      { metric: 'post_total_media_view_unique' },
    ],
  },
  {
    key: 'impressions',
    label: 'Hiển thị bài viết',
    group: 'reach',
    level: 'post',
    strategy: 'first',
    column: 'impressions',
    unit: 'count',
    sources: [{ metric: 'post_impressions' }],
  },
  {
    key: 'impressionsOrganic',
    label: 'Hiển thị tự nhiên',
    group: 'reach',
    level: 'post',
    strategy: 'first',
    column: 'impressionsOrganic',
    unit: 'count',
    sources: [{ metric: 'post_impressions_organic' }],
  },
  {
    key: 'impressionsPaid',
    label: 'Hiển thị từ quảng cáo',
    group: 'reach',
    level: 'post',
    strategy: 'first',
    column: 'impressionsPaid',
    unit: 'count',
    sources: [{ metric: 'post_impressions_paid' }],
  },
  {
    key: 'impressionsViral',
    label: 'Hiển thị lan truyền',
    group: 'reach',
    level: 'post',
    strategy: 'first',
    column: 'impressionsViral',
    unit: 'count',
    sources: [{ metric: 'post_impressions_viral' }],
  },
  {
    key: 'clicks',
    label: 'Lượt bấm vào bài viết',
    group: 'clicks',
    level: 'post',
    strategy: 'first',
    column: 'clicks',
    unit: 'count',
    sources: [{ metric: 'post_clicks' }],
  },
  {
    key: 'clicksByType',
    label: 'Lượt bấm theo loại (link, ảnh, khác)',
    group: 'clicks',
    level: 'post',
    strategy: 'first',
    column: 'clicksByType',
    breakdown: true,
    sources: [{ metric: 'post_clicks_by_type' }],
  },
  {
    key: 'reactionsByType',
    label: 'Cảm xúc theo loại',
    group: 'engagement',
    level: 'post',
    strategy: 'first',
    column: 'reactionsByType',
    breakdown: true,
    sources: [{ metric: 'post_reactions_by_type_total' }],
  },
  {
    key: 'negativeFeedback',
    label: 'Phản hồi tiêu cực',
    group: 'negative',
    level: 'post',
    strategy: 'first',
    column: 'negativeFeedback',
    unit: 'count',
    sources: [{ metric: 'post_negative_feedback' }],
  },
  {
    key: 'negativeFeedbackUnique',
    label: 'Người phản hồi tiêu cực',
    group: 'negative',
    level: 'post',
    strategy: 'first',
    column: 'negativeFeedbackUnique',
    unit: 'count',
    sources: [{ metric: 'post_negative_feedback_unique' }],
  },
  {
    key: 'negativeFeedbackByType',
    label: 'Phản hồi tiêu cực theo loại',
    group: 'negative',
    level: 'post',
    strategy: 'first',
    column: 'negativeFeedbackByType',
    breakdown: true,
    sources: [{ metric: 'post_negative_feedback_by_type' }],
  },
  {
    key: 'videoViews',
    label: 'Lượt xem video',
    group: 'video',
    level: 'post',
    strategy: 'first',
    column: 'videoViews',
    unit: 'count',
    sources: [{ metric: 'post_video_views' }],
  },
  {
    key: 'videoViews3s',
    label: 'Lượt xem 3 giây',
    group: 'video',
    level: 'post',
    strategy: 'first',
    column: 'videoViews3s',
    unit: 'count',
    sources: [{ metric: 'post_video_views_3s' }],
  },
  {
    key: 'videoViews15s',
    label: 'Lượt xem 15 giây',
    group: 'video',
    level: 'post',
    strategy: 'first',
    unit: 'count',
    sources: [{ metric: 'post_video_views_15s' }],
  },
  {
    // The drop-off curve, kept in `extras` (post rows have no column for it).
    // This is the live source for "giữ chân video" now that the page-level
    // retention metrics are gone.
    key: 'videoRetentionCurve',
    label: 'Đường giữ chân người xem',
    group: 'video',
    level: 'post',
    strategy: 'first',
    breakdown: true,
    sources: [
      { metric: 'post_video_retention_graph' },
      { metric: 'post_video_retention_graph_autoplayed' },
      { metric: 'post_video_retention_graph_clicked_to_play' },
    ],
  },
  {
    // Likes / comments / shares split, the closest live stand-in for the
    // retired post-level engagement metrics.
    key: 'activityByActionType',
    label: 'Hoạt động theo loại',
    group: 'engagement',
    level: 'post',
    strategy: 'first',
    breakdown: true,
    sources: [{ metric: 'post_activity_by_action_type' }],
  },
  {
    key: 'consumptionsByType',
    label: 'Lượt tiêu thụ nội dung theo loại',
    group: 'clicks',
    level: 'post',
    strategy: 'first',
    breakdown: true,
    sources: [{ metric: 'post_consumptions_by_type' }],
  },
  {
    key: 'videoViews10s',
    label: 'Lượt xem 10 giây',
    group: 'video',
    level: 'post',
    strategy: 'first',
    column: 'videoViews10s',
    unit: 'count',
    sources: [{ metric: 'post_video_views_10s' }],
  },
  {
    key: 'videoViewsComplete',
    label: 'Lượt xem hoàn tất (30s)',
    group: 'video',
    level: 'post',
    strategy: 'sum',
    column: 'videoViewsComplete',
    unit: 'count',
    sources: [
      { metric: 'post_video_complete_views_30s_organic' },
      { metric: 'post_video_complete_views_30s_paid' },
    ],
  },
  {
    key: 'videoViewsCompleteTotal',
    label: 'Lượt xem hoàn tất (tổng)',
    group: 'video',
    level: 'post',
    strategy: 'sum',
    unit: 'count',
    sources: [
      { metric: 'post_video_complete_views_organic' },
      { metric: 'post_video_complete_views_paid' },
    ],
  },
  {
    key: 'videoViewTimeSec',
    label: 'Tổng thời gian xem (giây)',
    group: 'video',
    level: 'post',
    strategy: 'first',
    column: 'videoViewTimeSec',
    unit: 'seconds',
    divisor: 1000,
    sources: [{ metric: 'post_video_view_time' }],
  },
  {
    key: 'avgVideoWatchSec',
    label: 'Thời gian xem trung bình (giây)',
    group: 'video',
    level: 'post',
    strategy: 'first',
    column: 'avgVideoWatchSec',
    unit: 'seconds',
    divisor: 1000,
    sources: [{ metric: 'post_video_avg_time_watched' }],
  },
  {
    key: 'videoLengthSec',
    label: 'Độ dài video (giây)',
    group: 'video',
    level: 'post',
    strategy: 'first',
    column: 'videoLengthSec',
    unit: 'seconds',
    divisor: 1000,
    sources: [{ metric: 'post_video_length' }],
  },
];

/** Video-level — the retention ("giữ chân") numbers. */
export const VIDEO_KPIS: KpiDefinition[] = [
  {
    key: 'views',
    label: 'Lượt xem',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'views',
    unit: 'count',
    sources: [{ metric: 'total_video_views' }],
  },
  {
    key: 'viewsUnique',
    label: 'Người xem duy nhất',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'viewsUnique',
    unit: 'count',
    sources: [{ metric: 'total_video_views_unique' }],
  },
  {
    key: 'viewsOrganic',
    label: 'Lượt xem tự nhiên',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'viewsOrganic',
    unit: 'count',
    sources: [{ metric: 'total_video_views_organic' }],
  },
  {
    key: 'viewsPaid',
    label: 'Lượt xem từ quảng cáo',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'viewsPaid',
    unit: 'count',
    sources: [{ metric: 'total_video_views_paid' }],
  },
  {
    key: 'views3s',
    label: 'Lượt xem 3 giây',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'views3s',
    unit: 'count',
    sources: [{ metric: 'total_video_3s_views' }],
  },
  {
    key: 'views10s',
    label: 'Lượt xem 10 giây',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'views10s',
    unit: 'count',
    sources: [{ metric: 'total_video_10s_views' }],
  },
  {
    key: 'views30s',
    label: 'Lượt xem 30 giây',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'views30s',
    unit: 'count',
    sources: [{ metric: 'total_video_30s_views' }],
  },
  {
    key: 'viewsComplete',
    label: 'Lượt xem hết video',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'viewsComplete',
    unit: 'count',
    sources: [{ metric: 'total_video_complete_views' }],
  },
  {
    key: 'viewTimeSec',
    label: 'Tổng thời gian xem (giây)',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'viewTimeSec',
    unit: 'seconds',
    divisor: 1000,
    sources: [{ metric: 'total_video_view_total_time' }],
  },
  {
    key: 'avgWatchSec',
    label: 'Thời gian xem trung bình (giây)',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'avgWatchSec',
    unit: 'seconds',
    divisor: 1000,
    sources: [{ metric: 'total_video_avg_time_watched' }],
  },
  {
    key: 'retentionCurve',
    label: 'Đường giữ chân người xem',
    group: 'video',
    level: 'video',
    strategy: 'first',
    column: 'retentionCurve',
    breakdown: true,
    sources: [{ metric: 'total_video_retention_graph' }],
  },
];

export const DEFAULT_KPI_CATALOG: KpiDefinition[] = [
  ...PAGE_KPIS,
  ...POST_KPIS,
  ...VIDEO_KPIS,
];

/**
 * Ads KPI mapping. Unlike Page Insights, the Marketing API returns named
 * fields plus an `actions` array, so these are field/action names rather than
 * metric names — still declared here so an objective's result type can be
 * re-pointed from configuration.
 */
export const DEFAULT_ADS_ACTION_TYPES = {
  /** Action types counted as a link click (CTR / CPC numerator). */
  linkClick: ['link_click'],
  /** Action types counted as "a new messaging conversation was started". */
  messagingConversationStarted: [
    'onsite_conversion.messaging_conversation_started_7d',
    'onsite_conversion.messaging_first_reply',
  ],
};
