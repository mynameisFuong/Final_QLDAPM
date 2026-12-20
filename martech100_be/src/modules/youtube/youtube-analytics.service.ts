import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { YouTubeOAuthService } from './youtube-oauth.service';

const requiredScopes = [
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];
const metrics = [
  'views',
  'estimatedMinutesWatched',
  'averageViewDuration',
  'subscribersGained',
  'subscribersLost',
  'likes',
  'dislikes',
  'comments',
  'shares',
] as const;
type Metric = (typeof metrics)[number];
type AnalyticsRow = { day: string; views: number } & Partial<Record<Exclude<Metric, 'views'>, number>>;
const date = (value: Date) => value.toISOString().slice(0, 10);
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const reportDays = (rawDays?: string) =>
  rawDays === 'all'
    ? 'all'
    : rawDays === '7' || rawDays === '30' || rawDays === '90'
      ? Number(rawDays)
      : 28;
const reportRange = (days: number) => {
  const end = new Date();
  end.setUTCDate(end.getUTCDate() - 1);
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - days + 1);
  return { start: date(start), end: date(end) };
};
const resolveBounds = (
  days: number | 'all',
  rawFrom?: string,
  rawTo?: string,
) => {
  const from = rawFrom?.trim();
  const to = rawTo?.trim();
  if (from && to && ISO_DAY_RE.test(from) && ISO_DAY_RE.test(to) && from <= to) {
    return { start: from, end: to, custom: true };
  }
  const fallback = reportRange(days === 'all' ? 28 : days);
  return { start: fallback.start, end: fallback.end, custom: false };
};

@Injectable()
export class YouTubeAnalyticsService {
  private readonly logger = new Logger(YouTubeAnalyticsService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: YouTubeOAuthService,
  ) {}

  private async connectionStatus(userId: string, channelId: string) {
    const connection = await this.prisma.youTubeConnection.findUnique({
      where: { userId_channelId: { userId, channelId } },
      select: { scopes: true, revokedAt: true },
    });
    if (!connection || connection.revokedAt) {
      return 'needs_connection' as const;
    }
    const granted = new Set(connection.scopes.split(/\s+/));
    if (!requiredScopes.every((scope) => granted.has(scope))) {
      return 'needs_reconnect' as const;
    }
    return 'ready' as const;
  }

  async getReport(
    userId: string,
    channelId: string,
    rawDays?: string,
    rawFrom?: string,
    rawTo?: string,
  ) {
    const days = reportDays(rawDays);
    if (channelId === 'all') {
      return this.getAggregateReport(userId, days, rawFrom, rawTo);
    }
    const status = await this.connectionStatus(userId, channelId);
    if (status !== 'ready') return { status, days };
    const { start, end, custom } = resolveBounds(days, rawFrom, rawTo);
    const snapshots = await this.prisma.youTubeChannelAnalyticsDaily.findMany({
      where: {
        channelId,
        day:
          !custom && days === 'all'
            ? { lte: new Date(end) }
            : { gte: new Date(start), lte: new Date(end) },
      },
      orderBy: { day: 'asc' },
    });
    const viewRows = snapshots.filter((row) => row.views !== null);
    const detailRows = snapshots.filter((row) => row.detailsSyncedAt !== null);
    const sum = (field: 'views' | 'subscribersGained' | 'subscribersLost' | 'likes' | 'dislikes' | 'comments' | 'shares') =>
      snapshots.reduce((total, row) => total + Number(row[field] ?? 0), 0);
    const rows: AnalyticsRow[] = viewRows.map((row) => ({
      day: date(row.day), views: Number(row.views),
      ...(row.detailsSyncedAt ? {
        estimatedMinutesWatched: row.estimatedMinutesWatched ?? undefined,
        averageViewDuration: row.averageViewDuration ?? undefined,
        subscribersGained: Number(row.subscribersGained ?? 0),
        subscribersLost: Number(row.subscribersLost ?? 0),
        likes: Number(row.likes ?? 0), dislikes: Number(row.dislikes ?? 0),
        comments: Number(row.comments ?? 0), shares: Number(row.shares ?? 0),
      } : {}),
    }));
    const totals = {
      views: sum('views'),
      ...(detailRows.length ? {
        estimatedMinutesWatched: detailRows.reduce((total, row) => total + (row.estimatedMinutesWatched ?? 0), 0),
        subscribersGained: sum('subscribersGained'), subscribersLost: sum('subscribersLost'),
        likes: sum('likes'), dislikes: sum('dislikes'), comments: sum('comments'), shares: sum('shares'),
      } : {}),
    };
    return {
      status: 'ready', days, startDate: !custom && days === 'all' ? (snapshots[0] ? date(snapshots[0].day) : null) : start, endDate: end,
      lastAvailableDay: viewRows.at(-1) ? date(viewRows.at(-1)!.day) : null,
      metricsLastAvailableDay: detailRows.at(-1) ? date(detailRows.at(-1)!.day) : null,
      lastSyncedAt: snapshots.reduce<string | null>((latest, row) => {
        const synced = [row.viewsSyncedAt, row.detailsSyncedAt].filter(Boolean).map((value) => value!.toISOString()).sort().at(-1);
        return synced && (!latest || synced > latest) ? synced : latest;
      }, null),
      rows, totals,
    };
  }

