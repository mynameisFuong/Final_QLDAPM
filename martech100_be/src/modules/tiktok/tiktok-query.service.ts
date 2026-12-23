import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TikTokAccount, TikTokVideo, UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { TikTokAccessService } from './tiktok-access.service';
import { vietnamSnapshotDate } from './tiktok-snapshot-date';
import { I18nContext } from 'nestjs-i18n';

export type TikTokActor = { id: string; role: UserRole };
type AccountOwner = { id: string; username: string; email: string } | null;
export type TikTokVideoFilters = {
  cursor?: number;
  accountOpenId?: string;
  query?: string;
  contentType?: 'VIDEO' | 'PHOTO';
  sourceType?: 'POST' | 'STORY';
  from?: string;
  to?: string;
  minViews?: number;
  sort?:
    | 'newest'
    | 'oldest'
    | 'views'
    | 'engagement'
    | 'likes'
    | 'comments'
    | 'shares';
};

export function scopesOf(account: TikTokAccount) {
  return Array.isArray(account.scopes)
    ? account.scopes.filter(
        (scope): scope is string => typeof scope === 'string',
      )
    : [];
}

export function publicAccount(account: TikTokAccount, owner?: AccountOwner) {
  return {
    openId: account.openId,
    orgId: account.orgId,
    unionId: account.unionId ?? undefined,
    displayName: account.displayName,
    avatarUrl: account.avatarUrl ?? undefined,
    connectionType: account.connectionType,
    publicUsername: account.publicUsername ?? undefined,
    publicChannelUrl: account.publicChannelUrl ?? undefined,
    followerCount:
      account.followerCount === null
        ? undefined
        : Number(account.followerCount),
    followingCount:
      account.followingCount === null
        ? undefined
        : Number(account.followingCount),
    likesCount:
      account.likesCount === null ? undefined : Number(account.likesCount),
    videoCount:
      account.videoCount === null ? undefined : Number(account.videoCount),
    scopes: scopesOf(account),
    accessExpiresAt: account.accessExpiresAt?.toISOString(),
    refreshExpiresAt: account.refreshExpiresAt?.toISOString(),
    connectedAt: account.connectedAt.toISOString(),
    updatedAt: account.updatedAt.toISOString(),
    lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
    lastSyncStatus: account.lastSyncStatus,
    lastSyncError: account.lastSyncError,
    ...(owner !== undefined ? { admin: owner } : {}),
  };
}

export function publicVideo(video: TikTokVideo) {
  return {
    id: video.videoId,
    title: video.title ?? undefined,
    video_description: video.description ?? undefined,
    share_url: video.shareUrl ?? undefined,
    cover_image_url: video.coverImageUrl ?? undefined,
    embed_link: video.embedLink ?? undefined,
    has_media: Boolean(video.playUrl),
    has_music: Boolean(video.musicUrl),
    music_title: video.musicTitle ?? undefined,
    music_author: video.musicAuthor ?? undefined,
    content_type: video.contentType,
    source_type: video.sourceType,
    image_urls: Array.isArray(video.imageUrls)
      ? video.imageUrls.filter((url): url is string => typeof url === 'string')
      : [],
    create_time: video.publishedAt
      ? Math.floor(video.publishedAt.getTime() / 1000)
      : undefined,
    duration: video.duration ?? undefined,
    height: video.height ?? undefined,
    width: video.width ?? undefined,
    is_aigc: video.isAigc ?? undefined,
    view_count: video.views === null ? undefined : Number(video.views),
    like_count: video.likes === null ? undefined : Number(video.likes),
    comment_count: video.comments === null ? undefined : Number(video.comments),
    share_count: video.shares === null ? undefined : Number(video.shares),
    syncedAt: video.syncedAt.toISOString(),
  };
}

function vietnameseDayStart(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  const calendarDay = new Date(Date.UTC(year, month - 1, day));
  if (calendarDay.toISOString().slice(0, 10) !== value)
    throw new BadRequestException(
      I18nContext.current()?.t('tiktok.invalidReportDate') ??
        'Ngày báo cáo không hợp lệ.',
    );
  return new Date(calendarDay.getTime() - 7 * 60 * 60 * 1000);
}

