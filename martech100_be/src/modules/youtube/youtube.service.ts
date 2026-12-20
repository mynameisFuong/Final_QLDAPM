import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { videoTypeFromDuration } from './youtube-video-type';
import { I18nContext } from 'nestjs-i18n';
import { YouTubeVideoDiscoveredWebhookEvent } from '../webhook-apps/events/youtube-video-discovered.webhook-event';
import type { YouTubeVideoDiscoveredData } from '../webhook-apps/events/youtube-video-discovered.webhook-event';
import { YouTubeCommentsService } from './youtube-comments.service';
import { YouTubeChannelSyncedWebhookEvent } from '../webhook-apps/events/youtube-channel-synced.webhook-event';

type Thumbnail = { url?: string };
type Channel = {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    thumbnails?: Record<string, Thumbnail>;
  };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
  statistics?: {
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    viewCount?: string;
    videoCount?: string;
  };
};
type Video = {
  id: string;
  snippet?: {
    channelId?: string;
    title?: string;
    publishedAt?: string;
    thumbnails?: Record<string, Thumbnail>;
  };
  contentDetails?: { duration?: string };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    dislikeCount?: string;
    commentCount?: string;
  };
};
type ListResult<T> = {
  items?: T[];
  nextPageToken?: string;
  error?: { message?: string };
};

const count = (value?: string) => (value === undefined ? null : BigInt(value));
const thumbnail = (value?: Record<string, Thumbnail>) =>
  value?.high?.url ?? value?.medium?.url ?? value?.default?.url ?? null;

@Injectable()
export class YouTubeService {
  private readonly logger = new Logger(YouTubeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: YouTubeOAuthService,
    private readonly videoDiscoveredWebhook: YouTubeVideoDiscoveredWebhookEvent,
    private readonly comments: YouTubeCommentsService,
    private readonly channelSyncedWebhook: YouTubeChannelSyncedWebhookEvent,
  ) {}

