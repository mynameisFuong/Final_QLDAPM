import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  SearchZaloGlobalDto,
  ZALO_GLOBAL_RESULT_TYPES,
  ZaloGlobalResultType,
} from './dto/search-zalo-global.dto';
import { mapSharedMessage } from './zalo-inbox-conversation.service';
import { I18nContext } from 'nestjs-i18n';

const MAX_UNBOUNDED_MESSAGES = 50_000;
const MAX_SOURCE_TAKE = 101;

const MESSAGE_TYPES: readonly ZaloGlobalResultType[] = [
  'MESSAGE',
  'IMAGE',
  'VIDEO',
  'FILE',
];

type GlobalCursor = { at: string; key: string; scope: string };
/** Narrows message-backed results; friends and groups have no sender. */
type MessageScope = { conversationId?: string; senderId?: string };
type GlobalResult = {
  resultType: ZaloGlobalResultType;
  resultId: string;
  title: string;
  subtitle: string | null;
  avatarUrl: string | null;
  sourceAccountId: string;
  sourceAccountName: string | null;
  conversationId: string | null;
  messageId: string | null;
  threadId: string | null;
  threadType: 'USER' | 'GROUP' | null;
  occurredAt: string;
  location: { conversationId: string; messageId: string } | null;
  media: {
    url: string | null;
    thumbnailUrl: string | null;
    filename: string | null;
    mimeType: string | null;
    fileSize: number | null;
  } | null;
};

