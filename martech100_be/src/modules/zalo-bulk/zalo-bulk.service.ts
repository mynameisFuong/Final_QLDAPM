import { bulkAdmin, laneSender, sharedSenders } from './zalo-senders';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  MessageEvent,
  NotFoundException,
  OnModuleInit,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import {
  Observable,
  Subject,
  asyncScheduler,
  concat,
  concatMap,
  defer,
  filter,
  finalize,
  from,
  map,
  merge,
  throttleTime,
  timer,
  takeUntil,
} from 'rxjs';
import { localDemoDatabaseEnabled } from '../../common/local-demo-database';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ImportZaloBulkDto,
  BulkApprovalIntentDto,
  CreateBulkApprovalDto,
  BulkPageDto,
  BulkRecipientsDto,
} from './zalo-bulk.dto';
import { ZaloBulkAdapter } from './zalo-bulk.adapter';
import { ZaloBulkAssetStore } from './zalo-bulk-assets';
import {
  BULK_TIMEZONE,
  activateLane,
  databaseNow,
  formatBulkLocal,
  parseBulkSchedule,
} from './zalo-bulk-schedule';
import { ZaloBulkSignals } from './zalo-bulk-signals';
import {
  assignLanes,
  bulkUniqueViolation,
  lockCampaign,
  refreshCampaign,
  settleLane,
} from './zalo-bulk-lanes';
import { settleCustomerFailures } from './zalo-bulk-resume';
import { ZaloBulkSchema, bulkSchemaOutdatedError } from './zalo-bulk-schema';
import {
  ZaloBulkWorkbookService,
  BulkWorkbookUpload,
} from './zalo-bulk-workbook.service';
import {
  BULK_TERMINAL_RECIPIENTS,
  BulkImageReport,
  BulkImageWarning,
  BulkSkippedRow,
} from './zalo-bulk.types';

export { bulkUniqueViolation };

const PUBLIC_CAMPAIGN_SELECT = {
  id: true,
  userId: true,
  accountId: true,
  requestId: true,
  name: true,
  status: true,
  messageOrder: true,
  intervalMs: true,
  total: true,
  pauseReason: true,
  revision: true,
  createdAt: true,
  updatedAt: true,
  completedAt: true,
  scheduledAt: true,
  scheduleZone: true,
} satisfies Prisma.ZaloBulkCampaignSelect;

type SkippedReport = {
  count: number;
  duplicates: number;
  invalid: number;
  rows: BulkSkippedRow[];
};

const skippedReport = (skipped: BulkSkippedRow[]): SkippedReport => ({
  count: skipped.length,
  duplicates: skipped.filter((row) => row.reason === 'DUPLICATE_PHONE').length,
  invalid: skipped.filter((row) => row.reason === 'INVALID_PHONE').length,
  rows: skipped.slice(0, 200),
});

const OPEN_STATUSES = ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED', 'CANCELLING'];
const MAX_OPEN_CAMPAIGNS = 100;
const SCHEDULE_PAUSED = 'SCHEDULE_PAUSED';

const scheduleEvent = (
  actorId: string,
  scheduledAt: Date,
  previous: Date | null,
): Prisma.InputJsonObject => ({
  actorId,
  scheduledAt: scheduledAt.toISOString(),
  scheduledAtLocal: formatBulkLocal(scheduledAt),
  timezone: BULK_TIMEZONE,
  previousScheduledAt: previous?.toISOString() ?? null,
});

const NO_IMAGES: BulkImageReport = {
  unique: 0,
  references: 0,
  ignored: 0,
  failed: 0,
};
const MAX_LISTED_WARNINGS = 200;

const selectedAccountIds = (dto: ImportZaloBulkDto) => [
  ...new Set([
    ...(dto.accountId ? [dto.accountId] : []),
    ...(dto.accountIds ?? []),
  ]),
];

const sameAccounts = (left: string[], right: string[]) =>
  left.length === right.length &&
  [...left].sort().join() === [...right].sort().join();