  private async request<T>(
    path: string,
    params: Record<string, string>,
    accessToken?: string | null,
  ): Promise<T> {
    const key = accessToken ? null : process.env.YOUTUBE_API_KEY?.trim();
    if (!accessToken && !key) {
      throw new ServiceUnavailableException(
        'Kênh chưa được kết nối OAuth và backend chưa có YOUTUBE_API_KEY.',
      );
    }
    const url = new URL(`https://www.googleapis.com/youtube/v3/${path}`);
    Object.entries(params).forEach(([name, value]) =>
      url.searchParams.set(name, value),
    );
    if (key) url.searchParams.set('key', key);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BadGatewayException('Không kết nối được YouTube API.');
    }
    const data = (await response.json()) as T & {
      error?: { message?: string };
    };
    if (!response.ok) {
      throw new BadGatewayException(
        data.error?.message ?? `YouTube API lỗi ${response.status}.`,
      );
    }
    return data;
  }

  private async fetchChannel(
    channelId: string,
    accessToken?: string | null,
  ): Promise<Channel> {
    const result = await this.request<ListResult<Channel>>(
      'channels',
      {
        part: 'snippet,statistics,contentDetails',
        id: channelId,
      },
      accessToken,
    );
    const channel = result.items?.find((item) => item.id === channelId);
    if (!channel)
      throw new NotFoundException(
        I18nContext.current()!.t('youtube.publicChannelNotFound'),
      );
    return channel;
  }

  private channelData(channel: Channel) {
    return {
      title: channel.snippet?.title ?? channel.id,
      description: channel.snippet?.description ?? null,
      handle: channel.snippet?.customUrl ?? null,
      thumbnailUrl: thumbnail(channel.snippet?.thumbnails),
      uploadsPlaylistId:
        channel.contentDetails?.relatedPlaylists?.uploads ?? null,
      subscriberCount: channel.statistics?.hiddenSubscriberCount
        ? null
        : count(channel.statistics?.subscriberCount),
      viewCount: count(channel.statistics?.viewCount),
      videoCount: count(channel.statistics?.videoCount),
    };
  }

  async addChannel(channelId: string) {
    const remote = await this.fetchChannel(channelId);
    const channel = await this.prisma.youTubeChannel.upsert({
      where: { id: channelId },
      create: { id: channelId, ...this.channelData(remote) },
      update: this.channelData(remote),
    });
    return this.presentChannel(channel, false);
  }

  async listChannels(userId: string, rawPage?: string, orgId?: string) {
    const page = this.parsePage(rawPage);
    const grants =
      orgId === undefined
        ? undefined
        : await this.prisma.mcpOrganizationSource.findMany({
            where: { orgId, kind: 'YOUTUBE_CHANNEL' },
            select: { sourceId: true },
          });
    const channelWhere =
      grants === undefined
        ? undefined
        : {
            id: { in: grants.map((grant) => grant.sourceId) },
            connections: { some: { userId, revokedAt: null } },
          };
    const [channels, total, connectedTotal, storedVideoTotal] =
      await Promise.all([
        this.prisma.youTubeChannel.findMany({
          ...(channelWhere ? { where: channelWhere } : {}),
          orderBy: { createdAt: 'desc' },
          skip: (page - 1) * 50,
          take: 50,
          include: {
            _count: { select: { videos: { where: { available: true } } } },
            connections: {
              where: { userId, revokedAt: null },
              select: { id: true },
              take: 1,
            },
          },
        }),
        this.prisma.youTubeChannel.count(
          channelWhere ? { where: channelWhere } : undefined,
        ),
        this.prisma.youTubeConnection.count({
          where: {
            userId,
            revokedAt: null,
            ...(channelWhere ? { channel: channelWhere } : {}),
          },
        }),
        this.prisma.youTubeVideo.count({
          where: {
            available: true,
            ...(channelWhere ? { channel: channelWhere } : {}),
          },
        }),
      ]);
    return {
      channels: channels.map((channel) =>
        this.presentChannel(
          channel,
          channel.connections.length > 0,
          channel._count.videos,
        ),
      ),
      page,
      total,
      summary: {
        channelTotal: total,
        connectedChannelTotal: connectedTotal,
        storedVideoTotal,
      },
      hasMore: page * 50 < total,
    };
  }

  private presentChannel(
    channel: {
      id: string;
      title: string;
      description: string | null;
      thumbnailUrl: string | null;
      handle: string | null;
      subscriberCount: bigint | null;
      viewCount: bigint | null;
      videoCount: bigint | null;
      lastSyncedAt: Date | null;
      backfillComplete: boolean;
    },
    connected: boolean,
    storedVideoCount?: number,
  ) {
    return {
      id: channel.id,
      title: channel.title,
      description: channel.description ?? '',
      thumbnail: channel.thumbnailUrl,
      customUrl: channel.handle,
      subscribers: channel.subscriberCount?.toString() ?? null,
      views: channel.viewCount?.toString() ?? null,
      videoCount: channel.videoCount?.toString() ?? null,
      storedVideoCount: storedVideoCount ?? null,
      managementStatus: connected ? 'CONNECTED' : 'PUBLIC_ONLY',
      lastSyncedAt: channel.lastSyncedAt?.toISOString() ?? null,
      backfillComplete: channel.backfillComplete,
    };
  }

  private parsePage(raw?: string) {
    const page = Number(raw ?? '1');
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidPageNumber'),
      );
    }
    return page;
  }

  async channelOptions(rawQuery?: string) {
    const query = rawQuery?.trim() ?? '';
    if (query.length > 100)
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.channelKeywordTooLong'),
      );
    const channels = await this.prisma.youTubeChannel.findMany({
      where: query
        ? {
            OR: [
              { title: { contains: query } },
              { id: { contains: query } },
              { handle: { contains: query } },
            ],
          }
        : undefined,
      orderBy: [{ title: 'asc' }, { id: 'asc' }],
      take: 30,
      select: { id: true, title: true, handle: true },
    });
    return { channels };
  }

  async overviewActivity(rawRecentPage?: string, rawRankingPage?: string) {
    const recentPage = this.parsePage(rawRecentPage);
    const rankingPage = this.parsePage(rawRankingPage);
    const recentPageSize = 5;
    const rankingPageSize = 5;
    const channelSelect = {
      id: true,
      title: true,
      thumbnailUrl: true,
      handle: true,
      videoCount: true,
      viewCount: true,
      subscriberCount: true,
    } satisfies Prisma.YouTubeChannelSelect;
    const [recentVideos, topByVideos, topViewGroups, topBySubscribers] =
      await Promise.all([
        this.prisma.youTubeVideo.findMany({
          where: { available: true },
          orderBy: [{ publishedAt: 'desc' }, { id: 'desc' }],
          skip: (recentPage - 1) * recentPageSize,
          take: recentPageSize + 1,
          include: {
            channel: { select: { id: true, title: true, handle: true } },
          },
        }),
        this.prisma.youTubeChannel.findMany({
          where: { videoCount: { not: null } },
          orderBy: [{ videoCount: 'desc' }, { id: 'asc' }],
          skip: (rankingPage - 1) * rankingPageSize,
          take: rankingPageSize + 1,
          select: channelSelect,
        }),
        this.prisma.youTubeVideo.groupBy({
          by: ['channelId'],
          where: { available: true, viewCount: { not: null } },
          _sum: { viewCount: true },
          orderBy: [{ _sum: { viewCount: 'desc' } }, { channelId: 'asc' }],
          skip: (rankingPage - 1) * rankingPageSize,
          take: rankingPageSize + 1,
        }),
        this.prisma.youTubeChannel.findMany({
          where: { subscriberCount: { not: null } },
          orderBy: [{ subscriberCount: 'desc' }, { id: 'asc' }],
          skip: (rankingPage - 1) * rankingPageSize,
          take: rankingPageSize + 1,
          select: channelSelect,
        }),
      ]);

    const topViewChannelRows = topViewGroups.length
      ? await this.prisma.youTubeChannel.findMany({
          where: {
            id: {
              in: topViewGroups
                .slice(0, rankingPageSize)
                .map((group) => group.channelId),
            },
          },
          select: channelSelect,
        })
      : [];
    const topViewChannelMap = new Map(
      topViewChannelRows.map((channel) => [channel.id, channel]),
    );

    const mapChannel = (channel: (typeof topByVideos)[number]) => ({
      id: channel.id,
      title: channel.title,
      thumbnail: channel.thumbnailUrl,
      handle: channel.handle,
      videos: channel.videoCount?.toString() ?? null,
      views: channel.viewCount?.toString() ?? null,
      subscribers: channel.subscriberCount?.toString() ?? null,
    });

    return {
      recentVideos: recentVideos.slice(0, recentPageSize).map((video) => ({
        id: video.id,
        title: video.title,
        thumbnail: video.thumbnailUrl,
        publishedAt: video.publishedAt?.toISOString() ?? null,
        views: video.viewCount?.toString() ?? null,
        likes: video.likeCount?.toString() ?? null,
        comments: video.commentCount?.toString() ?? null,
        channel: video.channel,
      })),
      recentPage,
      recentHasMore: recentVideos.length > recentPageSize,
      topChannels: {
        videos: topByVideos.slice(0, rankingPageSize).map(mapChannel),
        views: topViewGroups.slice(0, rankingPageSize).flatMap((group) => {
          const channel = topViewChannelMap.get(group.channelId);
          return channel
            ? [
                {
                  ...mapChannel(channel),
                  views: group._sum.viewCount?.toString() ?? '0',
                },
              ]
            : [];
        }),
        subscribers: topBySubscribers.slice(0, rankingPageSize).map(mapChannel),
      },
      rankingPage,
      topHasMore: {
        videos: topByVideos.length > rankingPageSize,
        views: topViewGroups.length > rankingPageSize,
        subscribers: topBySubscribers.length > rankingPageSize,
      },
    };
  }

  async listVideos(
    channelId: string | undefined,
    rawPage?: string,
    rawType?: string,
    rawSort?: string,
    rawQuery?: string,
    userId?: string,
    rawDateFrom?: string,
    rawDateTo?: string,
    rawMinViews?: string,
  ) {
    const page = this.parsePage(rawPage);
    if (channelId) {
      const channel = await this.prisma.youTubeChannel.findUnique({
        where: { id: channelId },
        select: { id: true },
      });
      if (!channel)
        throw new NotFoundException(
          I18nContext.current()!.t('youtube.channelNotAdded'),
        );
    }
    const type = rawType ?? 'all';
    const sort = rawSort ?? 'newest';
    const query = rawQuery?.trim() ?? '';
    const dateFrom = rawDateFrom?.trim();
    const dateTo = rawDateTo?.trim();
    const minViewsNum = rawMinViews?.trim() ? Number(rawMinViews) : undefined;
    const isoDayRe = /^\d{4}-\d{2}-\d{2}$/;
    if (
      !['all', 'video', 'shorts', 'unknown'].includes(type) ||
      !['newest', 'oldest', 'views', 'engagement'].includes(sort) ||
      query.length > 100 ||
      (dateFrom && !isoDayRe.test(dateFrom)) ||
      (dateTo && !isoDayRe.test(dateTo)) ||
      (minViewsNum !== undefined &&
        (!Number.isFinite(minViewsNum) || minViewsNum < 0))
    ) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidVideoFilter'),
      );
    }
    const publishedAtFilter: Prisma.DateTimeNullableFilter | undefined =
      dateFrom || dateTo
        ? {
            ...(dateFrom ? { gte: new Date(`${dateFrom}T00:00:00.000Z`) } : {}),
            ...(dateTo ? { lte: new Date(`${dateTo}T23:59:59.999Z`) } : {}),
          }
        : undefined;
    const where: Prisma.YouTubeVideoWhereInput = {
      available: true,
      ...(channelId ? { channelId } : {}),
      ...(type !== 'all' ? { contentType: type.toUpperCase() } : {}),
      ...(query ? { title: { contains: query } } : {}),
      ...(publishedAtFilter ? { publishedAt: publishedAtFilter } : {}),
      ...(minViewsNum && minViewsNum > 0
        ? { viewCount: { gte: BigInt(Math.floor(minViewsNum)) } }
        : {}),
    };
    const orderBy: Prisma.YouTubeVideoOrderByWithRelationInput[] =
      sort === 'oldest'
        ? [{ publishedAt: 'asc' }, { id: 'asc' }]
        : sort === 'views'
          ? [{ viewCount: 'desc' }, { id: 'desc' }]
          : sort === 'engagement'
            ? [{ likeCount: 'desc' }, { commentCount: 'desc' }, { id: 'desc' }]
            : [{ publishedAt: 'desc' }, { id: 'desc' }];
    const [videos, total, connections] = await Promise.all([
      this.prisma.youTubeVideo.findMany({
        where,
        orderBy,
        skip: (page - 1) * 24,
        take: 24,
        include: { channel: { select: { title: true } } },
      }),
      this.prisma.youTubeVideo.count({ where }),
      userId
        ? this.prisma.youTubeConnection.findMany({
            where: { userId, revokedAt: null },
            select: { channelId: true },
          })
        : Promise.resolve([]),
    ]);
    const ownedChannelIds = new Set(
      connections.map((connection) => connection.channelId),
    );
    return {
      videos: videos.map((video) => ({
        id: video.id,
        title: video.title,
        channelId: video.channelId,
        channelTitle: video.channel.title,
        contentType: video.contentType,
        thumbnail: video.thumbnailUrl,
        publishedAt: video.publishedAt?.toISOString() ?? null,
        duration: video.duration,
        views: video.viewCount?.toString() ?? null,
        likes: video.likeCount?.toString() ?? null,
        dislikes: ownedChannelIds.has(video.channelId)
          ? (video.dislikeCount?.toString() ?? null)
          : null,
        comments: video.commentCount?.toString() ?? null,
      })),
      page,
      total,
      hasMore: page * 24 < total,
    };
  }

  async syncAllChannels(userId: string) {
    const channels = await this.prisma.youTubeChannel.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, title: true },
    });
    const failed: Array<{ channelId: string; title: string; error: string }> =
      [];
    let synced = 0;
    for (const channel of channels) {
      try {
        await this.syncChannel(channel.id, userId);
        synced += 1;
      } catch (caught) {
        failed.push({
          channelId: channel.id,
          title: channel.title,
          error:
            caught instanceof Error ? caught.message : 'Đồng bộ kênh thất bại.',
        });
      }
    }
    return { total: channels.length, synced, failed };
  }

  async getGrowth(userId: string, rawFrom?: string, rawTo?: string) {
    const isoDayRe = /^\d{4}-\d{2}-\d{2}$/;
    const today = new Date();
    const toIso = (d: Date) => d.toISOString().slice(0, 10);
    const defaultTo = toIso(today);
    const defaultFromDate = new Date(today);
    defaultFromDate.setUTCDate(defaultFromDate.getUTCDate() - 29);
    const from =
      rawFrom && isoDayRe.test(rawFrom.trim())
        ? rawFrom.trim()
        : toIso(defaultFromDate);
    const to =
      rawTo && isoDayRe.test(rawTo.trim()) ? rawTo.trim() : defaultTo;
    if (from > to) {
      throw new BadRequestException('Ngày bắt đầu phải trước ngày kết thúc.');
    }

    const fromDate = new Date(`${from}T00:00:00.000Z`);
    const toDate = new Date(`${to}T23:59:59.999Z`);
    const spanDays =
      Math.max(
        1,
        Math.round(
          (new Date(`${to}T00:00:00.000Z`).getTime() - fromDate.getTime()) /
            86_400_000,
        ) + 1,
      );
    const prevToDate = new Date(fromDate.getTime() - 1);
    const prevFromDate = new Date(fromDate);
    prevFromDate.setUTCDate(prevFromDate.getUTCDate() - spanDays);
    const prevFrom = toIso(prevFromDate);
    const prevTo = toIso(prevToDate);

    const [channels, connections, videos, bounds] = await Promise.all([
      this.prisma.youTubeChannel.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          title: true,
          handle: true,
          thumbnailUrl: true,
          subscriberCount: true,
          lastSyncedAt: true,
        },
      }),
      this.prisma.youTubeConnection.findMany({
        where: { userId, revokedAt: null },
        select: { channelId: true },
      }),
      this.prisma.youTubeVideo.findMany({
        where: {
          available: true,
          publishedAt: { gte: prevFromDate, lte: toDate },
        },
        select: {
          channelId: true,
          publishedAt: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
        },
      }),
      this.prisma.youTubeVideo.aggregate({
        where: { available: true },
        _min: { publishedAt: true },
        _max: { publishedAt: true },
      }),
    ]);

    const connectedSet = new Set(connections.map((c) => c.channelId));
    const emptyMetrics = () => ({
      videos: 0,
      views: 0,
      interactions: 0,
      comments: 0,
      likes: 0,
      shares: 0,
      avgViews: 0,
      engagementRate: null as number | null,
    });
    const finalize = (m: ReturnType<typeof emptyMetrics>) => ({
      ...m,
      avgViews: m.videos > 0 ? Math.round(m.views / m.videos) : 0,
      engagementRate:
        m.views > 0
          ? Math.round((m.interactions / m.views) * 10000) / 100
          : null,
    });

    let currentVideoRows = 0;
    let previousVideoRows = 0;

    type Acc = {
      current: ReturnType<typeof emptyMetrics>;
      previous: ReturnType<typeof emptyMetrics>;
      days: Map<string, ReturnType<typeof emptyMetrics>>;
    };
    const byChannel = new Map<string, Acc>();
    for (const ch of channels) {
      byChannel.set(ch.id, {
        current: emptyMetrics(),
        previous: emptyMetrics(),
        days: new Map(),
      });
    }

    for (const video of videos) {
      const acc = byChannel.get(video.channelId);
      if (!acc || !video.publishedAt) continue;
      const views = Number(video.viewCount ?? 0);
      const likes = Number(video.likeCount ?? 0);
      const comments = Number(video.commentCount ?? 0);
      const interactions = likes + comments;

      if (video.publishedAt >= fromDate) {
        currentVideoRows += 1;
        acc.current.videos += 1;
        acc.current.views += views;
        acc.current.likes += likes;
        acc.current.comments += comments;
        acc.current.interactions += interactions;

        const dayKey = toIso(video.publishedAt);
        const dayAcc = acc.days.get(dayKey) ?? emptyMetrics();
        dayAcc.videos += 1;
        dayAcc.views += views;
        dayAcc.likes += likes;
        dayAcc.comments += comments;
        dayAcc.interactions += interactions;
        acc.days.set(dayKey, dayAcc);
      } else {
        previousVideoRows += 1;
        acc.previous.videos += 1;
        acc.previous.views += views;
        acc.previous.likes += likes;
        acc.previous.comments += comments;
        acc.previous.interactions += interactions;
      }
    }

    const lastSyncedAt = channels.reduce<string | null>((latest, ch) => {
      const iso = ch.lastSyncedAt?.toISOString();
      return iso && (!latest || iso > latest) ? iso : latest;
    }, null);

    const accounts = channels
      .map((ch) => {
        const acc = byChannel.get(ch.id)!;
        const current = finalize(acc.current);
        const previous = finalize(acc.previous);
        const timeline = Array.from(acc.days.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([day, m]) => ({ date: day, ...finalize(m) }));
        return {
          channelId: ch.id,
          displayName: ch.title,
          handle: ch.handle,
          avatarUrl: ch.thumbnailUrl,
          managementStatus: connectedSet.has(ch.id)
            ? ('CONNECTED' as const)
            : ('PUBLIC_ONLY' as const),
          subscribers: ch.subscriberCount?.toString() ?? null,
          lastSyncedAt: ch.lastSyncedAt?.toISOString() ?? null,
          activeDays: acc.days.size,
          current,
          previous,
          change: {
            videos: current.videos - previous.videos,
            views: current.views - previous.views,
            interactions: current.interactions - previous.interactions,
            comments: current.comments - previous.comments,
            likes: current.likes - previous.likes,
            shares: 0,
          },
          timeline,
        };
      })
      .sort(
        (a, b) =>
          b.current.views - a.current.views ||
          b.current.videos - a.current.videos ||
          a.displayName.localeCompare(b.displayName, 'vi'),
      );

    return {
      source: 'database' as const,
      basis: 'video_published_at' as const,
      range: { from, to },
      previousRange: { from: prevFrom, to: prevTo },
      storage: {
        currentVideoRows,
        previousVideoRows,
        firstPublishedAt: bounds._min.publishedAt?.toISOString() ?? null,
        lastPublishedAt: bounds._max.publishedAt?.toISOString() ?? null,
        lastSyncedAt,
      },
      accounts,
    };
  }

  /// One bounded page per request: a channel with many videos is backfilled
  /// incrementally instead of exhausting daily API quota on one click.
  async syncChannel(channelId: string, userId: string) {
    const existing = await this.prisma.youTubeChannel.findUnique({
      where: { id: channelId },
    });
    if (!existing)
      throw new NotFoundException(
        I18nContext.current()!.t('youtube.channelNotAdded'),
      );
    const accessToken = await this.oauth.accessTokenForChannel(
      userId,
      channelId,
    );
    const remote = await this.fetchChannel(channelId, accessToken);
    const playlistId = remote.contentDetails?.relatedPlaylists?.uploads;
    if (!playlistId) {
      throw new BadGatewayException('Kênh không có danh sách video công khai.');
    }
    const playlist = await this.request<
      ListResult<{ contentDetails?: { videoId?: string } }>
    >(
      'playlistItems',
      {
        part: 'contentDetails',
        playlistId,
        maxResults: '50',
        ...(!existing.backfillComplete && existing.backfillPageToken
          ? { pageToken: existing.backfillPageToken }
          : {}),
      },
      accessToken,
    );
    const ids = (playlist.items ?? [])
      .map((item) => item.contentDetails?.videoId)
      .filter((id): id is string => Boolean(id));
    const details = ids.length
      ? await this.request<ListResult<Video>>(
          'videos',
          {
            part: 'snippet,statistics,contentDetails',
            id: ids.join(','),
          },
          accessToken,
        )
      : { items: [] };
    const verifiedAt = new Date();
    const commentCandidates: { videoId: string; count: bigint | null }[] = [];
    const zeroCommentNewIds: string[] = [];
    const discoveredVideos: YouTubeVideoDiscoveredData[] = [];
    for (const video of details.items ?? []) {
      if (video.snippet?.channelId !== channelId) continue;
      const previous = await this.prisma.youTubeVideo.findUnique({
        where: { id: video.id },
        select: {
          commentCount: true,
          commentWatch: { select: { commentCount: true } },
        },
      });
      const data = {
        channelId,
        title: video.snippet?.title ?? video.id,
        thumbnailUrl: thumbnail(video.snippet?.thumbnails),
        publishedAt: video.snippet?.publishedAt
          ? new Date(video.snippet.publishedAt)
          : null,
        duration: video.contentDetails?.duration ?? null,
        contentType: videoTypeFromDuration(video.contentDetails?.duration),
        viewCount: count(video.statistics?.viewCount),
        likeCount: count(video.statistics?.likeCount),
        dislikeCount: accessToken
          ? count(video.statistics?.dislikeCount)
          : null,
        commentCount: count(video.statistics?.commentCount),
        available: true,
        lastVerifiedAt: verifiedAt,
      };
      let created = false;
      if (!previous) {
        try {
          await this.prisma.youTubeVideo.create({
            data: { id: video.id, ...data },
          });
          created = true;
        } catch (error) {
          if (!(
            error instanceof Prisma.PrismaClientKnownRequestError &&
            error.code === 'P2002'
          ))
            throw error;
        }
      }
      if (!created) {
        await this.prisma.youTubeVideo.update({
          where: { id: video.id },
          data: {
            ...data,
            dislikeCount: accessToken ? data.dislikeCount : undefined,
            contentType: undefined,
          },
        });
      }
      if (created && existing.backfillComplete) {
        discoveredVideos.push({
          channelId,
          videoId: video.id,
          title: data.title,
          publishedAt: data.publishedAt?.toISOString() ?? null,
          url: `https://www.youtube.com/watch?v=${video.id}`,
        });
      }
      if (created && data.commentCount === 0n) zeroCommentNewIds.push(video.id);
      if (
        accessToken &&
        (!previous?.commentWatch ||
          previous.commentWatch.commentCount !== data.commentCount)
      ) {
        commentCandidates.push({ videoId: video.id, count: data.commentCount });
      }
    }
    if (zeroCommentNewIds.length) {
      try {
        await this.prisma.youTubeCommentWatch.createMany({
          data: zeroCommentNewIds.map((videoId) => ({
            videoId,
            commentCount: 0n,
          })),
          skipDuplicates: true,
        });
      } catch (error) {
        this.logger.warn(
          `YouTube comment watch setup failed: ${String(error)}`,
        );
      }
    }

    // Recheck one bounded batch of cached videos on every authorized sync.
    // Missing resources are retained in DB but excluded from dashboard/listing.
    let unavailable = 0;
    if (accessToken) {
      const candidates = await this.prisma.youTubeVideo.findMany({
        where: { channelId },
        orderBy: [{ lastVerifiedAt: 'asc' }, { id: 'asc' }],
        take: 50,
        select: {
          id: true,
          contentType: true,
          commentWatch: { select: { commentCount: true } },
        },
      });
      if (candidates.length) {
        const checked = await this.request<ListResult<Video>>(
          'videos',
          {
            part: 'snippet,statistics,contentDetails',
            id: candidates.map((candidate) => candidate.id).join(','),
          },
          accessToken,
        );
        const found = new Map(
          (checked.items ?? []).map((video) => [video.id, video]),
        );
        for (const candidate of candidates) {
          const video = found.get(candidate.id);
          const available = Boolean(
            video && video.snippet?.channelId === channelId,
          );
          if (!available) unavailable += 1;
          if (
            available &&
            video &&
            !commentCandidates.some((item) => item.videoId === candidate.id)
          ) {
            const remoteCommentCount = count(video.statistics?.commentCount);
            if (
              !candidate.commentWatch ||
              candidate.commentWatch.commentCount !== remoteCommentCount
            ) {
              commentCandidates.push({
                videoId: candidate.id,
                count: remoteCommentCount,
              });
            }
          }
          await this.prisma.youTubeVideo.update({
            where: { id: candidate.id },
            data: {
              available,
              lastVerifiedAt: verifiedAt,
              ...(available && video
                ? {
                    title: video.snippet?.title ?? video.id,
                    thumbnailUrl: thumbnail(video.snippet?.thumbnails),
                    viewCount: count(video.statistics?.viewCount),
                    likeCount: count(video.statistics?.likeCount),
                    dislikeCount: count(video.statistics?.dislikeCount),
                    commentCount: count(video.statistics?.commentCount),
                    ...(candidate.contentType === 'UNKNOWN'
                      ? {
                          contentType: videoTypeFromDuration(
                            video.contentDetails?.duration,
                          ),
                        }
                      : {}),
                  }
                : {}),
            },
          });
        }
      }
    }
    await this.prisma.youTubeChannel.update({
      where: { id: channelId },
      data: {
        ...this.channelData(remote),
        backfillPageToken: existing.backfillComplete
          ? null
          : (playlist.nextPageToken ?? null),
        backfillComplete: existing.backfillComplete || !playlist.nextPageToken,
        lastSyncedAt: new Date(),
      },
    });
    if (discoveredVideos.length) {
      try {
        if (await this.videoDiscoveredWebhook.hasSubscribers(userId)) {
          for (let offset = 0; offset < discoveredVideos.length; offset += 5) {
            await Promise.all(
              discoveredVideos.slice(offset, offset + 5).map(async (data) => {
                try {
                  await this.videoDiscoveredWebhook.emit(userId, data);
                } catch (error) {
                  this.logger.warn(
                    `YouTube video webhook failed for ${data.videoId}: ${String(error)}`,
                  );
                }
              }),
            );
          }
        }
      } catch (error) {
        this.logger.warn(
          `YouTube video webhook subscription check failed: ${String(error)}`,
        );
      }
    }
    if (accessToken && commentCandidates.length) {
      try {
        if (await this.comments.hasWebhookSubscribers(userId)) {
          // Keep YouTube requests bounded; one sync page contains at most 50 videos.
          for (let offset = 0; offset < commentCandidates.length; offset += 5) {
            await Promise.all(
              commentCandidates
                .slice(offset, offset + 5)
                .map(async (candidate) => {
                  try {
                    await this.comments.observeLatest(
                      userId,
                      channelId,
                      candidate.videoId,
                      accessToken,
                      candidate.count,
                    );
                  } catch (error) {
                    this.logger.warn(
                      `YouTube comment scan failed for ${candidate.videoId}: ${String(error)}`,
                    );
                  }
                }),
            );
          }
        }
      } catch (error) {
        this.logger.warn(
          `YouTube comment webhook subscription check failed: ${String(error)}`,
        );
      }
    }
    const result = {
      synced: details.items?.length ?? 0,
      unavailable,
      backfillComplete: existing.backfillComplete || !playlist.nextPageToken,
    };
    try {
      await this.channelSyncedWebhook.emit(userId, { channelId, ...result });
    } catch (error) {
      this.logger.warn(
        `YouTube sync webhook failed for ${channelId}: ${String(error)}`,
      );
    }
    return result;
  }
}