@Injectable()
export class ZaloGlobalSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(ownerId: string, dto: SearchZaloGlobalDto) {
    const q = dto.q.trim();
    if (q.length < 2)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.keywordMinLength'),
      );
    const from = dto.from ? new Date(dto.from) : null;
    const to = dto.to ? new Date(dto.to) : null;
    if (from && to && from > to)
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidTimeRange'),
      );
    const messageScope: MessageScope = {
      ...(dto.conversationId ? { conversationId: dto.conversationId } : {}),
      ...(dto.senderId ? { senderId: dto.senderId } : {}),
    };
    const scoped = Object.keys(messageScope).length > 0;
    const requested = dto.types
      ? (dto.types.split(',') as ZaloGlobalResultType[])
      : [...(scoped ? MESSAGE_TYPES : ZALO_GLOBAL_RESULT_TYPES)];
    if (scoped && requested.some((type) => !isMessageType(type)))
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.messageFiltersNeedMessageTypes'),
      );
    const types = new Set<ZaloGlobalResultType>(requested);
    const scope = fingerprint(
      q,
      dto.accountId,
      [...types],
      dto.from,
      dto.to,
      messageScope,
    );
    const cursor = dto.cursor ? decodeCursor(dto.cursor, scope) : null;
    const accounts = await this.prisma.zaloPersonalConnection.findMany({
      where: {
        userId: ownerId,
        ...(dto.accountId ? { id: dto.accountId } : {}),
      },
      select: {
        id: true,
        displayName: true,
        lastSyncedAt: true,
        timelineExhaustedUser: true,
        timelineExhaustedGroup: true,
      },
      orderBy: { id: 'asc' },
    });
    if (dto.accountId && !accounts.length)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.accountNotFound'),
      );
    const accountIds = accounts.map((account) => account.id);
    if (!accountIds.length) return this.empty(q, dto, types, accounts);
    if (dto.conversationId) {
      const owned = await this.prisma.zaloConversation.findFirst({
        where: {
          id: dto.conversationId,
          accountId: { in: accountIds },
          account: { userId: ownerId },
        },
        select: { id: true },
      });
      if (!owned)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.conversationNotFound'),
        );
    }

    if (!from && !to && [...types].some((type) => isMessageType(type))) {
      const count = await this.prisma.zaloMessage.count({
        where: {
          conversation: {
            accountId: { in: accountIds },
            account: { userId: ownerId },
          },
          hiddenForSelfAt: null,
          undoneAt: null,
          ...messageWhere(messageScope),
        },
      });
      if (count > MAX_UNBOUNDED_MESSAGES)
        throw new BadRequestException(
          I18nContext.current()!.t('zalo.historyTooLargeAddFromTo'),
        );
    }

    const take = Math.min(MAX_SOURCE_TAKE, dto.limit * 2 + 1);
    const time = dateWhere(from, to, cursor);
    const accountName = new Map(
      accounts.map((account) => [account.id, account.displayName]),
    );
    const work: Promise<GlobalResult[]>[] = [];
    if (types.has('FRIEND'))
      work.push(this.friends(ownerId, accountIds, q, time, take, accountName));
    if (types.has('GROUP'))
      work.push(this.groups(ownerId, accountIds, q, time, take, accountName));
    if (types.has('MESSAGE'))
      work.push(
        this.messages(
          ownerId,
          accountIds,
          q,
          from,
          to,
          cursor,
          take,
          messageScope,
        ),
      );
    if ([...types].some((type) => ['IMAGE', 'VIDEO', 'FILE'].includes(type)))
      work.push(
        this.media(
          ownerId,
          accountIds,
          q,
          types,
          from,
          to,
          cursor,
          take,
          messageScope,
        ),
      );
    const candidates = (await Promise.all(work)).flat().sort(compareResults);
    const afterCursor = cursor
      ? candidates.filter((item) => compareTuple(item, cursor) < 0)
      : candidates;
    const page = afterCursor.slice(0, dto.limit);
    const hasMore = afterCursor.length > dto.limit;
    const last = page.at(-1);
    return {
      source: 'LOCAL_SYNCED_DATABASE',
      query: q,
      filters: {
        accountId: dto.accountId ?? null,
        types: [...types],
        conversationId: dto.conversationId ?? null,
        senderId: dto.senderId ?? null,
        from: dto.from ?? null,
        to: dto.to ?? null,
      },
      items: page,
      pagination: {
        limit: dto.limit,
        hasMore,
        nextCursor: hasMore && last ? encodeCursor(last, scope) : null,
      },
      coverage: coverage(accounts),
    };
  }

  private async friends(
    ownerId: string,
    accountIds: string[],
    q: string,
    updatedAt: object,
    take: number,
    accountName: Map<string, string | null>,
  ): Promise<GlobalResult[]> {
    const profilePaths = [
      'zaloName',
      'status',
      'phoneNumber',
      'dateOfBirthText',
    ];
    const rows = await this.prisma.zaloFriend.findMany({
      where: {
        accountId: { in: accountIds },
        account: { userId: ownerId },
        updatedAt,
        OR: [
          { name: { contains: q } },
          { zaloUserId: { contains: q } },
          ...profilePaths.map((path) => ({
            profile: { path: `$.${path}`, string_contains: q },
          })),
        ],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take,
      select: {
        id: true,
        accountId: true,
        zaloUserId: true,
        name: true,
        avatar: true,
        updatedAt: true,
      },
    });
    const conversations = await this.prisma.zaloConversation.findMany({
      where: {
        account: { userId: ownerId },
        accountId: { in: accountIds },
        threadType: 'USER',
        threadId: { in: rows.map((row) => row.zaloUserId) },
      },
      select: { id: true, accountId: true, threadId: true },
    });
    const conversationId = new Map(
      conversations.map((row) => [`${row.accountId}:${row.threadId}`, row.id]),
    );
    return rows.map((row) => ({
      resultType: 'FRIEND',
      resultId: row.id,
      title: row.name ?? row.zaloUserId,
      subtitle: `Zalo ID: ${row.zaloUserId}`,
      avatarUrl: safeUrl(row.avatar),
      sourceAccountId: row.accountId,
      sourceAccountName: accountName.get(row.accountId) ?? null,
      conversationId:
        conversationId.get(`${row.accountId}:${row.zaloUserId}`) ?? null,
      messageId: null,
      threadId: row.zaloUserId,
      threadType: 'USER',
      occurredAt: row.updatedAt.toISOString(),
      location: null,
      media: null,
    }));
  }

  private async groups(
    ownerId: string,
    accountIds: string[],
    q: string,
    updatedAt: object,
    take: number,
    accountName: Map<string, string | null>,
  ): Promise<GlobalResult[]> {
    const rows = await this.prisma.zaloConversation.findMany({
      where: {
        accountId: { in: accountIds },
        account: { userId: ownerId },
        threadType: 'GROUP',
        updatedAt,
        OR: [{ displayName: { contains: q } }, { threadId: { contains: q } }],
      },
      orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
      take,
      select: {
        id: true,
        accountId: true,
        threadId: true,
        displayName: true,
        avatarUrl: true,
        groupMemberCount: true,
        updatedAt: true,
      },
    });
    return rows.map((row) => ({
      resultType: 'GROUP',
      resultId: row.id,
      title: row.displayName ?? `Nhóm ${row.threadId}`,
      subtitle:
        row.groupMemberCount === null
          ? `Group ID: ${row.threadId}`
          : `${row.groupMemberCount} thành viên · ${row.threadId}`,
      avatarUrl: safeUrl(row.avatarUrl),
      sourceAccountId: row.accountId,
      sourceAccountName: accountName.get(row.accountId) ?? null,
      conversationId: row.id,
      messageId: null,
      threadId: row.threadId,
      threadType: 'GROUP',
      occurredAt: row.updatedAt.toISOString(),
      location: null,
      media: null,
    }));
  }

  private async messages(
    ownerId: string,
    accountIds: string[],
    q: string,
    from: Date | null,
    to: Date | null,
    cursor: GlobalCursor | null,
    take: number,
    scope: MessageScope,
  ): Promise<GlobalResult[]> {
    const rows = await this.prisma.zaloMessage.findMany({
      where: {
        conversation: {
          accountId: { in: accountIds },
          account: { userId: ownerId },
        },
        hiddenForSelfAt: null,
        undoneAt: null,
        ...messageWhere(scope),
        body: { contains: q },
        sentAt: dateWhere(from, to, cursor),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take,
      select: messageSelect,
    });
    return rows.map((row) => messageResult(row, 'MESSAGE'));
  }

  private async media(
    ownerId: string,
    accountIds: string[],
    q: string,
    types: Set<ZaloGlobalResultType>,
    from: Date | null,
    to: Date | null,
    cursor: GlobalCursor | null,
    take: number,
    scope: MessageScope,
  ): Promise<GlobalResult[]> {
    const paths = [
      'fileName',
      'filename',
      'title',
      'name',
      'description',
      'mimeType',
      'mimetype',
      'contentType',
    ];
    const rows = await this.prisma.zaloMessage.findMany({
      where: {
        conversation: {
          accountId: { in: accountIds },
          account: { userId: ownerId },
        },
        hiddenForSelfAt: null,
        undoneAt: null,
        ...messageWhere(scope),
        attachment: { not: Prisma.DbNull },
        sentAt: dateWhere(from, to, cursor),
        OR: [
          { body: { contains: q } },
          ...paths.map((path) => ({
            attachment: { path: `$.${path}`, string_contains: q },
          })),
        ],
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take,
      select: messageSelect,
    });
    return rows.flatMap((row) =>
      mapSharedMessage(row).flatMap(({ bucket, value }) => {
        const type =
          bucket === 'images'
            ? 'IMAGE'
            : bucket === 'videos'
              ? 'VIDEO'
              : bucket === 'files'
                ? 'FILE'
                : null;
        if (!type || !types.has(type)) return [];
        return [messageResult(row, type, value)];
      }),
    );
  }

  private empty(
    q: string,
    dto: SearchZaloGlobalDto,
    types: Set<ZaloGlobalResultType>,
    accounts: Array<{
      id: string;
      lastSyncedAt: Date | null;
      timelineExhaustedUser: boolean;
      timelineExhaustedGroup: boolean;
    }>,
  ) {
    return {
      source: 'LOCAL_SYNCED_DATABASE',
      query: q,
      filters: {
        accountId: dto.accountId ?? null,
        types: [...types],
        conversationId: dto.conversationId ?? null,
        senderId: dto.senderId ?? null,
        from: dto.from ?? null,
        to: dto.to ?? null,
      },
      items: [],
      pagination: { limit: dto.limit, hasMore: false, nextCursor: null },
      coverage: coverage(accounts),
    };
  }
}

const messageSelect = {
  id: true,
  zaloMessageId: true,
  body: true,
  messageType: true,
  attachment: true,
  sentAt: true,
  senderId: true,
  senderName: true,
  isFromSelf: true,
  conversation: {
    select: {
      id: true,
      accountId: true,
      threadId: true,
      threadType: true,
      displayName: true,
      avatarUrl: true,
      account: { select: { displayName: true } },
    },
  },
} satisfies Prisma.ZaloMessageSelect;

type MessageRow = Prisma.ZaloMessageGetPayload<{
  select: typeof messageSelect;
}>;

function messageResult(
  row: MessageRow,
  resultType: 'MESSAGE' | 'IMAGE' | 'VIDEO' | 'FILE',
  shared?: Record<string, unknown>,
): GlobalResult {
  return {
    resultType,
    resultId: resultType === 'MESSAGE' ? row.id : `${row.id}:${resultType}`,
    title:
      resultType === 'MESSAGE'
        ? (row.senderName ?? row.conversation.displayName ?? 'Tin nhắn Zalo')
        : String(
            shared?.filename ?? row.conversation.displayName ?? resultType,
          ),
    subtitle:
      resultType === 'MESSAGE' ? row.body : (row.body ?? row.messageType),
    avatarUrl: safeUrl(row.conversation.avatarUrl),
    sourceAccountId: row.conversation.accountId,
    sourceAccountName: row.conversation.account.displayName,
    conversationId: row.conversation.id,
    messageId: row.id,
    threadId: row.conversation.threadId,
    threadType: row.conversation.threadType,
    occurredAt: row.sentAt.toISOString(),
    location: { conversationId: row.conversation.id, messageId: row.id },
    media:
      resultType === 'MESSAGE'
        ? null
        : {
            url: nullableString(shared?.url),
            thumbnailUrl: nullableString(shared?.thumbnail),
            filename: nullableString(shared?.filename),
            mimeType: nullableString(shared?.mimeType),
            fileSize:
              typeof shared?.filesize === 'number' ? shared.filesize : null,
          },
  };
}

function dateWhere(
  from: Date | null,
  to: Date | null,
  cursor: GlobalCursor | null,
) {
  return {
    ...(from ? { gte: from } : {}),
    ...(to ? { lte: to } : {}),
    ...(cursor ? { lte: new Date(cursor.at) } : {}),
  };
}

function isMessageType(type: ZaloGlobalResultType) {
  return MESSAGE_TYPES.includes(type);
}

/** Sender and thread filters, shared by the message and media queries. */
function messageWhere(scope: MessageScope) {
  return {
    ...(scope.conversationId ? { conversationId: scope.conversationId } : {}),
    ...(scope.senderId ? { senderId: scope.senderId } : {}),
  };
}

function resultKey(item: GlobalResult) {
  return `${item.resultType}:${item.resultId}`;
}

function compareResults(left: GlobalResult, right: GlobalResult) {
  return (
    right.occurredAt.localeCompare(left.occurredAt) ||
    resultKey(right).localeCompare(resultKey(left))
  );
}

function compareTuple(item: GlobalResult, cursor: GlobalCursor) {
  return (
    item.occurredAt.localeCompare(cursor.at) ||
    resultKey(item).localeCompare(cursor.key)
  );
}

function fingerprint(
  q: string,
  accountId: string | undefined,
  types: string[],
  from: string | undefined,
  to: string | undefined,
  messageScope: MessageScope,
) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        q.toLocaleLowerCase('vi'),
        accountId ?? null,
        [...types].sort(),
        from ?? null,
        to ?? null,
        messageScope.conversationId ?? null,
        messageScope.senderId ?? null,
      ]),
    )
    .digest('hex')
    .slice(0, 16);
}

