import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { GetAllFriendsResponse } from 'zca-js';
import { ZALO_USABLE_STATUSES } from './zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ListZaloFriendsDto,
  UpdateZaloFriendTagsDto,
  ZaloFriendResponseDto,
  ZaloFriendsResponseDto,
  ZaloFriendSyncAcceptedDto,
  ZaloFriendSyncResponseDto,
} from './dto/zalo-friends.dto';
import { normalizeZaloBirthDate } from './zalo-birth-date';
import {
  identityKey,
  safeZaloImage,
  ZaloCustomerIdentityResolver,
  ZaloCustomerIdentity,
} from './zalo-customer-identity.resolver';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
} from './zalo-personal.connector';
import { I18nContext } from 'nestjs-i18n';

const PAGE_SIZE = 200;
const REQUEST_TIMEOUT_MS = 15000;
const ACCOUNT_TIMEOUT_MS = 180000;
const COOLDOWN_MS = 60000;
const PAGE_DELAY_MS = 500;
const sourceSelect = {
  id: true,
  accountId: true,
  zaloUserId: true,
  account: { select: { displayName: true } },
  tags: { select: { tag: { select: { id: true, name: true, color: true } } } },
} satisfies Prisma.ZaloFriendSelect;

class FriendSyncError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

@Injectable()
export class ZaloFriendsService {
  private readonly logger = new Logger(ZaloFriendsService.name);
  // One manual batch and at most one provider request per process. Database
  // leases additionally fence the same account across processes/restarts.
  private busy = false;
  private requestPending = false;
  private nextRequestAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly identities: ZaloCustomerIdentityResolver = new ZaloCustomerIdentityResolver(
      prisma,
    ),
  ) {}

  async accessibleAccounts(userId: string, accountId?: string) {
    const specific = accountId && accountId !== 'ALL';
    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      where: {
        userId,
        externalUserId: { not: null },
        ...(specific ? { id: accountId } : {}),
      },
      select: { id: true, connectionId: true, status: true },
      orderBy: { id: 'asc' },
    });
    if (specific && !accounts.length)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.accountNotFoundEn'),
      );
    return accounts;
  }

  async list(
    userId: string,
    dto: ListZaloFriendsDto,
  ): Promise<ZaloFriendsResponseDto> {
    if (dto.accountId && dto.accountId !== 'ALL')
      await this.accessibleAccounts(userId, dto.accountId);
    const where: Prisma.ZaloFriendWhereInput = {
      account: { userId },
      ...(dto.accountId && dto.accountId !== 'ALL'
        ? { accountId: dto.accountId }
        : {}),
      ...(dto.search ? { name: { contains: dto.search } } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.zaloFriend.findMany({
        where,
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.zaloFriend.count({ where }),
    ]);
    const userIds = rows.map((row) => row.zaloUserId);
    const [sources, conversations] = await Promise.all([
      this.sources(userId, userIds),
      this.conversations(userId, rows),
    ]);
    const identities = await this.identities.batch(
      userId,
      sources.map((source) => ({
        accountId: source.accountId,
        userId: source.zaloUserId,
      })),
    );
    return {
      items: rows.map((row) =>
        this.toResponse(
          row,
          sources,
          conversations.get(this.conversationKey(row)),
          identities,
        ),
      ),
      total,
      page: dto.page,
      limit: dto.limit,
    };
  }

  async detail(userId: string, id: string): Promise<ZaloFriendResponseDto> {
    const row = await this.prisma.zaloFriend.findFirst({
      where: { id, account: { userId } },
    });
    if (!row)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.friendNotFound'),
      );
    const [sources, conversations] = await Promise.all([
      this.sources(userId, [row.zaloUserId]),
      this.conversations(userId, [row]),
    ]);
    const identities = await this.identities.batch(
      userId,
      sources.map((source) => ({
        accountId: source.accountId,
        userId: source.zaloUserId,
      })),
    );
    return this.toResponse(
      row,
      sources,
      conversations.get(this.conversationKey(row)),
      identities,
    );
  }

  /** Reuses the account-scoped Zalo CRM tag catalog and existing replace-set DTO. */
  async setTags(userId: string, id: string, dto: UpdateZaloFriendTagsDto) {
    await this.identities.replaceTags(userId, { friendId: id }, dto.tags);
    return this.detail(userId, id);
  }

  async startSync(
    userId: string,
    accountId?: string,
  ): Promise<ZaloFriendSyncAcceptedDto> {
    if (this.busy || this.requestPending)
      throw new ConflictException(
        I18nContext.current()!.t('zalo.friendSyncInProgress'),
      );
    this.busy = true;
    try {
      const accounts = await this.accessibleAccounts(userId, accountId);
      if (!accounts.length)
        throw new BadRequestException(
          I18nContext.current()!.t('zalo.noLinkedAccounts'),
        );
      const runId = randomUUID();
      const now = new Date();
      // Bounds include every sequential account plus time for database writes.
      const leaseUntil = new Date(
        now.getTime() + accounts.length * (ACCOUNT_TIMEOUT_MS + 60000) + 300000,
      );
      await this.prisma.$transaction(async (tx) => {
        for (const account of accounts) {
          await tx.zaloFriendSync.upsert({
            where: { accountId: account.id },
            create: { accountId: account.id },
            update: {},
          });
          const lock = await tx.zaloFriendSync.updateMany({
            where: {
              accountId: account.id,
              account: { userId },
              AND: [
                { OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
                {
                  OR: [
                    { startedAt: null },
                    {
                      startedAt: { lte: new Date(now.getTime() - COOLDOWN_MS) },
                    },
                  ],
                },
              ],
            },
            data: {
              runId,
              status: 'QUEUED',
              processed: 0,
              page: 0,
              startedAt: now,
              finishedAt: null,
              errorCode: null,
              leaseUntil,
            },
          });
          if (lock.count !== 1)
            throw new ConflictException(
              I18nContext.current()!.t('zalo.accountSyncActiveOrCooldown'),
            );
        }
      });
      // No boot hook, cron or session restoration. Failures are persisted and
      // caught here so an expired session cannot become an unhandled rejection.
      void this.runBatch(userId, runId, accounts)
        .catch(() => {
          this.logger.error(
            'Friend sync persistence failed; expired leases report SYNC_INTERRUPTED',
          );
        })
        .finally(() => {
          this.busy = false;
        });
      return {
        runId,
        status: 'QUEUED',
        accountIds: accounts.map((account) => account.id),
      };
    } catch (error) {
      this.busy = false;
      throw error;
    }
  }

  async syncStatus(
    userId: string,
    accountId?: string,
  ): Promise<{ accounts: ZaloFriendSyncResponseDto[] }> {
    const accounts = await this.accessibleAccounts(userId, accountId);
    const rows = await this.prisma.zaloFriendSync.findMany({
      where: {
        accountId: { in: accounts.map((account) => account.id) },
        account: { userId },
      },
    });
    return {
      accounts: accounts.map((account) => {
        const row = rows.find((item) => item.accountId === account.id);
        if (!row)
          return {
            accountId: account.id,
            runId: null,
            status: 'NEVER_SYNCED',
            processed: 0,
            page: 0,
            startedAt: null,
            finishedAt: null,
            lastSuccessAt: null,
            errorCode: null,
          };
        const { leaseUntil, ...result } = row;
        if (
          ['QUEUED', 'RUNNING'].includes(row.status) &&
          (!leaseUntil || leaseUntil <= new Date())
        ) {
          return {
            ...result,
            status: row.processed ? 'PARTIAL' : 'ERROR',
            errorCode: 'SYNC_INTERRUPTED',
          };
        }
        return result;
      }),
    };
  }

  private async runBatch(
    userId: string,
    runId: string,
    accounts: Awaited<ReturnType<ZaloFriendsService['accessibleAccounts']>>,
  ) {
    for (const account of accounts) {
      try {
        await this.syncAccount(userId, runId, account.id, account.connectionId);
      } catch {
        // Database failures on one account must not prevent the next account.
        // Its fenced lease will be surfaced as interrupted by syncStatus.
        this.logger.error('Friend sync account persistence failed');
      }
    }
  }

  private async syncAccount(
    userId: string,
    runId: string,
    accountId: string,
    connectionId: string | null,
  ) {
    const seen = new Set<string>();
    let processed = 0;
    let page = 0;
    const deadline = Date.now() + ACCOUNT_TIMEOUT_MS;
    const lockWhere: Prisma.ZaloFriendSyncWhereInput = {
      accountId,
      runId,
      account: { userId },
      leaseUntil: { gt: new Date() },
    };
    const running = await this.prisma.zaloFriendSync.updateMany({
      where: lockWhere,
      data: { status: 'RUNNING' },
    });
    if (running.count !== 1) return;
    try {
      for (let nextPage = 1; nextPage <= 1000; nextPage++) {
        if (Date.now() >= deadline) throw new FriendSyncError('SYNC_TIMEOUT');
        const account = await this.prisma.zaloPersonalConnection.findFirst({
          where: {
            id: accountId,
            userId,
            // Reconnecting is not offline — see zalo-connection-status.ts.
            status: { in: [...ZALO_USABLE_STATUSES] },
            connectionId: connectionId ?? '',
          },
          select: { id: true },
        });
        if (!account || !connectionId)
          throw new FriendSyncError('ACCOUNT_OFFLINE');
        const rows = await this.readPage(connectionId, nextPage, deadline);
        if (
          !Array.isArray(rows) ||
          rows.some(
            (row) =>
              !row ||
              typeof row.userId !== 'string' ||
              !row.userId ||
              row.userId.length > 191,
          )
        )
          throw new FriendSyncError('INVALID_PROVIDER_RESPONSE');
        // An empty page is the terminal page when the total is an exact
        // multiple of PAGE_SIZE (or the account genuinely has no friends).
        if (!rows.length) {
          await this.finish(
            userId,
            accountId,
            runId,
            'SUCCESS',
            processed,
            page,
          );
          return;
        }
        const fresh = rows.filter((row) => !seen.has(row.userId));
        if (!fresh.length) throw new FriendSyncError('PAGINATION_STALLED');
        const unique = [
          ...new Map(fresh.map((row) => [row.userId, row])).values(),
        ];
        const observedAt = new Date();
        await this.prisma.$transaction(
          async (tx) => {
            // Updating the fence first holds its DB row lock for the page commit.
            const fence = await tx.zaloFriendSync.updateMany({
              where: { ...lockWhere, leaseUntil: { gt: new Date() } },
              data: { processed: processed + unique.length, page: nextPage },
            });
            if (fence.count !== 1)
              throw new FriendSyncError('SYNC_INTERRUPTED');
            const owned = await tx.zaloPersonalConnection.findFirst({
              where: {
                id: accountId,
                userId,
                connectionId,
                status: { in: [...ZALO_USABLE_STATUSES] },
              },
              select: { id: true },
            });
            if (!owned) throw new FriendSyncError('ACCOUNT_OFFLINE');
            for (const row of unique) {
              const data = this.friendData(row, observedAt);
              await tx.zaloFriend.upsert({
                where: {
                  accountId_zaloUserId: { accountId, zaloUserId: row.userId },
                },
                create: { accountId, zaloUserId: row.userId, ...data },
                update: data,
              });
            }
          },
          { timeout: 15000 },
        );
        unique.forEach((row) => seen.add(row.userId));
        processed += unique.length;
        page = nextPage;
        // zca-js forwards count/page to Zalo's getfriends endpoint. A short
        // page is therefore complete; requesting another page can make Zalo
        // repeat the final page and incorrectly turn a successful sync into
        // PAGINATION_STALLED.
        if (rows.length < PAGE_SIZE) {
          await this.finish(
            userId,
            accountId,
            runId,
            'SUCCESS',
            processed,
            page,
          );
          return;
        }
      }
      throw new FriendSyncError('PAGE_LIMIT_REACHED');
    } catch (error) {
      await this.finish(
        userId,
        accountId,
        runId,
        processed ? 'PARTIAL' : 'ERROR',
        processed,
        page,
        this.safeCode(error),
      );
    }
  }

  private async finish(
    userId: string,
    accountId: string,
    runId: string,
    status: 'SUCCESS' | 'PARTIAL' | 'ERROR',
    processed: number,
    page: number,
    errorCode?: string,
  ) {
    const now = new Date();
    await this.prisma.zaloFriendSync.updateMany({
      where: { accountId, runId, account: { userId } },
      data: {
        status,
        processed,
        page,
        finishedAt: now,
        errorCode: errorCode ?? null,
        ...(status === 'SUCCESS' ? { lastSuccessAt: now } : {}),
        // zca-js exposes no request cancellation. Keep the DB lease on timeout,
        // and retain the local pending gate until the original promise settles.
        ...(errorCode === 'REQUEST_TIMEOUT' ? {} : { leaseUntil: null }),
      },
    });
  }

  private async readPage(
    connectionId: string,
    page: number,
    deadline: number,
  ): Promise<GetAllFriendsResponse> {
    for (let attempt = 0; ; attempt++) {
      if (this.requestPending) throw new FriendSyncError('UPSTREAM_BUSY');
      const wait = this.nextRequestAt - Date.now();
      if (wait > 0) await this.delay(wait);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new FriendSyncError('SYNC_TIMEOUT');
      this.requestPending = true;
      this.nextRequestAt = Date.now() + PAGE_DELAY_MS;
      const request = Promise.resolve().then(() =>
        this.connector.listFriends(connectionId, PAGE_SIZE, page),
      );
      void request.then(
        () => {
          this.requestPending = false;
        },
        () => {
          this.requestPending = false;
        },
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          request,
          new Promise<never>((_, reject) => {
            timer = setTimeout(
              () => reject(new FriendSyncError('REQUEST_TIMEOUT')),
              Math.min(REQUEST_TIMEOUT_MS, remaining),
            );
          }),
        ]);
      } catch (error) {
        // Retry only completed transport failures; never retry privacy, quota,
        // authentication errors or a still-running timed-out request.
        const code = (error as { code?: string })?.code;
        if (
          attempt >= 2 ||
          !['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code ?? '')
        )
          throw error;
      } finally {
        if (timer) clearTimeout(timer);
      }
      await this.delay(1000 * 2 ** attempt);
    }
  }

  private friendData(row: GetAllFriendsResponse[number], now: Date) {
    const text = (value: unknown, max = 2048) =>
      typeof value === 'string' ? value.slice(0, max) : null;
    const url = (value: unknown) =>
      typeof value === 'string' && /^https?:\/\//i.test(value)
        ? value.slice(0, 8192)
        : null;
    const profile: Prisma.InputJsonObject = {
      zaloName: text(row.zaloName, 255),
      cover: url(row.cover),
      gender: Number.isFinite(row.gender) ? row.gender : null,
      dateOfBirth: Number.isFinite(row.dob) ? row.dob : null,
      dateOfBirthText: text(row.sdob, 50),
      status: text(row.status),
      phoneNumber: text(row.phoneNumber, 50),
      isFriend: typeof row.isFr === 'number' ? row.isFr === 1 : null,
    };
    return {
      name: text(row.displayName || row.zaloName, 255),
      avatar: url(row.avatar),
      profile,
      lastSeenAt: now,
      syncedAt: now,
    };
  }

  private sources(userId: string, ids: string[]) {
    return this.prisma.zaloFriend.findMany({
      where: { zaloUserId: { in: ids }, account: { userId } },
      select: sourceSelect,
      orderBy: { accountId: 'asc' },
    });
  }

  private async conversations(
    userId: string,
    rows: Prisma.ZaloFriendGetPayload<object>[],
  ): Promise<Map<string, string>> {
    if (!rows.length) return new Map();
    const accountIds = [...new Set(rows.map((row) => row.accountId))];
    const userIds = [...new Set(rows.map((row) => row.zaloUserId))];
    const conversations = await this.prisma.zaloConversation.findMany({
      where: {
        accountId: { in: accountIds },
        threadId: { in: userIds },
        threadType: 'USER',
        account: { userId },
      },
      select: { id: true, accountId: true, threadId: true },
    });
    return new Map(
      conversations.map((conversation) => [
        `${conversation.accountId}:${conversation.threadId}`,
        conversation.id,
      ]),
    );
  }

  private conversationKey(row: { accountId: string; zaloUserId: string }) {
    return `${row.accountId}:${row.zaloUserId}`;
  }

  private toResponse(
    row: Prisma.ZaloFriendGetPayload<object>,
    sources: Prisma.ZaloFriendGetPayload<{ select: typeof sourceSelect }>[],
    conversationId?: string,
    identities?: Map<string, ZaloCustomerIdentity>,
  ): ZaloFriendResponseDto {
    const rawProfile =
      row.profile &&
      typeof row.profile === 'object' &&
      !Array.isArray(row.profile)
        ? row.profile
        : {};
    const identity = identities?.get(
      identityKey(row.accountId, row.zaloUserId),
    );
    const profile = {
      ...rawProfile,
      ...normalizeZaloBirthDate(
        rawProfile.dateOfBirth,
        rawProfile.dateOfBirthText,
      ),
      ...(identity?.profile ?? {}),
    };
    return {
      id: row.id,
      accountId: row.accountId,
      zaloUserId: row.zaloUserId,
      name: row.name,
      avatar: identity ? identity.avatar : safeZaloImage(row.avatar),
      sourceAccountId: row.accountId,
      avatarFallbackUrl: identity?.avatarFallbackUrl ?? null,
      dataStatus: identity?.dataStatus ?? 'FRIEND_CACHE',
      tags: identity?.tags ?? [],
      identity,
      conversationId: conversationId ?? null,
      profile,
      lastSeenAt: row.lastSeenAt,
      syncedAt: row.syncedAt,
      sources: sources
        .filter((source) => source.zaloUserId === row.zaloUserId)
        .map((source) => ({
          friendId: source.id,
          accountId: source.accountId,
          accountName: source.account.displayName,
          tags:
            identities?.get(identityKey(source.accountId, source.zaloUserId))
              ?.tags ?? source.tags.map((link) => link.tag),
        })),
    };
  }

  private safeCode(error: unknown): string {
    if (error instanceof FriendSyncError) return error.code;
    if ((error as { status?: number })?.status === 503)
      return 'ACCOUNT_OFFLINE';
    return 'PROVIDER_OR_STORAGE_ERROR';
  }

  private delay(ms: number) {
    return new Promise<void>((resolve) => setTimeout(resolve, ms));
  }
}
