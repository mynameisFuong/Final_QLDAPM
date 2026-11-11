import { InsightPeriod } from '@prisma/client';

/** Which Graph edge a KPI is read from. */
export type InsightLevel = 'page' | 'post' | 'video';

export type KpiUnit = 'count' | 'seconds' | 'ratio' | 'currency';

/** A single Graph API metric a KPI can be derived from. */
export interface MetricSource {
  /** Graph metric name, e.g. `page_impressions_unique`. */
  metric: string;
  /** Only meaningful at page level; defaults to `day`. */
  period?: InsightPeriod;
}

/**
 * One marketing KPI, declared instead of hardcoded.
 *
 * `sources` is a priority list rather than a single metric name on purpose:
 * Meta retires and renames Page Insights metrics on its own schedule (the
 * `impressions` family was replaced by `views` in Nov 2025, and a further
 * batch was retired in June 2026). The sync walks the list and uses the first
 * name Facebook still accepts, so a retirement degrades to "we used the next
 * candidate" instead of a hard failure — and a new name can be injected
 * through `FB_INSIGHTS_METRIC_OVERRIDES` with no code change.
 */
export interface KpiDefinition {
  /** Stable internal key — what the API returns and the DB column maps to. */
  key: string;
  label: string;
  group: KpiGroup;
  level: InsightLevel;
  sources: MetricSource[];
  /**
   * `first`: use the first source that resolves (fallback chain).
   * `sum`: add up every source that resolves (e.g. reactions by type).
   */
  strategy: 'first' | 'sum';
  /** Column on the derived table. Omitted => the value lands in `extras`. */
  column?: string;
  /** Keep the datapoint's object payload (a breakdown) instead of a number. */
  breakdown?: boolean;
  unit?: KpiUnit;
  /** Divide the raw value by this before storing (ms -> s, percent -> ratio). */
  divisor?: number;
  /** Set by an override to stop pulling a KPI entirely. */
  disabled?: boolean;
}

export type KpiGroup =
  | 'reach'
  | 'followers'
  | 'engagement'
  | 'negative'
  | 'video'
  | 'inbox'
  | 'clicks'
  | 'cost';

/** Shape of a `FB_INSIGHTS_METRIC_OVERRIDES` entry, keyed by `<level>.<key>`. */
export interface KpiOverride {
  sources?: MetricSource[];
  strategy?: 'first' | 'sum';
  label?: string;
  column?: string | null;
  divisor?: number;
  disabled?: boolean;
}

// ---------------------------------------------------------------------------
// Graph API response shapes
// ---------------------------------------------------------------------------

export interface FbInsightDatapoint {
  value: number | Record<string, number> | null;
  end_time?: string;
}

export interface FbInsightEntry {
  name: string;
  period: string;
  title?: string;
  description?: string;
  values: FbInsightDatapoint[];
}

export interface FbPagedResponse<T> {
  data: T[];
  paging?: { next?: string; cursors?: { after?: string } };
}

export interface FbPostAttachment {
  media_type?: string;
  type?: string;
  /** Permalink to the attachment itself (e.g. the video's own Facebook page). */
  url?: string;
  media?: { image?: { src?: string } };
  /** Present on an album/multi-photo post, one entry per item. */
  subattachments?: { data?: FbPostAttachment[] };
}

export interface FbPagePost {
  id: string;
  message?: string;
  created_time: string;
  permalink_url?: string;
  status_type?: string;
  attachments?: { data?: FbPostAttachment[] };
  shares?: { count?: number };
  comments?: { summary?: { total_count?: number } };
  reactions?: { summary?: { total_count?: number } };
}

export interface FbPageVideo {
  id: string;
  title?: string;
  description?: string;
  created_time: string;
  length?: number;
  permalink_url?: string;
  post_id?: string;
}

export interface FbAdAccount {
  id: string;
  account_id: string;
  name?: string;
  currency?: string;
  account_status?: number;
}

export interface FbAdInsightRow {
  ad_id?: string;
  date_start: string;
  date_stop: string;
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  account_currency?: string;
  actions?: Array<{ action_type: string; value: string }>;
  cost_per_action_type?: Array<{ action_type: string; value: string }>;
}

export interface FbAd {
  id: string;
  promoted_object?: { page_id?: string };
  creative?: { object_story_spec?: { page_id?: string } };
}