@Injectable()
export class ZaloBulkService implements OnModuleInit, OnModuleDestroy {
  private imports = 0;
  private exports = 0;
  private readonly streams = new Map<string, number>();
  private readonly shutdown = new Subject<void>();
  private readonly summaries = new Map<
    string,
    {
      version: string;
      at: number;
      pending: Promise<Awaited<ReturnType<ZaloBulkService['buildSummary']>>>;
    }
  >();
  private readonly assets: ZaloBulkAssetStore;
  readonly workerRequested: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly workbook: ZaloBulkWorkbookService,
    private readonly adapter: ZaloBulkAdapter,
    config: ConfigService,
    private readonly signals: ZaloBulkSignals,
    private readonly schema: ZaloBulkSchema = new ZaloBulkSchema(prisma),
  ) {
    this.assets = new ZaloBulkAssetStore(prisma);
    this.workerRequested =
      config.get<string>('ZALO_BULK_WORKER_ENABLED') !== 'false';
  }

  isCampaignAdmin(id: string) {
    return bulkAdmin(this.prisma, id);
  }

  async localDemoAccounts(userId: string) {
    if (!localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO')) return [];
    return this.prisma.zaloPersonalConnection.findMany({
      where: {
        userId,
        externalUserId: { startsWith: 'local-zalo-bulk-demo-v1:' },
        status: { not: 'DISCONNECTED' },
      },
      select: { id: true },
    });
  }

  get workerEnabled() {
    return this.workerRequested && this.schema.isReady;
  }

  ensureSchema() {
    return this.schema.check();
  }

  protected now(): Promise<Date> {
    return databaseNow(this.prisma);
  }

  private workerDisabled() {
    return new ServiceUnavailableException({
      error: 'BULK_WORKER_DISABLED',
      message: 'Worker gửi hàng loạt chưa được bật trên máy chủ.',
    });
  }

  async onModuleInit() {
    await this.schema.check();
  }

  onModuleDestroy() {
    this.shutdown.next();
    this.shutdown.complete();
    this.summaries.clear();
  }

  async import(
    userId: string,
    dto: ImportZaloBulkDto,
    file?: BulkWorkbookUpload,
    signal?: AbortSignal,
    orgId?: string,
  ) {
    if (!(await this.schema.check())) throw bulkSchemaOutdatedError();
    const accountIds = selectedAccountIds(dto);
    if (!accountIds.length)
      throw new BadRequestException('Cần chọn ít nhất một nick Zalo.');
    const owned = await this.prisma.zaloPersonalConnection.count({
      where: { id: { in: accountIds }, userId },
    });
    const shared =
      orgId &&
      owned !== accountIds.length &&
      !localDemoDatabaseEnabled('ZALO_BULK_LOCAL_DEMO')
        ? await sharedSenders(this.prisma, userId, orgId, accountIds)
        : [];
    if (owned + shared.length !== accountIds.length)
      throw new NotFoundException('Không tìm thấy tài khoản Zalo của bạn.');
    if (!dto.name.trim())
      throw new BadRequestException('Cần nhập tên chiến dịch.');
    if (this.imports >= 2)
      throw new ServiceUnavailableException(
        'Đang xử lý tệp Excel khác. Vui lòng thử lại sau.',
      );
    const scheduledAt = dto.scheduledAt
      ? parseBulkSchedule(dto.scheduledAt, await this.now())
      : null;
    if (scheduledAt && !this.workerEnabled) throw this.workerDisabled();
    this.imports++;
    try {
      const {
        rows,
        messageOrder,
        skipped,
        images,
        imageReport,
        imageWarnings,
      } = await this.workbook.parseWorkbook(file, dto.messageOrder, signal);
      const assertActive = () => {
        if (signal?.aborted)
          throw new BadRequestException('Yêu cầu nhập Excel đã bị hủy.');
      };
      assertActive();
      const fingerprint = this.workbook.fingerprint(rows, messageOrder);
      const hasMessages = rows.some((row) => row.messages.length > 0);
      const replay = async () => {
        const requested = await this.prisma.zaloBulkCampaign.findUnique({
          where: { userId_requestId: { userId, requestId: dto.requestId } },
          include: {
            lanes: { select: { accountId: true } },
            events: {
              where: { kind: 'IMPORTED' },
              take: 1,
              select: { data: true },
            },
          },
        });
        if (!requested) return null;
        if (
          !sameAccounts(
            requested.lanes.map((lane) => lane.accountId),
            accountIds,
          ) ||
          requested.fingerprint !== fingerprint ||
          requested.intervalMs !== dto.intervalMs ||
          requested.name !== dto.name.trim()
        )
          throw new ConflictException(
            'requestId đã được sử dụng cho một cấu hình khác.',
          );
        const recorded = requested.events[0]?.data as {
          skipped?: SkippedReport;
          images?: BulkImageReport;
          imageWarnings?: BulkImageWarning[];
        } | null;
        return {
          campaign: await this.summary(userId, requested.id),
          deduplicated: true,
          skipped: recorded?.skipped ?? skippedReport([]),
          images: recorded?.images ?? NO_IMAGES,
          imageWarnings: recorded?.imageWarnings ?? [],
        };
      };
      const replayed = await replay();
      if (replayed) return replayed;
      if (
        (await this.prisma.zaloBulkCampaign.count({
          where: {
            userId,
            status: { in: OPEN_STATUSES },
          },
        })) >= MAX_OPEN_CAMPAIGNS
      )
        throw new ConflictException(
          `Tối đa ${MAX_OPEN_CAMPAIGNS} chiến dịch chưa hoàn tất cho mỗi quản trị viên.`,
        );
      const id = randomUUID();
      const skippedRows = skippedReport(skipped);
      const listedWarnings = imageWarnings.slice(0, MAX_LISTED_WARNINGS);
      const assetIds = await this.assets.save(userId, images);
      const initialStatus = !hasMessages
        ? 'COMPLETED'
        : scheduledAt
          ? 'SCHEDULED'
          : 'DRAFT';
      assertActive();
      try {
        await this.prisma.$transaction(
          async (tx) => {
            const assigned = assignLanes(
              rows.map((row) => row.messages.length > 0),
              accountIds.length,
            );
            const lanes = accountIds.map((accountId) => ({
              id: randomUUID(),
              accountId,
            }));
            const shares = lanes.map(
              (_lane, index) =>
                assigned.filter((lane) => lane === index).length,
            );
            await tx.zaloBulkCampaign.create({
              data: {
                id,
                userId,
                accountId: accountIds[0],
                requestId: dto.requestId,
                fingerprint,
                name: dto.name.trim(),
                messageOrder,
                intervalMs: dto.intervalMs,
                total: rows.length,
                status: initialStatus,
                scheduledAt: hasMessages ? scheduledAt : null,
                completedAt: hasMessages ? null : new Date(),
              },
            });
            await tx.zaloBulkLane.createMany({
              data: lanes.map((lane, index) => ({
                id: lane.id,
                campaignId: id,
                userId,
                accountId: lane.accountId,
                intervalMs: dto.intervalMs,
                position: index,
                status: initialStatus,
                scheduledAt: hasMessages ? scheduledAt : null,
                total: shares[index],
                completedAt: hasMessages ? null : new Date(),
              })),
            });
            const recipients = rows.map((row, index) => ({
              id: randomUUID(),
              campaignId: id,
              laneId: lanes[assigned[index]].id,
              rowNumber: row.rowNumber,
              phone: row.phone,
              ...(row.messages.length
                ? {}
                : {
                    status: 'SKIPPED',
                    errorCode: 'NO_MESSAGE_CONTENT',
                    completedAt: new Date(),
                  }),
            }));
            for (let offset = 0; offset < recipients.length; offset += 250) {
              assertActive();
              await tx.zaloBulkRecipient.createMany({
                data: recipients.slice(offset, offset + 250),
              });
            }
            let messages: Prisma.ZaloBulkMessageCreateManyInput[] = [];
            for (const [index, row] of rows.entries()) {
              for (const message of row.messages) {
                messages.push({
                  id: randomUUID(),
                  recipientId: recipients[index].id,
                  sourceColumn: message.sourceColumn,
                  position: message.position,
                  content: message.content,
                  kind: message.kind ?? 'TEXT',
                  ...(message.sha256
                    ? { assetId: assetIds.get(message.sha256) }
                    : {}),
                });
                if (messages.length === 500) {
                  assertActive();
                  await tx.zaloBulkMessage.createMany({ data: messages });
                  messages = [];
                }
              }
            }
            assertActive();
            if (messages.length)
              await tx.zaloBulkMessage.createMany({ data: messages });
            await tx.zaloBulkEvent.create({
              data: {
                campaignId: id,
                kind: 'IMPORTED',
                data: {
                  actorId: userId,
                  ...(shared.length
                    ? {
                        senderOrg: orgId,
                        senders: shared.map(({ id, userId }) => ({
                          id,
                          userId,
                        })),
                      }
                    : {}),
                  total: rows.length,
                  skipped: skippedRows,
                  images: imageReport,
                  imageWarnings: listedWarnings,
                  lanes: lanes.map((lane, index) => ({
                    laneId: lane.id,
                    accountId: lane.accountId,
                    total: shares[index],
                  })),
                },
              },
            });
            await tx.zaloBulkSource.create({
              data: {
                campaignId: id,
                fileName: file!.originalname.slice(0, 255),
                sha256: createHash('sha256').update(file!.buffer).digest('hex'),
                size: file!.buffer.length,
                data: file!.buffer,
              },
            });
            if (!hasMessages)
              await tx.zaloBulkEvent.create({
                data: { campaignId: id, kind: 'COMPLETED', data: {} },
              });
            else if (scheduledAt)
              await tx.zaloBulkEvent.create({
                data: {
                  campaignId: id,
                  kind: 'SCHEDULED',
                  data: scheduleEvent(userId, scheduledAt, null),
                },
              });
          },
          { timeout: 30_000 },
        );
      } catch (error) {
        if (!bulkUniqueViolation(error)) throw error;
        const replayed = await replay();
        if (!replayed) throw error;
        return replayed;
      }
      this.signals.publish(id);
      return {
        campaign: await this.summary(userId, id),
        deduplicated: false,
        skipped: skippedRows,
        images: imageReport,
        imageWarnings: listedWarnings,
      };
    } finally {
      this.imports--;
    }
  }

  async owned(userId: string, id: string) {
    const campaign = await this.prisma.zaloBulkCampaign.findFirst({
      where: { id, userId },
    });
    if (!campaign) throw new NotFoundException('Không tìm thấy chiến dịch.');
    return campaign;
  }

  async list(userId: string, page: BulkPageDto) {
    const [items, total] = await this.prisma.$transaction([
      this.prisma.zaloBulkCampaign.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page.page - 1) * page.limit,
        take: page.limit,
        select: {
          id: true,
          accountId: true,
          name: true,
          status: true,
          total: true,
          pauseReason: true,
          createdAt: true,
          updatedAt: true,
          completedAt: true,
          scheduledAt: true,
          lanes: {
            orderBy: [{ position: 'asc' }, { id: 'asc' }],
            select: {
              accountId: true,
              backoffLevel: true,
              lastErrorCode: true,
            },
          },
        },
      }),
      this.prisma.zaloBulkCampaign.count({ where: { userId } }),
    ]);
    return {
      items: items.map(({ lanes, ...item }) => ({
        ...item,
        scheduledAtLocal: item.scheduledAt
          ? formatBulkLocal(item.scheduledAt)
          : null,
        timezone: BULK_TIMEZONE,
        accountIds: lanes.map((lane) => lane.accountId),
        backoffLevel: Math.max(0, ...lanes.map((lane) => lane.backoffLevel)),
        lastErrorCode:
          lanes.find((lane) => lane.lastErrorCode)?.lastErrorCode ?? null,
      })),
      total,
      ...page,
      workerEnabled: this.workerEnabled,
    };
  }

  private async revisionOf(userId: string, id: string) {
    const campaign = await this.prisma.zaloBulkCampaign.findFirst({
      where: { id, userId },
      select: { revision: true },
    });
    if (!campaign) throw new NotFoundException('Không tìm thấy chiến dịch.');
    const lanes = await this.prisma.zaloBulkLane.aggregate({
      where: { campaignId: id },
      _sum: { revision: true },
      _count: { leaseToken: true },
    });
    return {
      revision: campaign.revision + (lanes._sum.revision ?? 0),
      leased: lanes._count.leaseToken,
    };
  }

  async summary(userId: string, id: string) {
    const state = await this.revisionOf(userId, id);
    const version = `${state.revision}:${state.leased}`;
    const key = `${userId}:${id}`;
    const existing = this.summaries.get(key);
    if (existing?.version === version && Date.now() - existing.at < 5_000)
      return existing.pending;
    const pending = this.buildSummary(userId, id).catch((error: unknown) => {
      if (this.summaries.get(key)?.pending === pending)
        this.summaries.delete(key);
      throw error;
    });
    if (this.summaries.size >= 256)
      this.summaries.delete(this.summaries.keys().next().value!);
    this.summaries.set(key, { version, at: Date.now(), pending });
    void pending.then(
      (result) => {
        if (
          result.lanes.some((lane) => lane.status === 'SCHEDULED') &&
          this.summaries.get(key)?.pending === pending
        )
          this.summaries.delete(key);
      },
      () => undefined,
    );
    return pending;
  }

  private async queuePositions(
    tx: Prisma.TransactionClient,
    lanes: { id: string; accountId: string; status: string }[],
  ) {
    const result = new Map<
      string,
      {
        position: number;
        blockedBy: { campaignId: string; name: string } | null;
      }
    >();
    const waiting = lanes.filter((lane) => lane.status === 'SCHEDULED');
    if (!waiting.length) return result;
    const accounts = [...new Set(waiting.map((lane) => lane.accountId))];
    const [ahead, holders] = await Promise.all([
      tx.zaloBulkLane.findMany({
        where: { accountId: { in: accounts }, status: 'SCHEDULED' },
        orderBy: [
          { scheduledAt: 'asc' },
          { createdAt: 'asc' },
          { position: 'asc' },
        ],
        select: { id: true, accountId: true },
      }),
      tx.zaloBulkLane.findMany({
        where: { activeAccountId: { in: accounts } },
        select: {
          accountId: true,
          campaign: { select: { id: true, name: true } },
        },
      }),
    ]);
    const blockers = new Map(
      holders.map((holder) => [
        holder.accountId,
        { campaignId: holder.campaign.id, name: holder.campaign.name },
      ]),
    );
    const counters = new Map<string, number>();
    for (const lane of ahead) {
      const position = (counters.get(lane.accountId) ?? 0) + 1;
      counters.set(lane.accountId, position);
      result.set(lane.id, {
        position,
        blockedBy: blockers.get(lane.accountId) ?? null,
      });
    }
    return result;
  }

  async queue(userId: string) {
    const lanes = await this.prisma.zaloBulkLane.findMany({
      where: {
        userId,
        OR: [
          { status: { in: ['RUNNING', 'SCHEDULED'] } },
          { status: 'PAUSED', activeAccountId: { not: null } },
        ],
      },
      orderBy: [
        { scheduledAt: 'asc' },
        { createdAt: 'asc' },
        { position: 'asc' },
      ],
      select: {
        id: true,
        accountId: true,
        status: true,
        total: true,
        scheduledAt: true,
        activeAccountId: true,
        campaign: { select: { id: true, name: true } },
      },
    });
    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      where: { id: { in: [...new Set(lanes.map((lane) => lane.accountId))] } },
      select: { id: true, displayName: true },
    });
    const names = new Map(
      accounts.map((account) => [account.id, account.displayName]),
    );
    const grouped = new Map<string, { active: unknown; queued: unknown[] }>();
    for (const lane of lanes) {
      const entry = grouped.get(lane.accountId) ?? { active: null, queued: [] };
      const item = {
        laneId: lane.id,
        campaignId: lane.campaign.id,
        name: lane.campaign.name,
        status: lane.status,
        total: lane.total,
        scheduledAt: lane.scheduledAt,
        scheduledAtLocal: lane.scheduledAt
          ? formatBulkLocal(lane.scheduledAt)
          : null,
      };
      if (lane.status === 'SCHEDULED')
        entry.queued.push({ ...item, position: entry.queued.length + 1 });
      else entry.active = item;
      grouped.set(lane.accountId, entry);
    }
    return {
      timezone: BULK_TIMEZONE,
      accounts: [...grouped].map(([accountId, entry]) => ({
        accountId,
        accountName: names.get(accountId) ?? null,
        ...entry,
      })),
    };
  }

  async source(userId: string, id: string) {
    await this.owned(userId, id);
    const source = await this.prisma.zaloBulkSource.findUnique({
      where: { campaignId: id },
    });
    if (!source)
      throw new NotFoundException('Chiến dịch này không lưu tệp Excel gốc.');
    return { fileName: source.fileName, data: Buffer.from(source.data) };
  }

  private async buildSummary(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const campaign = await tx.zaloBulkCampaign.findFirst({
        where: { id, userId },
        select: PUBLIC_CAMPAIGN_SELECT,
      });
      if (!campaign) throw new NotFoundException('Không tìm thấy chiến dịch.');
      const lanes = await tx.zaloBulkLane.findMany({
        where: { campaignId: id },
        orderBy: [{ position: 'asc' }, { id: 'asc' }],
      });
      const [recipientGroups, messageGroups, accounts, latestEvent] =
        await Promise.all([
          tx.zaloBulkRecipient.groupBy({
            by: ['laneId', 'status'],
            where: { campaignId: id },
            _count: { _all: true },
          }),
          tx.$queryRaw<
            { lane_id: string; kind: string; status: string; total: bigint }[]
          >`SELECT r.lane_id, m.kind, m.status, COUNT(*) AS total FROM zalo_bulk_messages m JOIN zalo_bulk_recipients r ON r.id = m.recipient_id WHERE r.campaign_id = ${id} GROUP BY r.lane_id, m.kind, m.status`,
          tx.zaloPersonalConnection.findMany({
            where: { id: { in: lanes.map((lane) => lane.accountId) } },
            select: { id: true, displayName: true },
          }),
          tx.zaloBulkEvent.findFirst({
            where: { campaignId: id },
            orderBy: { id: 'desc' },
            select: { id: true },
          }),
        ]);
      const names = new Map(
        accounts.map((account) => [account.id, account.displayName]),
      );
      const customerCounts: Record<string, number> = {};
      const sentCounts: Record<string, number> = {};
      const imageCounts: Record<string, number> = {};
      const laneImages = new Map<string, Record<string, number>>();
      const laneCounts = new Map<string, Record<string, number>>();
      const laneMessages = new Map<string, Record<string, number>>();
      for (const group of recipientGroups) {
        customerCounts[group.status] =
          (customerCounts[group.status] ?? 0) + group._count._all;
        const bucket = laneCounts.get(group.laneId) ?? {};
        bucket[group.status] = group._count._all;
        laneCounts.set(group.laneId, bucket);
      }
      for (const group of messageGroups) {
        const total = Number(group.total);
        sentCounts[group.status] = (sentCounts[group.status] ?? 0) + total;
        const bucket = laneMessages.get(group.lane_id) ?? {};
        bucket[group.status] = (bucket[group.status] ?? 0) + total;
        laneMessages.set(group.lane_id, bucket);
        if (group.kind !== 'IMAGE') continue;
        imageCounts[group.status] = (imageCounts[group.status] ?? 0) + total;
        const images = laneImages.get(group.lane_id) ?? {};
        images[group.status] = total;
        laneImages.set(group.lane_id, images);
      }
      const queue = await this.queuePositions(tx, lanes);
      const processedOf = (counts: Record<string, number>) =>
        BULK_TERMINAL_RECIPIENTS.reduce(
          (total, status) => total + (counts[status] ?? 0),
          0,
        );
      const processed = processedOf(customerCounts);
      const active = lanes.filter((lane) => lane.status === 'RUNNING');
      const earliest = (
        pool: typeof lanes,
        pick: (lane: (typeof lanes)[number]) => Date,
      ) =>
        new Date(
          Math.min(
            ...(pool.length ? pool : lanes).map((l) => pick(l).getTime()),
          ),
        );
      const { scheduleZone, ...visible } = campaign;
      return {
        ...visible,
        timezone: scheduleZone,
        scheduledAtLocal: campaign.scheduledAt
          ? formatBulkLocal(campaign.scheduledAt)
          : null,
        revision:
          campaign.revision +
          lanes.reduce((total, lane) => total + lane.revision, 0),
        accountIds: lanes.map((lane) => lane.accountId),
        nextActionAt: earliest(active, (lane) => lane.nextActionAt),
        nextLookupAt: earliest(active, (lane) => lane.nextLookupAt),
        backoffLevel: Math.max(0, ...lanes.map((lane) => lane.backoffLevel)),
        failureStreak: Math.max(0, ...lanes.map((lane) => lane.failureStreak)),
        lastErrorCode:
          lanes.find((lane) => lane.lastErrorCode)?.lastErrorCode ?? null,
        inFlight: lanes.some((lane) => !!lane.leaseToken),
        workerEnabled: this.workerEnabled,
        lastEventId: latestEvent?.id.toString() ?? '0',
        counts: customerCounts,
        messageCounts: sentCounts,
        imageCounts,
        lanes: lanes.map((lane) => {
          const counts = laneCounts.get(lane.id) ?? {};
          const done = processedOf(counts);
          return {
            id: lane.id,
            accountId: lane.accountId,
            accountName: names.get(lane.accountId) ?? null,
            status: lane.status,
            pauseReason: lane.pauseReason,
            lastErrorCode: lane.lastErrorCode,
            backoffLevel: lane.backoffLevel,
            failureStreak: lane.failureStreak,
            nextActionAt: lane.nextActionAt,
            scheduledAt: lane.scheduledAt,
            queue: queue.get(lane.id) ?? null,
            inFlight: !!lane.leaseToken,
            total: lane.total,
            counts,
            messageCounts: laneMessages.get(lane.id) ?? {},
            imageCounts: laneImages.get(lane.id) ?? {},
            progress: {
              processed: done,
              remaining: lane.total - done,
              percent: lane.total ? Math.floor((done * 100) / lane.total) : 100,
              sentMessages: laneMessages.get(lane.id)?.SENT ?? 0,
            },
          };
        }),
        progress: {
          processed,
          remaining: campaign.total - processed,
          percent: campaign.total
            ? Math.floor((processed * 100) / campaign.total)
            : 100,
          sentMessages: sentCounts.SENT ?? 0,
          sentImages: imageCounts.SENT ?? 0,
          totalMessages: Object.values(sentCounts).reduce(
            (total, value) => total + value,
            0,
          ),
        },
      };
    });
  }

  async start(userId: string, id: string, expectedStatus?: 'DRAFT' | 'PAUSED') {
    const existing = await this.owned(userId, id);
    if (existing.status === 'COMPLETED') return this.summary(userId, id);
    if (['CANCELLING', 'CANCELLED'].includes(existing.status))
      throw new ConflictException('Chiến dịch đã hủy không thể bắt đầu lại.');
    if (existing.status === 'RUNNING' && expectedStatus !== 'PAUSED')
      return this.summary(userId, id);
    const resuming = expectedStatus === 'PAUSED';
    const allowed = resuming
      ? ['PAUSED', 'RUNNING', 'SCHEDULED']
      : expectedStatus === 'DRAFT'
        ? ['DRAFT', 'SCHEDULED']
        : [existing.status];
    if (!allowed.includes(existing.status))
      throw new ConflictException(
        'Trạng thái chiến dịch đã thay đổi. Hãy tải lại.',
      );
    if (!this.workerEnabled) throw this.workerDisabled();
    const candidates = await this.prisma.zaloBulkLane.findMany({
      where: {
        campaignId: id,
        status: {
          in: resuming ? ['PAUSED'] : ['DRAFT', 'PAUSED', 'SCHEDULED'],
        },
      },
      orderBy: [{ position: 'asc' }, { id: 'asc' }],
    });
    if (!candidates.length) return this.summary(userId, id);
    const held = (lane: (typeof candidates)[number]) =>
      lane.status === 'PAUSED' && lane.pauseReason === SCHEDULE_PAUSED;
    const readiness = await Promise.all(
      candidates.map((lane) =>
        held(lane)
          ? true
          : laneSender(this.prisma, lane)
              .then((owner) =>
                owner
                  ? this.adapter.ready(owner, lane.accountId)
                  : Promise.reject(new Error('Sender unavailable')),
              )
              .then(
                () => true,
                () => false,
              ),
      ),
    );
    if (!readiness.some(Boolean))
      throw new ConflictException(
        'Tài khoản Zalo đã chọn chưa sẵn sàng. Hãy kết nối lại tài khoản này.',
      );
    await this.prisma.$transaction(async (tx) => {
      await lockCampaign(tx, id);
      const campaign = await tx.zaloBulkCampaign.findFirstOrThrow({
        where: { id, userId },
      });
      if (
        campaign.revision !== existing.revision ||
        campaign.status !== existing.status
      )
        throw new ConflictException('Chiến dịch vừa thay đổi. Hãy tải lại.');
      const lanes = await tx.zaloBulkLane.findMany({
        where: { id: { in: candidates.map((lane) => lane.id) } },
      });
      if (lanes.some((lane) => lane.leaseToken))
        throw new ConflictException(
          'Đang hoàn tất thao tác trước khi tạm dừng. Hãy chờ thao tác này kết thúc.',
        );
      await settleCustomerFailures(tx, id);
      const now = await databaseNow(tx);
      for (const [index, lane] of candidates.entries()) {
        if (held(lane)) {
          await this.queueLane(tx, lane, lane.scheduledAt ?? now, 'RESUMED');
          continue;
        }
        if (!readiness[index]) {
          if (lane.status !== 'PAUSED') {
            await tx.zaloBulkLane.updateMany({
              where: { id: lane.id, status: lane.status, leaseToken: null },
              data: {
                status: 'PAUSED',
                pauseReason: 'ACCOUNT_OFFLINE',
                lastErrorCode: 'ACCOUNT_OFFLINE',
                revision: { increment: 1 },
              },
            });
            await tx.zaloBulkEvent.create({
              data: {
                campaignId: id,
                kind: 'LANE_PAUSED',
                data: {
                  laneId: lane.id,
                  accountId: lane.accountId,
                  reason: 'ACCOUNT_OFFLINE',
                },
              },
            });
          }
          continue;
        }
        const result = await activateLane(tx, lane, now, { actorId: userId });
        if (result === 'CHANGED')
          throw new ConflictException('Chiến dịch vừa thay đổi. Hãy tải lại.');
        if (result === 'BUSY') await this.queueLane(tx, lane, now, 'NICK_BUSY');
      }
      const states = await tx.zaloBulkLane.findMany({
        where: { campaignId: id },
        select: { status: true },
      });
      const status = states.some((lane) => lane.status === 'RUNNING')
        ? 'RUNNING'
        : states.some((lane) => lane.status === 'SCHEDULED')
          ? 'SCHEDULED'
          : 'PAUSED';
      await tx.zaloBulkCampaign.update({
        where: { id },
        data: {
          status,
          pauseReason: status === 'PAUSED' ? 'ACCOUNT_OFFLINE' : null,
          scheduledAt:
            status === 'SCHEDULED' && !resuming ? now : campaign.scheduledAt,
          revision: { increment: 1 },
        },
      });
      if (status === 'RUNNING' && campaign.status !== 'RUNNING')
        await tx.zaloBulkEvent.create({
          data: {
            campaignId: id,
            kind: 'RUNNING',
            data: { actorId: userId },
          },
        });
    });
    this.signals.publish(id);
    this.signals.wake();
    return this.summary(userId, id);
  }

  private async queueLane(
    tx: Prisma.TransactionClient,
    lane: { id: string; campaignId: string; accountId: string },
    scheduledAt: Date,
    reason: 'NICK_BUSY' | 'RESUMED',
  ) {
    await tx.zaloBulkLane.updateMany({
      where: { id: lane.id, leaseToken: null },
      data: {
        status: 'SCHEDULED',
        scheduledAt,
        pauseReason: null,
        revision: { increment: 1 },
      },
    });
    await tx.zaloBulkEvent.create({
      data: {
        campaignId: lane.campaignId,
        kind: 'LANE_QUEUED',
        data: { laneId: lane.id, accountId: lane.accountId, reason },
      },
    });
  }

  private async assertApprovalMembership(
    tx: Prisma.TransactionClient,
    userId: string,
    orgId: string,
  ) {
    const membership = await tx.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
      select: { role: true },
    });
    if (membership?.role !== 'ADMIN') throw new ForbiddenException();
  }

  private async assertCampaignSources(
    tx: Prisma.TransactionClient,
    orgId: string,
    campaignId: string,
    lanes: { accountId: string }[],
  ) {
    const sources = [
      { kind: 'ZALO_CAMPAIGN', sourceId: campaignId },
      ...lanes.map((lane) => ({
        kind: 'ZALO_ACCOUNT',
        sourceId: lane.accountId,
      })),
    ];
    const assignments = await tx.mcpOrganizationSource.count({
      where: { orgId, OR: sources },
    });
    if (assignments !== sources.length) throw new ForbiddenException();
  }

  private async approvalPreview(
    tx: Prisma.TransactionClient,
    userId: string,
    id: string,
    dto: BulkApprovalIntentDto,
  ) {
    await this.assertApprovalMembership(tx, userId, dto.orgId);
    const campaign = await tx.zaloBulkCampaign.findFirst({
      where: { id, userId },
      include: {
        lanes: {
          orderBy: { id: 'asc' },
          select: { accountId: true, revision: true },
        },
      },
    });
    if (!campaign) throw new NotFoundException();
    await this.assertCampaignSources(tx, dto.orgId, id, campaign.lanes);
    const supported =
      dto.action === 'schedule'
        ? ['DRAFT', 'SCHEDULED']
        : ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'];
    if (!supported.includes(campaign.status)) throw new ConflictException();
    if (dto.action === 'cancel' && dto.scheduledAt !== undefined)
      throw new BadRequestException();
    const scheduledAt =
      dto.action === 'schedule'
        ? parseBulkSchedule(
            dto.scheduledAt!,
            await databaseNow(tx),
          ).toISOString()
        : null;
    const snapshot = createHash('sha256')
      .update(
        JSON.stringify([
          userId,
          dto.orgId,
          campaign.id,
          dto.action,
          campaign.revision,
          campaign.status,
          campaign.fingerprint,
          campaign.lanes,
          scheduledAt,
        ]),
      )
      .digest('hex');
    return {
      campaignId: id,
      action: dto.action,
      orgId: dto.orgId,
      name: campaign.name,
      recipientCount: campaign.total,
      revision: campaign.revision,
      accountIds: campaign.lanes.map((lane) => lane.accountId),
      scheduledAt,
      snapshot,
    };
  }

  previewApproval(userId: string, id: string, dto: BulkApprovalIntentDto) {
    return this.prisma.$transaction(async (tx) => {
      await lockCampaign(tx, id);
      return this.approvalPreview(tx, userId, id, dto);
    });
  }

  async createApproval(userId: string, id: string, dto: CreateBulkApprovalDto) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash)))
      throw new ForbiddenException();
    return this.prisma.$transaction(async (tx) => {
      await lockCampaign(tx, id);
      const preview = await this.approvalPreview(tx, userId, id, dto);
      if (preview.snapshot !== dto.snapshot)
        throw new ConflictException({ error: 'BULK_APPROVAL_STALE' });
      const now = await databaseNow(tx);
      const approval = await tx.zaloBulkApproval.create({
        data: {
          campaignId: id,
          userId,
          orgId: dto.orgId,
          action: dto.action,
          snapshot: preview.snapshot,
          scheduledAt: preview.scheduledAt,
          expiresAt: new Date(now.getTime() + 5 * 60_000),
        },
      });
      return { approvalId: approval.id, expiresAt: approval.expiresAt };
    });
  }

  private async consumeApproval(
    tx: Prisma.TransactionClient,
    userId: string,
    campaignId: string,
    action: 'schedule' | 'cancel',
    approval: { id: string; orgId: string },
    input?: string,
  ) {
    await this.assertApprovalMembership(tx, userId, approval.orgId);
    const record = await tx.zaloBulkApproval.findFirst({
      where: {
        id: approval.id,
        campaignId,
        userId,
        orgId: approval.orgId,
        action,
      },
    });
    if (!record)
      throw new ForbiddenException({ error: 'BULK_APPROVAL_REQUIRED' });
    // A replay returns the current summary without repeating a transition.
    if (input !== undefined && input !== record.scheduledAt?.toISOString())
      throw new ConflictException({ error: 'BULK_APPROVAL_STALE' });
    if (record.consumedAt) {
      const lanes = await tx.zaloBulkLane.findMany({
        where: { campaignId },
        select: { accountId: true },
      });
      await this.assertCampaignSources(tx, approval.orgId, campaignId, lanes);
      return false;
    }
    const now = await databaseNow(tx);
    if (record.expiresAt <= now)
      throw new ConflictException({ error: 'BULK_APPROVAL_EXPIRED' });
    const preview = await this.approvalPreview(tx, userId, campaignId, {
      orgId: approval.orgId,
      action,
      scheduledAt: input,
    });
    if (preview.snapshot !== record.snapshot)
      throw new ConflictException({ error: 'BULK_APPROVAL_STALE' });
    await tx.zaloBulkApproval.update({
      where: { id: record.id },
      data: { consumedAt: now },
    });
    return true;
  }

  async schedule(
    userId: string,
    id: string,
    input: string,
    approval?: { id: string; orgId: string },
  ) {
    const existing = await this.owned(userId, id);
    if (!approval && !['DRAFT', 'SCHEDULED'].includes(existing.status))
      throw new ConflictException(
        'Chỉ chiến dịch nháp hoặc đã hẹn giờ mới đổi được lịch.',
      );
    await this.prisma.$transaction(async (tx) => {
      await lockCampaign(tx, id);
      if (
        approval &&
        !(await this.consumeApproval(
          tx,
          userId,
          id,
          'schedule',
          approval,
          input,
        ))
      )
        return;
      if (!this.workerEnabled) throw this.workerDisabled();
      const scheduledAt = parseBulkSchedule(input, await databaseNow(tx));
      const campaign = await tx.zaloBulkCampaign.findFirstOrThrow({
        where: { id, userId },
      });
      if (!['DRAFT', 'SCHEDULED'].includes(campaign.status))
        throw new ConflictException('Trạng thái chiến dịch đã thay đổi.');
      const lanes = await tx.zaloBulkLane.updateMany({
        where: {
          campaignId: id,
          status: { in: ['DRAFT', 'SCHEDULED'] },
          leaseToken: null,
        },
        data: {
          status: 'SCHEDULED',
          scheduledAt,
          revision: { increment: 1 },
        },
      });
      if (!lanes.count)
        throw new ConflictException('Chiến dịch không còn phần việc để hẹn.');
      await tx.zaloBulkCampaign.update({
        where: { id },
        data: {
          status: 'SCHEDULED',
          scheduledAt,
          pauseReason: null,
          revision: { increment: 1 },
        },
      });
      await tx.zaloBulkEvent.create({
        data: {
          campaignId: id,
          kind: 'SCHEDULED',
          data: scheduleEvent(userId, scheduledAt, campaign.scheduledAt),
        },
      });
    });
    this.signals.publish(id);
    this.signals.wake();
    return this.summary(userId, id);
  }

  async unschedule(userId: string, id: string) {
    const existing = await this.owned(userId, id);
    if (existing.status === 'DRAFT') return this.summary(userId, id);
    await this.prisma.$transaction(async (tx) => {
      await lockCampaign(tx, id);
      const campaign = await tx.zaloBulkCampaign.findFirstOrThrow({
        where: { id, userId },
      });
      if (campaign.status !== 'SCHEDULED')
        throw new ConflictException(
          'Chiến dịch đã chạy hoặc đã kết thúc, không thể hủy lịch. Hãy dùng tạm dừng hoặc hủy chiến dịch.',
        );
      const others = await tx.zaloBulkLane.count({
        where: { campaignId: id, status: { not: 'SCHEDULED' } },
      });
      if (others)
        throw new ConflictException('Chiến dịch đã có phần việc bắt đầu chạy.');
      await tx.zaloBulkLane.updateMany({
        where: { campaignId: id, status: 'SCHEDULED', leaseToken: null },
        data: {
          status: 'DRAFT',
          scheduledAt: null,
          revision: { increment: 1 },
        },
      });
      await tx.zaloBulkCampaign.update({
        where: { id },
        data: {
          status: 'DRAFT',
          scheduledAt: null,
          revision: { increment: 1 },
        },
      });
      await tx.zaloBulkEvent.create({
        data: {
          campaignId: id,
          kind: 'SCHEDULE_CANCELLED',
          data: {
            actorId: userId,
            previousScheduledAt: campaign.scheduledAt?.toISOString() ?? null,
          },
        },
      });
    });
    this.signals.publish(id);
    return this.summary(userId, id);
  }

  async pause(userId: string, id: string) {
    await this.owned(userId, id);
    await this.prisma.$transaction(async (tx) => {
      await lockCampaign(tx, id);
      const changed = await tx.zaloBulkCampaign.updateMany({
        where: {
          id,
          userId,
          status: { in: ['DRAFT', 'SCHEDULED', 'RUNNING'] },
        },
        data: {
          status: 'PAUSED',
          pauseReason: 'ADMIN_PAUSED',
          revision: { increment: 1 },
        },
      });
      if (!changed.count) return;
      await tx.zaloBulkLane.updateMany({
        where: { campaignId: id, status: 'SCHEDULED' },
        data: {
          status: 'PAUSED',
          pauseReason: SCHEDULE_PAUSED,
          revision: { increment: 1 },
        },
      });
      await tx.zaloBulkLane.updateMany({
        where: { campaignId: id, status: { in: ['DRAFT', 'RUNNING'] } },
        data: {
          status: 'PAUSED',
          pauseReason: 'ADMIN_PAUSED',
          revision: { increment: 1 },
        },
      });
      await tx.zaloBulkEvent.create({
        data: {
          campaignId: id,
          kind: 'PAUSED',
          data: { actorId: userId, reason: 'ADMIN_PAUSED' },
        },
      });
    });
    this.signals.publish(id);
    return this.summary(userId, id);
  }

  async recipients(
    userId: string,
    id: string,
    page: BulkPageDto & Partial<BulkRecipientsDto>,
  ) {
    const campaign = await this.owned(userId, id);
    const items = await this.prisma.zaloBulkRecipient.findMany({
      where: { campaignId: id },
      orderBy: { rowNumber: 'asc' },
      skip: (page.page - 1) * page.limit,
      take: page.limit,
      include: {
        ...(page.includeMessages !== false
          ? { messages: { orderBy: { position: 'asc' as const } } }
          : {}),
        lane: { select: { accountId: true } },
        _count: { select: { messages: true } },
      },
    });
    const sent = items.length
      ? await this.prisma.zaloBulkMessage.groupBy({
          by: ['recipientId'],
          where: {
            recipientId: { in: items.map((item) => item.id) },
            status: 'SENT',
          },
          _count: { _all: true },
        })
      : [];
    const counts = new Map(
      sent.map((item) => [item.recipientId, item._count._all]),
    );
    return {
      items: items.map(({ _count, lane, ...item }) => ({
        ...item,
        accountId: lane.accountId,
        totalMessages: _count.messages,
        sentMessages: counts.get(item.id) ?? 0,
      })),
      total: campaign.total,
      page: page.page,
      limit: page.limit,
    };
  }

  async messages(
    userId: string,
    id: string,
    recipientId: string,
    page: BulkPageDto,
  ) {
    const recipient = await this.prisma.zaloBulkRecipient.findFirst({
      where: { id: recipientId, campaignId: id, campaign: { userId } },
      select: { id: true },
    });
    if (!recipient) throw new NotFoundException('Không tìm thấy khách hàng.');
    const [items, total] = await this.prisma.$transaction([
      this.prisma.zaloBulkMessage.findMany({
        where: { recipientId },
        orderBy: { position: 'asc' },
        skip: (page.page - 1) * page.limit,
        take: page.limit,
      }),
      this.prisma.zaloBulkMessage.count({ where: { recipientId } }),
    ]);
    return { items, total, ...page };
  }

  async asset(userId: string, id: string, assetId: string) {
    const asset = await this.prisma.zaloBulkAsset.findFirst({
      where: {
        id: assetId,
        userId,
        messages: { some: { recipient: { campaignId: id } } },
      },
      select: { contentType: true, data: true },
    });
    if (!asset) throw new NotFoundException('Không tìm thấy ảnh.');
    return { contentType: asset.contentType, data: Buffer.from(asset.data) };
  }

  async cancel(
    userId: string,
    id: string,
    approval?: { id: string; orgId: string },
  ) {
    await this.prisma.$transaction(
      async (tx) => {
        await lockCampaign(tx, id);
        if (
          approval &&
          !(await this.consumeApproval(tx, userId, id, 'cancel', approval))
        )
          return;
        const current = await tx.zaloBulkCampaign.findFirst({
          where: { id, userId },
          select: { id: true },
        });
        if (!current) throw new NotFoundException('Không tìm thấy chiến dịch.');
        const requested = await tx.zaloBulkCampaign.updateMany({
          where: {
            id,
            status: { in: ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'] },
          },
          data: {
            status: 'CANCELLING',
            pauseReason: 'ADMIN_CANCELLED',
            revision: { increment: 1 },
          },
        });
        if (requested.count) {
          await tx.zaloBulkLane.updateMany({
            where: {
              campaignId: id,
              status: { in: ['DRAFT', 'SCHEDULED', 'RUNNING', 'PAUSED'] },
            },
            data: {
              status: 'CANCELLING',
              pauseReason: 'ADMIN_CANCELLED',
              revision: { increment: 1 },
            },
          });
          await tx.zaloBulkEvent.create({
            data: {
              campaignId: id,
              kind: 'CANCEL_REQUESTED',
              data: { actorId: userId },
            },
          });
        }
        const cancelling = await tx.zaloBulkLane.findMany({
          where: { campaignId: id, status: 'CANCELLING' },
          select: { id: true },
        });
        for (const lane of cancelling) await settleLane(tx, lane.id);
        await refreshCampaign(tx, id);
      },
      { timeout: 30_000 },
    );
    this.signals.publish(id);
    this.signals.wake();
    return this.summary(userId, id);
  }

  async export(
    userId: string,
    id: string,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    await this.owned(userId, id);
    if (this.exports >= 2)
      throw new ServiceUnavailableException(
        'Đang tạo tệp kết quả khác. Vui lòng thử lại sau.',
      );
    this.exports++;
    try {
      return await this.workbook.exportWorkbook(userId, id, signal);
    } finally {
      this.exports--;
    }
  }

  async stream(
    userId: string,
    id: string,
    cursor?: string,
    snapshotOnly = false,
  ): Promise<Observable<MessageEvent>> {
    await this.owned(userId, id);
    if (
      cursor !== undefined &&
      (!/^\d{1,19}$/.test(cursor) || BigInt(cursor) > 9223372036854775807n)
    )
      throw new BadRequestException('Cursor sự kiện không hợp lệ.');
    return defer(() => {
      if ((this.streams.get(userId) ?? 0) >= 3)
        throw new ConflictException(
          'Tối đa 3 kết nối tiến độ cho mỗi người dùng.',
        );
      this.streams.set(userId, (this.streams.get(userId) ?? 0) + 1);
      let after = BigInt(cursor ?? '0'),
        lastRevision = -1,
        lastAccessCheck = Date.now(),
        lastEmit = Date.now();
      const triggers = merge(
        timer(1_000, 2_000),
        this.signals.changes$.pipe(filter((changed) => changed === id)),
      ).pipe(
        throttleTime(25, asyncScheduler, { leading: true, trailing: true }),
      );
      const updates = triggers.pipe(
        concatMap(async () => {
          if (Date.now() - lastAccessCheck >= 10_000) {
            lastAccessCheck = Date.now();
            if (!(await this.isCampaignAdmin(userId)))
              throw new NotFoundException('Quyền truy cập đã thay đổi.');
          }
          const state = await this.revisionOf(userId, id);
          const events = snapshotOnly
            ? []
            : await this.prisma.zaloBulkEvent.findMany({
                where: { campaignId: id, id: { gt: after } },
                orderBy: { id: 'asc' },
                take: 100,
              });
          if (events.length) after = events[events.length - 1].id;
          const updates: MessageEvent[] = events.map(
            (event) =>
              ({
                id: event.id.toString(),
                type: event.kind,
                data: {
                  ...(event.data as object),
                  createdAt: event.createdAt.toISOString(),
                },
              }) as MessageEvent,
          );
          if (state.revision !== lastRevision || events.length) {
            const data = await this.summary(userId, id);
            lastRevision = data.revision;
            updates.push({ type: 'snapshot', id: data.lastEventId, data });
          } else if (Date.now() - lastEmit >= 14_000) {
            updates.push({
              type: 'heartbeat',
              data: { at: new Date().toISOString() },
            });
          }
          if (updates.length) lastEmit = Date.now();
          return updates;
        }),
        concatMap((events) => from(events)),
      );
      return concat(
        from(this.summary(userId, id)).pipe(
          map((data) => {
            lastRevision = data.revision;
            if (cursor === undefined) after = BigInt(data.lastEventId);
            return {
              type: 'snapshot',
              ...(cursor === undefined ? { id: data.lastEventId } : {}),
              data,
            } as MessageEvent;
          }),
        ),
        updates,
      ).pipe(
        takeUntil(this.shutdown),
        finalize(() => {
          const count = (this.streams.get(userId) ?? 1) - 1;
          if (count) this.streams.set(userId, count);
          else this.streams.delete(userId);
        }),
      );
    });
  }
}