function vietnameseCalendarDay(value: Date): string {
  return vietnamSnapshotDate(value).toISOString().slice(0, 10);
}

@Injectable()
export class TikTokQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: TikTokAccessService,
  ) {}

  async accounts(actor?: TikTokActor, adminId?: string) {
    const ownership = await this.access.accountWhere(actor, adminId);
    const rows = await this.prisma.tikTokAccount.findMany({
      where: ownership,
      include: {
        connectedBy: { select: { id: true, username: true, email: true } },
      },
      orderBy: { displayName: 'asc' },
    });
    return rows.map((account) => publicAccount(account, account.connectedBy));
  }

  async account(openId: string, actor?: TikTokActor) {
    const ownership = await this.access.accountWhere(actor);
    const account = await this.prisma.tikTokAccount.findFirst({
      where: { openId, ...ownership },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    return account;
  }

  async videos(openId: string, actor: TikTokActor, cursor = 0) {
    const account = await this.account(openId, actor);
    const rows = await this.prisma.tikTokVideo.findMany({
      where: { accountId: account.id },
      orderBy: [{ publishedAt: 'desc' }, { videoId: 'asc' }],
      skip: cursor,
      take: 21,
    });
    return {
      videos: rows.slice(0, 20).map(publicVideo),
      cursor: rows.length > 20 ? cursor + 20 : undefined,
      hasMore: rows.length > 20,
      lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
      source: 'database',
    };
  }

  async allVideos(actor: TikTokActor, filters: TikTokVideoFilters = {}) {
    const cursor = filters.cursor ?? 0;
    if (Boolean(filters.from) !== Boolean(filters.to))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.needFromAndToDates'),
      );
    const start = filters.from ? vietnameseDayStart(filters.from) : undefined;
    const endExclusive = filters.to
      ? new Date(vietnameseDayStart(filters.to).getTime() + 86_400_000)
      : undefined;
    if (start && endExclusive && start >= endExclusive)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.fromMustBeBeforeTo'),
      );

    const accountWhere = await this.access.accountWhere(actor);
    const query = filters.query?.trim();
    const where: Prisma.TikTokVideoWhereInput = {
      AND: [
        {
          account: {
            ...accountWhere,
            ...(filters.accountOpenId ? { openId: filters.accountOpenId } : {}),
          },
        },
        ...(query
          ? [
              {
                OR: [
                  { title: { contains: query } },
                  { description: { contains: query } },
                  { account: { displayName: { contains: query } } },
                  { account: { publicUsername: { contains: query } } },
                ],
              } satisfies Prisma.TikTokVideoWhereInput,
            ]
          : []),
      ],
      ...(filters.contentType ? { contentType: filters.contentType } : {}),
      ...(filters.sourceType ? { sourceType: filters.sourceType } : {}),
      ...(start && endExclusive
        ? { publishedAt: { gte: start, lt: endExclusive } }
        : {}),
      ...(filters.minViews !== undefined
        ? { views: { gte: BigInt(filters.minViews) } }
        : {}),
    };
    const orderBy: Prisma.TikTokVideoOrderByWithRelationInput[] =
      filters.sort === 'oldest'
        ? [{ publishedAt: 'asc' }, { videoId: 'asc' }]
        : filters.sort === 'views'
          ? [{ views: 'desc' }, { publishedAt: 'desc' }]
          : filters.sort === 'likes'
            ? [{ likes: 'desc' }, { publishedAt: 'desc' }]
            : filters.sort === 'comments'
              ? [{ comments: 'desc' }, { publishedAt: 'desc' }]
              : filters.sort === 'shares'
                ? [{ shares: 'desc' }, { publishedAt: 'desc' }]
                : [{ publishedAt: 'desc' }, { videoId: 'asc' }];
    // Resolve authorized account IDs through the same tenant policy used by
    // Prisma reads. Raw SQL is only needed for ordering by a computed sum.
    let rankedIds: string[] | undefined;
    if (filters.sort === 'engagement') {
      const allowedAccounts = await this.prisma.tikTokAccount.findMany({
        where: {
          ...accountWhere,
          ...(filters.accountOpenId ? { openId: filters.accountOpenId } : {}),
        },
        select: { id: true, displayName: true, publicUsername: true },
      });
      if (!allowedAccounts.length)
        return { videos: [], total: 0, cursor: undefined, hasMore: false };
      const conditions = [
        Prisma.sql`v.account_id IN (${Prisma.join(allowedAccounts.map((a) => a.id))})`,
      ];
      if (query) {
        const needle = `%${query}%`;
        conditions.push(Prisma.sql`(v.title LIKE ${needle} OR v.description LIKE ${needle} OR EXISTS (
          SELECT 1 FROM tiktok_accounts a WHERE a.id = v.account_id
          AND (a.display_name LIKE ${needle} OR a.public_username LIKE ${needle})
        ))`);
      }
      if (filters.contentType)
        conditions.push(Prisma.sql`v.content_type = ${filters.contentType}`);
      if (filters.sourceType)
        conditions.push(Prisma.sql`v.source_type = ${filters.sourceType}`);
      if (start && endExclusive)
        conditions.push(
          Prisma.sql`v.published_at >= ${start} AND v.published_at < ${endExclusive}`,
        );
      if (filters.minViews !== undefined)
        conditions.push(Prisma.sql`v.views >= ${filters.minViews}`);
      const ranked = await this.prisma.$queryRaw<
        Array<{ id: string }>
      >(Prisma.sql`
        SELECT v.id FROM tiktok_videos v WHERE ${Prisma.join(conditions, ' AND ')}
        ORDER BY (COALESCE(v.likes, 0) + COALESCE(v.comments, 0) + COALESCE(v.shares, 0)) DESC,
          v.published_at DESC, v.id ASC
        LIMIT 25 OFFSET ${cursor}
      `);
      rankedIds = ranked.map((row) => row.id);
    }
    const [rows, total] = await Promise.all([
      this.prisma.tikTokVideo.findMany({
        where: rankedIds ? { AND: [where, { id: { in: rankedIds } }] } : where,
        include: {
          account: {
            include: {
              connectedBy: {
                select: { id: true, username: true, email: true },
              },
            },
          },
        },
        orderBy,
        skip: rankedIds ? 0 : cursor,
        take: 25,
      }),
      this.prisma.tikTokVideo.count({ where }),
    ]);
    if (rankedIds) {
      const rank = new Map(rankedIds.map((id, index) => [id, index]));
      rows.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    }
    return {
      videos: rows.slice(0, 24).map((video) => ({
        ...publicVideo(video),
        account: publicAccount(video.account, video.account.connectedBy),
      })),
      cursor: rows.length > 24 ? cursor + 24 : undefined,
      hasMore: rows.length > 24,
      total,
      source: 'database',
    };
  }

  async video(openId: string, videoId: string, actor: TikTokActor) {
    const account = await this.account(openId, actor);
    const video = await this.prisma.tikTokVideo.findUnique({
      where: { accountId_videoId: { accountId: account.id, videoId } },
    });
    if (!video)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.contentNotFound'),
      );
    return { account, video };
  }

  async getHubSummary(actor: TikTokActor) {
    const accountWhere = await this.access.accountWhere(actor);
    const [accountCount, videos] = await Promise.all([
      this.prisma.tikTokAccount.count({ where: accountWhere }),
      this.prisma.tikTokVideo.aggregate({
        where: {
          account: accountWhere,
          sourceType: 'POST',
          publishedAt: { gte: new Date(Date.now() - 365 * 86_400_000) },
        },
        _count: { _all: true },
        _sum: { comments: true },
      }),
    ]);
    return {
      accountCount,
      videoCount: videos._count._all,
      comments: Number(videos._sum.comments ?? 0),
    };
  }

  async marketing(
    actor: TikTokActor,
    days: number,
    from?: string,
    to?: string,
    adminId?: string,
  ) {
    if (Boolean(from) !== Boolean(to))
      throw new BadRequestException(
        I18nContext.current()?.t('tiktok.needFromAndToDates') ??
          'Cần chọn cả ngày bắt đầu và ngày kết thúc.',
      );
    const cutoff = from
      ? vietnameseDayStart(from)
      : new Date(Date.now() - days * 86_400_000);
    const endExclusive = to
      ? new Date(vietnameseDayStart(to).getTime() + 86_400_000)
      : null;
    if (endExclusive && cutoff >= endExclusive)
      throw new BadRequestException(
        I18nContext.current()?.t('tiktok.fromMustBeBeforeTo') ??
          'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
      );
    const accountWhere = await this.access.accountWhere(actor, adminId);
    const accounts = await this.prisma.tikTokAccount.findMany({
      where: accountWhere,
      include: {
        connectedBy: { select: { id: true, username: true, email: true } },
      },
      orderBy: { displayName: 'asc' },
    });
    const rows = await this.prisma.tikTokVideo.findMany({
      where: {
        account: accountWhere,
        sourceType: 'POST',
        publishedAt: endExclusive
          ? { gte: cutoff, lt: endExclusive }
          : { gte: cutoff },
      },
      include: {
        account: {
          include: {
            connectedBy: { select: { id: true, username: true, email: true } },
          },
        },
      },
      orderBy: [{ publishedAt: 'desc' }, { videoId: 'asc' }],
    });
    const videos = rows.map((video) => ({
      ...publicVideo(video),
      accountOpenId: video.account.openId,
      accountName: video.account.displayName,
      accountAvatarUrl: video.account.avatarUrl ?? undefined,
      admin: video.account.connectedBy,
    }));
    const accountsById = new Map(
      accounts.map((account) => [account.id, account]),
    );
    const timelineByAccountAndPublishedDay = new Map<
      string,
      {
        accountId: string;
        date: string;
        videoCount: number;
        views: number;
        likes: number;
        comments: number;
        shares: number;
      }
    >();
    for (const video of rows) {
      if (!video.publishedAt) continue;
      const date = vietnameseCalendarDay(video.publishedAt);
      const key = `${video.accountId}:${date}`;
      const point = timelineByAccountAndPublishedDay.get(key) ?? {
        accountId: video.accountId,
        date,
        videoCount: 0,
        views: 0,
        likes: 0,
        comments: 0,
        shares: 0,
      };
      point.videoCount += 1;
      point.views += Number(video.views ?? 0);
      point.likes += Number(video.likes ?? 0);
      point.comments += Number(video.comments ?? 0);
      point.shares += Number(video.shares ?? 0);
      timelineByAccountAndPublishedDay.set(key, point);
    }
    const metricsTimeline = [...timelineByAccountAndPublishedDay.values()]
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.accountId.localeCompare(b.accountId),
      )
      .flatMap((point) => {
        const account = accountsById.get(point.accountId);
        if (!account) return [];
        return [
          {
            date: point.date,
            accountOpenId: account.openId,
            accountName: account.displayName,
            videoCount: point.videoCount,
            views: point.views,
            likes: point.likes,
            comments: point.comments,
            shares: point.shares,
            interactions: point.likes + point.comments + point.shares,
            capturedAt: null,
          },
        ];
      });
    const accountStats = await Promise.all(
      accounts
        .filter((account) => account.followerCount !== null)
        .map(async (account) => {
          const baseline = await this.prisma.tikTokFollowerSnapshot.findFirst({
            where: { accountId: account.id, capturedAt: { lte: cutoff } },
            orderBy: { capturedAt: 'desc' },
          });
          const current = await this.prisma.tikTokFollowerSnapshot.findFirst({
            where: { accountId: account.id },
            orderBy: { capturedAt: 'desc' },
          });
          return {
            openId: account.openId,
            accountName: account.displayName,
            admin: account.connectedBy,
            followerCount: Number(account.followerCount),
            followingCount: Number(account.followingCount ?? 0),
            likesCount: Number(account.likesCount ?? 0),
            videoCount: Number(account.videoCount ?? 0),
            growth:
              (!endExclusive || endExclusive.getTime() > Date.now()) &&
              baseline &&
              current &&
              baseline.id !== current.id
                ? {
                    change: Number(
                      current.followerCount - baseline.followerCount,
                    ),
                    baselineAt: baseline.capturedAt.toISOString(),
                    currentAt: current.capturedAt.toISOString(),
                  }
                : null,
          };
        }),
    );
    const total = (
      key: 'view_count' | 'like_count' | 'comment_count' | 'share_count',
    ) => videos.reduce((sum, video) => sum + (video[key] ?? 0), 0);
    const views = total('view_count');
    const likes = total('like_count');
    const comments = total('comment_count');
    const shares = total('share_count');
    return {
      source: 'database',
      periodDays: endExclusive
        ? Math.round((endExclusive.getTime() - cutoff.getTime()) / 86_400_000)
        : days,
      range: from && to ? { from, to } : null,
      accounts: accounts.map((account) =>
        publicAccount(account, account.connectedBy),
      ),
      videos,
      metricsTimeline,
      accountStats,
      summary: {
        accountCount: accounts.length,
        readableAccountCount: accounts.filter((account) =>
          scopesOf(account).includes('video.list'),
        ).length,
        videoCount: videos.length,
        views,
        likes,
        comments,
        shares,
        interactions: likes + comments + shares,
        engagementRate:
          views > 0 ? ((likes + comments + shares) / views) * 100 : null,
        followers: accountStats.reduce(
          (sum, account) => sum + account.followerCount,
          0,
        ),
        followerGrowth:
          accountStats.length && accountStats.every((account) => account.growth)
            ? accountStats.reduce(
                (sum, account) => sum + account.growth!.change,
                0,
              )
            : null,
      },
      warnings: accounts.flatMap((account) => {
        const messages = [
          account.lastSyncError,
          !account.lastSyncedAt && 'Tài khoản chưa được đồng bộ dữ liệu.',
          account.syncTruncated &&
            'Đã đạt giới hạn phân trang khi đồng bộ; dữ liệu video có thể chưa đầy đủ.',
        ].filter(
          (value): value is string =>
            typeof value === 'string' && Boolean(value),
        );
        return messages.map((message) => ({
          openId: account.openId,
          accountName: account.displayName,
          admin: account.connectedBy,
          message,
        }));
      }),
      lastSyncedAt:
        accounts
          .filter((account) => account.lastSyncedAt)
          .map((account) => account.lastSyncedAt!.toISOString())
          .sort()[0] ?? null,
    };
  }

  async growth(
    actor: TikTokActor,
    days: number,
    from?: string,
    to?: string,
    adminId?: string,
  ) {
    if (Boolean(from) !== Boolean(to))
      throw new BadRequestException(
        I18nContext.current()?.t('tiktok.needFromAndToDates') ??
          'Cần chọn cả ngày bắt đầu và ngày kết thúc.',
      );
    const toDay = to ?? vietnameseCalendarDay(new Date());
    const currentStart = from
      ? vietnameseDayStart(from)
      : new Date(vietnameseDayStart(toDay).getTime() - (days - 1) * 86_400_000);
    const currentEndExclusive = new Date(
      vietnameseDayStart(toDay).getTime() + 86_400_000,
    );
    if (currentStart >= currentEndExclusive)
      throw new BadRequestException(
        I18nContext.current()?.t('tiktok.fromMustBeBeforeTo') ??
          'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.',
      );
    const periodMilliseconds =
      currentEndExclusive.getTime() - currentStart.getTime();
    const previousStart = new Date(currentStart.getTime() - periodMilliseconds);
    const previousEndExclusive = currentStart;
    const accountWhere = await this.access.accountWhere(actor, adminId);
    const accounts = await this.prisma.tikTokAccount.findMany({
      where: accountWhere,
      include: {
        connectedBy: { select: { id: true, username: true, email: true } },
      },
      orderBy: { displayName: 'asc' },
    });
    const accountIds = accounts.map((account) => account.id);
    if (!accountIds.length)
      return {
        source: 'database',
        basis: 'video_published_at',
        range: {
          from: vietnameseCalendarDay(currentStart),
          to: toDay,
        },
        previousRange: {
          from: vietnameseCalendarDay(previousStart),
          to: vietnameseCalendarDay(
            new Date(previousEndExclusive.getTime() - 1),
          ),
        },
        storage: {
          currentVideoRows: 0,
          previousVideoRows: 0,
          firstPublishedAt: null,
          lastPublishedAt: null,
          lastSyncedAt: null,
        },
        accounts: [],
      };

    const videoRows = await this.prisma.tikTokVideo.findMany({
      where: {
        accountId: { in: accountIds },
        sourceType: 'POST',
        publishedAt: { gte: previousStart, lt: currentEndExclusive },
      },
      select: {
        accountId: true,
        publishedAt: true,
        syncedAt: true,
        views: true,
        likes: true,
        comments: true,
        shares: true,
      },
      orderBy: [{ publishedAt: 'asc' }, { videoId: 'asc' }],
    });
    type Totals = {
      videos: number;
      views: number;
      likes: number;
      comments: number;
      shares: number;
      interactions: number;
      avgViews: number;
      engagementRate: number | null;
    };
    const emptyTotals = (): Totals => ({
      videos: 0,
      views: 0,
      likes: 0,
      comments: 0,
      shares: 0,
      interactions: 0,
      avgViews: 0,
      engagementRate: null,
    });
    const addVideo = (totals: Totals, video: (typeof videoRows)[number]) => {
      totals.videos += 1;
      totals.views += Number(video.views ?? 0);
      totals.likes += Number(video.likes ?? 0);
      totals.comments += Number(video.comments ?? 0);
      totals.shares += Number(video.shares ?? 0);
      totals.interactions = totals.likes + totals.comments + totals.shares;
      totals.avgViews = totals.videos ? totals.views / totals.videos : 0;
      totals.engagementRate = totals.views
        ? (totals.interactions / totals.views) * 100
        : null;
    };
    const currentByAccount = new Map<string, Totals>();
    const previousByAccount = new Map<string, Totals>();
    const dailyByAccount = new Map<string, Map<string, Totals>>();
    const currentRows = videoRows.filter(
      (video) => video.publishedAt && video.publishedAt >= currentStart,
    );
    const previousRows = videoRows.filter(
      (video) => video.publishedAt && video.publishedAt < currentStart,
    );
    for (const video of videoRows) {
      if (!video.publishedAt) continue;
      const totalsMap =
        video.publishedAt >= currentStart
          ? currentByAccount
          : previousByAccount;
      const totals = totalsMap.get(video.accountId) ?? emptyTotals();
      addVideo(totals, video);
      totalsMap.set(video.accountId, totals);
      if (video.publishedAt < currentStart) continue;
      const date = vietnameseCalendarDay(video.publishedAt);
      const accountDays = dailyByAccount.get(video.accountId) ?? new Map();
      const daily = accountDays.get(date) ?? emptyTotals();
      addVideo(daily, video);
      accountDays.set(date, daily);
      dailyByAccount.set(video.accountId, accountDays);
    }
    const publishedTimes = currentRows.flatMap((video) =>
      video.publishedAt ? [video.publishedAt.getTime()] : [],
    );
    const syncedTimes = currentRows.map((video) => video.syncedAt.getTime());
    return {
      source: 'database',
      basis: 'video_published_at',
      range: {
        from: vietnameseCalendarDay(currentStart),
        to: toDay,
      },
      previousRange: {
        from: vietnameseCalendarDay(previousStart),
        to: vietnameseCalendarDay(new Date(previousEndExclusive.getTime() - 1)),
      },
      storage: {
        currentVideoRows: currentRows.length,
        previousVideoRows: previousRows.length,
        firstPublishedAt: publishedTimes.length
          ? new Date(Math.min(...publishedTimes)).toISOString()
          : null,
        lastPublishedAt: publishedTimes.length
          ? new Date(Math.max(...publishedTimes)).toISOString()
          : null,
        lastSyncedAt: syncedTimes.length
          ? new Date(Math.max(...syncedTimes)).toISOString()
          : null,
      },
      accounts: accounts.map((account) => {
        const current = currentByAccount.get(account.id) ?? emptyTotals();
        const previous = previousByAccount.get(account.id) ?? emptyTotals();
        const timeline = [...(dailyByAccount.get(account.id)?.entries() ?? [])]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, totals]) => ({ date, ...totals }));
        return {
          openId: account.openId,
          displayName: account.displayName,
          avatarUrl: account.avatarUrl ?? null,
          admin: account.connectedBy,
          lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
          activeDays: timeline.length,
          current,
          previous,
          change: {
            videos: current.videos - previous.videos,
            views: current.views - previous.views,
            likes: current.likes - previous.likes,
            comments: current.comments - previous.comments,
            shares: current.shares - previous.shares,
            interactions: current.interactions - previous.interactions,
          },
          timeline,
        };
      }),
    };
  }
}