  private async getAggregateReport(
    userId: string,
    days: number | 'all',
    rawFrom?: string,
    rawTo?: string,
  ) {
    const connections = await this.prisma.youTubeConnection.findMany({
      where: { userId, revokedAt: null },
      select: { channelId: true, scopes: true },
    });
    const readyIds = connections
      .filter((conn) => {
        const granted = new Set(conn.scopes.split(/\s+/));
        return requiredScopes.every((scope) => granted.has(scope));
      })
      .map((conn) => conn.channelId);

    if (!readyIds.length) {
      return {
        status: connections.length ? ('needs_reconnect' as const) : ('needs_connection' as const),
        days,
      };
    }

    const { start, end, custom } = resolveBounds(days, rawFrom, rawTo);
    const snapshots = await this.prisma.youTubeChannelAnalyticsDaily.findMany({
      where: {
        channelId: { in: readyIds },
        day:
          !custom && days === 'all'
            ? { lte: new Date(end) }
            : { gte: new Date(start), lte: new Date(end) },
      },
      orderBy: { day: 'asc' },
    });

    type DayAcc = {
      views: number;
      hasDetails: boolean;
      estimatedMinutesWatched: number;
      subscribersGained: number;
      subscribersLost: number;
      likes: number;
      dislikes: number;
      comments: number;
      shares: number;
    };
    const byDay = new Map<string, DayAcc>();
    let lastSyncedAt: string | null = null;
    let lastDetailDay: string | null = null;

    for (const row of snapshots) {
      const synced = [row.viewsSyncedAt, row.detailsSyncedAt]
        .filter(Boolean)
        .map((v) => v!.toISOString())
        .sort()
        .at(-1);
      if (synced && (!lastSyncedAt || synced > lastSyncedAt)) lastSyncedAt = synced;
      if (row.views === null && !row.detailsSyncedAt) continue;

      const dayKey = date(row.day);
      const acc = byDay.get(dayKey) ?? {
        views: 0,
        hasDetails: false,
        estimatedMinutesWatched: 0,
        subscribersGained: 0,
        subscribersLost: 0,
        likes: 0,
        dislikes: 0,
        comments: 0,
        shares: 0,
      };
      acc.views += Number(row.views ?? 0);
      if (row.detailsSyncedAt) {
        acc.hasDetails = true;
        acc.estimatedMinutesWatched += row.estimatedMinutesWatched ?? 0;
        acc.subscribersGained += Number(row.subscribersGained ?? 0);
        acc.subscribersLost += Number(row.subscribersLost ?? 0);
        acc.likes += Number(row.likes ?? 0);
        acc.dislikes += Number(row.dislikes ?? 0);
        acc.comments += Number(row.comments ?? 0);
        acc.shares += Number(row.shares ?? 0);
        if (!lastDetailDay || dayKey > lastDetailDay) lastDetailDay = dayKey;
      }
      byDay.set(dayKey, acc);
    }

    const sortedDays = Array.from(byDay.keys()).sort();
    const rows: AnalyticsRow[] = sortedDays.map((dayKey) => {
      const acc = byDay.get(dayKey)!;
      return {
        day: dayKey,
        views: acc.views,
        ...(acc.hasDetails
          ? {
              estimatedMinutesWatched: acc.estimatedMinutesWatched,
              subscribersGained: acc.subscribersGained,
              subscribersLost: acc.subscribersLost,
              likes: acc.likes,
              dislikes: acc.dislikes,
              comments: acc.comments,
              shares: acc.shares,
            }
          : {}),
      };
    });

    const anyDetails = rows.some((r) => r.estimatedMinutesWatched !== undefined);
    const totals = {
      views: rows.reduce((s, r) => s + r.views, 0),
      ...(anyDetails
        ? {
            estimatedMinutesWatched: rows.reduce((s, r) => s + (r.estimatedMinutesWatched ?? 0), 0),
            subscribersGained: rows.reduce((s, r) => s + (r.subscribersGained ?? 0), 0),
            subscribersLost: rows.reduce((s, r) => s + (r.subscribersLost ?? 0), 0),
            likes: rows.reduce((s, r) => s + (r.likes ?? 0), 0),
            dislikes: rows.reduce((s, r) => s + (r.dislikes ?? 0), 0),
            comments: rows.reduce((s, r) => s + (r.comments ?? 0), 0),
            shares: rows.reduce((s, r) => s + (r.shares ?? 0), 0),
          }
        : {}),
    };

    return {
      status: 'ready' as const,
      days,
      startDate: !custom && days === 'all' ? (sortedDays[0] ?? null) : start,
      endDate: end,
      lastAvailableDay: sortedDays.at(-1) ?? null,
      metricsLastAvailableDay: lastDetailDay,
      lastSyncedAt,
      rows,
      totals,
    };
  }

