import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { isZaloStatusUsable } from './zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import { safeZaloImage, identityKey } from './zalo-customer-identity.resolver';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
} from './zalo-personal.connector';
import { I18nContext } from 'nestjs-i18n';

export type GroupMemberProfile = {
  userId: string;
  displayName: string | null;
  avatarUrl: string | null;
  sourceAccountId: string;
  source: 'FRIEND_CACHE' | 'GROUP_CACHE' | 'ACCOUNT_CACHE';
};
type CachedGroup = {
  members: Map<string, GroupMemberProfile>;
  currentIds: Set<string>;
  syncedAt: number;
  totalMembers: number | null;
  metadata?: {
    name: string | null;
    avatarUrl: string | null;
    description?: string | null;
    creatorId?: string | null;
    adminIds?: string[];
  };
};
type MessageContext = {
  account?: {
    externalUserId?: string | null;
    displayName?: string | null;
    avatarUrl?: string | null;
  };
  accountId: string;
  threadId: string;
  threadType: string;
  messages: { senderId: string | null; isFromSelf?: boolean }[];
};
const TTL = 6 * 60 * 60_000;

@Injectable()
export class ZaloGroupMembersService {
  private readonly cache = new Map<string, CachedGroup>();
  private readonly requests = new Map<string, Promise<void>>();
  private readonly retryAfter = new Map<string, number>();
  private active = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector?: ZaloPersonalConnector,
  ) {}

  private key(ownerId: string, accountId: string, groupId: string) {
    return `${ownerId}:${accountId}:GROUP:${groupId}`;
  }

  invalidate(ownerId: string, accountId: string, groupId: string) {
    const key = this.key(ownerId, accountId, groupId);
    const cached = this.cache.get(key);
    if (cached) cached.syncedAt = 0;
    this.retryAfter.delete(key);
  }

  /** Receives already-authorized metadata; never creates CRM records. */
  remember(
    ownerId: string,
    accountId: string,
    groupId: string,
    members: {
      userId: string;
      displayName: string | null;
      avatarUrl: string | null;
    }[],
    totalMembers: number | null,
    metadata?: CachedGroup['metadata'],
  ) {
    const key = this.key(ownerId, accountId, groupId);
    const previous = this.cache.get(key);
    const saved = new Map(previous?.members ?? []);
    const currentIds = new Set<string>();
    for (const member of members) {
      if (!member.userId) continue;
      currentIds.add(member.userId);
      saved.set(member.userId, {
        userId: member.userId,
        displayName: member.displayName,
        avatarUrl: safeZaloImage(member.avatarUrl),
        sourceAccountId: accountId,
        source: 'GROUP_CACHE',
      });
    }
    // Keep departed members for historical messages, not as current members.
    this.cache.delete(key);
    this.cache.set(key, {
      members: saved,
      currentIds,
      syncedAt: Date.now(),
      totalMembers,
      metadata: metadata ?? previous?.metadata,
    });
    while (this.cache.size > 200)
      this.cache.delete(this.cache.keys().next().value!);
  }

  /** Database/cache-only enrichment. No provider requests on message reads. */
  async resolveSenders(ownerId: string, contexts: MessageContext[]) {
    const ids = [
      ...new Set(
        contexts
          .flatMap((c) => c.messages.map((m) => m.senderId))
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const result = new Map<string, GroupMemberProfile>();
    if (!ids.length) return result;
    for (const c of contexts) {
      if (c.threadType !== 'GROUP') continue;
      const cached = this.cache.get(this.key(ownerId, c.accountId, c.threadId));
      for (const m of c.messages) {
        const member = m.senderId ? cached?.members.get(m.senderId) : null;
        if (member)
          result.set(`${c.accountId}:GROUP:${c.threadId}:${m.senderId}`, {
            ...member,
            avatarUrl: safeZaloImage(member.avatarUrl),
          });
      }
    }
    const friends = await this.prisma.zaloFriend.findMany({
      where: {
        account: { userId: ownerId },
        accountId: { in: [...new Set(contexts.map((c) => c.accountId))] },
        zaloUserId: { in: ids },
      },
      select: { accountId: true, zaloUserId: true, name: true, avatar: true },
    });
    const friendMap = new Map(
      friends.map((f) => [identityKey(f.accountId, f.zaloUserId), f]),
    );
    for (const c of contexts)
      for (const m of c.messages) {
        if (!m.senderId) continue;
        const friend = friendMap.get(identityKey(c.accountId, m.senderId));
        if (!friend) continue;
        const key = `${c.accountId}:${c.threadType}:${c.threadId}:${m.senderId}`;
        const group = result.get(key);
        result.set(key, {
          userId: m.senderId,
          displayName: friend.name ?? group?.displayName ?? null,
          avatarUrl: safeZaloImage(friend.avatar) ?? group?.avatarUrl ?? null,
          sourceAccountId: c.accountId,
          source: 'FRIEND_CACHE',
        });
      }
    for (const c of contexts)
      for (const message of c.messages) {
        if (
          !message.senderId ||
          !c.account?.externalUserId ||
          (!message.isFromSelf && message.senderId !== c.account.externalUserId)
        )
          continue;
        result.set(
          `${c.accountId}:${c.threadType}:${c.threadId}:${message.senderId}`,
          {
            userId: c.account.externalUserId,
            displayName: c.account.displayName ?? null,
            avatarUrl: safeZaloImage(c.account.avatarUrl),
            sourceAccountId: c.accountId,
            source: 'ACCOUNT_CACHE',
          },
        );
      }
    return result;
  }

  async listMembers(ownerId: string, conversationId: string) {
    const c = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId: ownerId } },
      select: {
        accountId: true,
        threadId: true,
        threadType: true,
        displayName: true,
        avatarUrl: true,
        groupMemberCount: true,
        account: {
          select: { status: true, connectionId: true, externalUserId: true },
        },
      },
    });
    if (!c)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    if (c.threadType !== 'GROUP')
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.notAGroupConversationAlt'),
      );
    const key = this.key(ownerId, c.accountId, c.threadId);
    const cached = this.cache.get(key);
    // Reconnecting counts as connected: the refresh waits the relogin out
    // rather than silently serving a stale list with an error code.
    const connected =
      isZaloStatusUsable(c.account.status) && Boolean(c.account.connectionId);
    let errorCode: string | null = null;
    if (connected && (!cached || Date.now() - cached.syncedAt >= TTL)) {
      const existing = this.requests.get(key);
      if (existing) await existing;
      else if (
        this.connector &&
        !this.active &&
        (this.retryAfter.get(key) ?? 0) <= Date.now()
      ) {
        this.active = true;
        const request = this.refresh(
          ownerId,
          c.accountId,
          c.threadId,
          c.account.connectionId!,
          key,
        );
        this.requests.set(key, request);
        await request;
      }
      if (this.retryAfter.has(key)) errorCode = 'GROUP_METADATA_UNAVAILABLE';
    }
    const value = this.cache.get(key);
    const members = value
      ? [...value.currentIds].map((id) => ({
          ...value.members.get(id)!,
          avatarUrl: safeZaloImage(value.members.get(id)!.avatarUrl),
        }))
      : [];
    const resolved = await this.resolveSenders(ownerId, [
      {
        accountId: c.accountId,
        threadId: c.threadId,
        threadType: 'GROUP',
        messages: members.map((member) => ({ senderId: member.userId })),
      },
    ]);
    const availableMembers = members.map(
      (member) =>
        resolved.get(`${c.accountId}:GROUP:${c.threadId}:${member.userId}`) ??
        member,
    );
    const creatorId = value?.metadata?.creatorId ?? null;
    const adminIds = value?.metadata?.adminIds ?? [];
    const role =
      !c.account.externalUserId || !creatorId
        ? 'UNKNOWN'
        : c.account.externalUserId === creatorId
          ? 'OWNER'
          : adminIds.includes(c.account.externalUserId)
            ? 'ADMIN'
            : 'MEMBER';
    return {
      conversationId,
      groupId: c.threadId,
      sourceAccountId: c.accountId,
      name: value?.metadata?.name ?? c.displayName,
      avatarUrl:
        safeZaloImage(value?.metadata?.avatarUrl) ?? safeZaloImage(c.avatarUrl),
      description: value?.metadata?.description ?? null,
      members: availableMembers.map((member) => ({
        ...member,
        role:
          member.userId === creatorId
            ? 'OWNER'
            : adminIds.includes(member.userId)
              ? 'ADMIN'
              : creatorId
                ? 'MEMBER'
                : 'UNKNOWN',
      })),
      creatorId,
      adminIds,
      permissions: {
        role,
        canManage: role === 'OWNER' || role === 'ADMIN',
        source: value ? 'GROUP_CACHE' : 'UNKNOWN',
        verified: Boolean(
          value &&
          connected &&
          creatorId &&
          c.account.externalUserId &&
          Date.now() - value.syncedAt < TTL,
        ),
      },
      totalMembers: value?.totalMembers ?? c.groupMemberCount ?? null,
      completeness:
        value && value.totalMembers === members.length ? 'COMPLETE' : 'PARTIAL',
      status: !connected
        ? 'OFFLINE_CACHE'
        : !value
          ? 'UNAVAILABLE'
          : Date.now() - value.syncedAt >= TTL
            ? 'STALE_CACHE'
            : 'CACHED',
      syncedAt: value ? new Date(value.syncedAt).toISOString() : null,
      errorCode,
    };
  }

  private async refresh(
    ownerId: string,
    accountId: string,
    groupId: string,
    connectionId: string,
    key: string,
  ) {
    const upstream = Promise.resolve().then(() =>
      this.connector!.fetchConversationProfile({
        connectionId,
        threadId: groupId,
        threadType: 'GROUP',
      }),
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Hold the concurrency gate until the provider settles, even on timeout.
    void upstream
      .finally(() => {
        this.active = false;
        this.requests.delete(key);
      })
      .catch(() => undefined);
    try {
      const profile = await Promise.race([
        upstream,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), 8000);
        }),
      ]);
      if (profile?.threadType !== 'GROUP' || profile.group?.groupId !== groupId)
        throw new Error('unavailable');
      this.remember(
        ownerId,
        accountId,
        groupId,
        profile.group.members,
        profile.group.totalMembers,
        profile.group,
      );
      this.retryAfter.delete(key);
    } catch {
      this.retryAfter.set(key, Date.now() + 60_000);
      while (this.retryAfter.size > 200)
        this.retryAfter.delete(this.retryAfter.keys().next().value!);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