function encodeCursor(item: GlobalResult, scope: string) {
  return Buffer.from(
    JSON.stringify({ at: item.occurredAt, key: resultKey(item), scope }),
  ).toString('base64url');
}

function decodeCursor(value: string, scope: string): GlobalCursor {
  try {
    const parsed = JSON.parse(
      Buffer.from(value, 'base64url').toString('utf8'),
    ) as GlobalCursor;
    if (
      !parsed.at ||
      !parsed.key ||
      parsed.scope !== scope ||
      Number.isNaN(new Date(parsed.at).getTime())
    )
      throw new Error();
    return parsed;
  } catch {
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.invalidSearchCursor'),
    );
  }
}

function coverage(
  accounts: Array<{
    id: string;
    lastSyncedAt: Date | null;
    timelineExhaustedUser: boolean;
    timelineExhaustedGroup: boolean;
  }>,
) {
  return {
    scope: 'SYNCED_LOCAL_DATA_ONLY',
    completeZaloHistory: false,
    note: 'Chỉ tìm trong dữ liệu đã đồng bộ và còn được phép lưu tại MARTECH100.',
    accounts: accounts.map((account) => ({
      sourceAccountId: account.id,
      lastSyncedAt: account.lastSyncedAt?.toISOString() ?? null,
      userHistoryExhausted: account.timelineExhaustedUser,
      groupHistoryExhausted: account.timelineExhaustedGroup,
    })),
  };
}

function safeUrl(value: string | null) {
  return value && /^https?:\/\//i.test(value) ? value : null;
}

function nullableString(value: unknown) {
  return typeof value === 'string' && value ? value : null;
}