  async syncReport(userId: string, channelId: string, days: number | 'all' = 90) {
    const status = await this.connectionStatus(userId, channelId);
    if (status !== 'ready') return { status, days };

    const token = await this.oauth.accessTokenForChannel(userId, channelId);
    if (!token) return { status: 'needs_connection', days };

    // Recheck ownership before requesting private analytics for the selected channel.
    let owned: Response;
    try {
      owned = await fetch(
        'https://www.googleapis.com/youtube/v3/channels?part=id,snippet&mine=true&maxResults=50',
        { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) },
      );
    } catch {
      return { status: 'unavailable', days };
    }
    const ownedPayload = (await owned.json().catch(() => ({}))) as {
      items?: { id: string; snippet?: { publishedAt?: string } }[];
      nextPageToken?: string;
    };
    if (!owned.ok || ownedPayload.nextPageToken || !ownedPayload.items?.some((item) => item.id === channelId)) {
      return { status: 'needs_reconnect', days };
    }

    const { start: recentStart, end } = reportRange(days === 'all' ? 90 : days);
    const publishedAt = ownedPayload.items?.find((item) => item.id === channelId)?.snippet?.publishedAt;
    const requestedStart = days === 'all' && publishedAt && /^\d{4}-\d{2}-\d{2}/.test(publishedAt)
      ? publishedAt.slice(0, 10)
      : days === 'all' ? '2005-01-01' : recentStart;
    const start = requestedStart > end ? end : requestedStart;
    const query = async (requestedMetrics: readonly Metric[]) => {
      const url = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
      url.searchParams.set('ids', `channel==${channelId}`);
      url.searchParams.set('startDate', start);
      url.searchParams.set('endDate', end);
      url.searchParams.set('dimensions', 'day');
      url.searchParams.set('metrics', requestedMetrics.join(','));
      url.searchParams.set('sort', 'day');
      url.searchParams.set('maxResults', '10000');
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) return { status: response.status, rows: null };
      const payload = (await response.json()) as {
        columnHeaders?: { name: string }[];
        rows?: (string | number)[][];
      };
      const headers = payload.columnHeaders?.map((column) => column.name) ?? [];
      if (!headers.includes('day') || !requestedMetrics.every((metric) => headers.includes(metric))) {
        return { status: 502, rows: null };
      }
      return {
        status: 200,
        rows: (payload.rows ?? []).map((raw) =>
          Object.fromEntries(headers.map((name, index) => [name, raw[index]])),
        ),
      };
    };

    // Google truncates a multi-metric report at the last day available for ALL
    // requested metrics. Fetch views alone so a slower engagement metric cannot
    // hide a newer day of views already visible in YouTube Studio.
    let viewReport: Awaited<ReturnType<typeof query>>;
    try {
      viewReport = await query(['views']);
    } catch {
      return { status: 'unavailable', days };
    }
    if (!viewReport.rows) {
      return { status: viewReport.status === 403 ? 'api_not_enabled_or_denied' : 'unavailable', days };
    }
    let detailReport: Awaited<ReturnType<typeof query>> | null = null;
    try {
      detailReport = await query(metrics.filter((metric) => metric !== 'views'));
    } catch {
      // Keep the available view report; do not invent zero values for other metrics.
    }
    const syncedAt = new Date();
    const validDay = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= start && value <= end;
    const count = (value: unknown) => BigInt(Math.trunc(Number(value)));
    for (const row of viewReport.rows) {
      if (!validDay(row.day) || !Number.isFinite(Number(row.views))) continue;
      const day = new Date(String(row.day));
      await this.prisma.youTubeChannelAnalyticsDaily.upsert({
        where: { channelId_day: { channelId, day } },
        create: { channelId, day, views: count(row.views), viewsSyncedAt: syncedAt },
        update: { views: count(row.views), viewsSyncedAt: syncedAt },
      });
    }
    for (const row of detailReport?.rows ?? []) {
      if (!validDay(row.day) || !metrics.slice(1).every((metric) => Number.isFinite(Number(row[metric])))) continue;
      const day = new Date(String(row.day));
      const data = {
        estimatedMinutesWatched: Number(row.estimatedMinutesWatched),
        averageViewDuration: Number(row.averageViewDuration),
        subscribersGained: count(row.subscribersGained),
        subscribersLost: count(row.subscribersLost),
        likes: count(row.likes), dislikes: count(row.dislikes),
        comments: count(row.comments), shares: count(row.shares),
        detailsSyncedAt: syncedAt,
      };
      await this.prisma.youTubeChannelAnalyticsDaily.upsert({
        where: { channelId_day: { channelId, day } },
        create: { channelId, day, ...data }, update: data,
      });
    }
    return this.getReport(userId, channelId, String(days));
  }

  @Cron('15 4 * * *', { timeZone: 'Asia/Ho_Chi_Minh' })
  async syncRecentConnectedChannels() {
    const connections = await this.prisma.youTubeConnection.findMany({
      where: { revokedAt: null }, select: { userId: true, channelId: true },
    });
    const seen = new Set<string>();
    for (const connection of connections) {
      if (seen.has(connection.channelId)) continue;
      seen.add(connection.channelId);
      try {
        await this.syncReport(connection.userId, connection.channelId, 7);
      } catch (error) {
        this.logger.warn(`Analytics sync failed for channel ${connection.channelId}: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    }
  }

}
