import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { normalizeZaloBirthDate } from './zalo-birth-date';
import { I18nContext } from 'nestjs-i18n';

const tagInclude = {
  tags: { include: { tag: true } },
  account: { select: { status: true } },
} as const;
type Friend = Prisma.ZaloFriendGetPayload<{ include: typeof tagInclude }>;
type Conversation = Prisma.ZaloConversationGetPayload<{
  include: typeof tagInclude;
}>;
export type ZaloCustomerIdentity = ReturnType<typeof projectIdentity>;

export function identityKey(accountId: string, zaloUserId: string) {
  return `${accountId}:${zaloUserId}`;
}

/** URL health is not probed: no browser scraping or arbitrary server-side URL fetch. */
export function safeZaloImage(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null;
    for (const key of ['expires', 'expiry', 'exp']) {
      const expiry = url.searchParams.get(key);
      if (expiry && /^\d+$/.test(expiry)) {
        const numeric = Number(expiry);
        const expiresAt =
          numeric >= 1_000_000_000_000 ? numeric : numeric * 1000;
        if (expiresAt <= Date.now()) return null;
      }
    }
    return value;
  } catch {
    return null;
  }
}

export function projectIdentity(
  accountId: string,
  userId: string,
  friend?: Friend | null,
  conversation?: Conversation | null,
) {
  const group = conversation?.threadType === 'GROUP';
  const stored =
    !group &&
    friend?.profile &&
    typeof friend.profile === 'object' &&
    !Array.isArray(friend.profile)
      ? friend.profile
      : {};
  const text = (key: string) =>
    typeof stored[key] === 'string' && stored[key] ? stored[key] : null;
  const displayName =
    (!group ? friend?.name : null) || conversation?.displayName || null;
  const avatar =
    safeZaloImage(!group ? friend?.avatar : null) ||
    safeZaloImage(conversation?.avatarUrl);
  const initials = (displayName || (group ? 'Nhóm Zalo' : 'Zalo'))
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s.charAt(0))
    .join('')
    .replace(/[^\p{L}\p{N}]/gu, '');
  const fallback = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" rx="40" fill="#E8F2FF"/><text x="40" y="48" text-anchor="middle" font-size="28" fill="#0068FF">${initials}</text></svg>`)}`;
  const tags = [
    ...new Map(
      [
        ...(!group ? (friend?.tags ?? []) : []),
        ...(conversation?.tags ?? []),
      ].map((link) => [
        link.tag.id,
        { id: link.tag.id, name: link.tag.name, color: link.tag.color },
      ]),
    ).values(),
  ];
  const isFriend =
    typeof stored.isFriend === 'boolean' ? stored.isFriend : null;
  const phone = text('phoneNumber');
  const profile = {
    threadType: group ? ('GROUP' as const) : ('USER' as const),
    userId: group ? null : userId,
    displayName,
    zaloName: text('zaloName'),
    alias: null,
    avatar,
    avatarUrl: avatar,
    avatarFallbackUrl: fallback,
    cover: safeZaloImage(text('cover')),
    coverUrl: safeZaloImage(text('cover')),
    backgroundAvatarUrl: null,
    phone: phone && !/\*|•/.test(phone) ? phone : null,
    phoneNumber: phone && !/\*|•/.test(phone) ? phone : null,
    gender: typeof stored.gender === 'number' ? stored.gender : null,
    ...normalizeZaloBirthDate(stored.dateOfBirth, stored.dateOfBirthText),
    status: text('status'),
    isFriend,
    isBlocked: null,
    friendshipStatus:
      isFriend === true
        ? ('FRIEND' as const)
        : isFriend === false
          ? ('NONE' as const)
          : ('UNKNOWN' as const),
    friendRequest: null,
    globalId: null,
    group: group
      ? {
          groupId: userId,
          name: displayName,
          description: null,
          avatarUrl: avatar,
          avatarFallbackUrl: fallback,
          creatorId: null,
          adminIds: [],
          members: [],
          totalMembers: conversation?.groupMemberCount ?? null,
          maxMembers: null,
          createdAt: null,
          settings: {},
          metadataSyncedAt:
            conversation?.groupMetadataSyncedAt?.toISOString() ?? null,
        }
      : null,
    source: 'DATABASE' as const,
  };
  return {
    identityKey: identityKey(accountId, userId),
    sourceAccountId: accountId,
    zaloUserId: group ? null : userId,
    friendId: !group ? (friend?.id ?? null) : null,
    conversationId: conversation?.id ?? null,
    profile,
    avatar,
    avatarUrl: avatar,
    avatarFallbackUrl: fallback,
    tags,
    dataStatus:
      friend && !group
        ? ('FRIEND_CACHE' as const)
        : ('CONVERSATION_CACHE' as const),
    accountStatus: (friend?.account ?? conversation?.account)?.status ?? null,
    avatarStatus: avatar ? ('UNVERIFIED' as const) : ('FALLBACK' as const),
    syncedAt: friend?.syncedAt ?? conversation?.updatedAt ?? null,
  };
}

@Injectable()
export class ZaloCustomerIdentityResolver {
  constructor(private readonly prisma: PrismaService) {}

  async byContact(ownerId: string, accountId: string, zaloUserId: string) {
    const [friend, conversation] = await Promise.all([
      this.prisma.zaloFriend.findFirst({
        where: { accountId, zaloUserId, account: { userId: ownerId } },
        include: tagInclude,
      }),
      this.prisma.zaloConversation.findFirst({
        where: {
          accountId,
          threadId: zaloUserId,
          threadType: 'USER',
          account: { userId: ownerId },
        },
        include: tagInclude,
      }),
    ]);
    return friend || conversation
      ? projectIdentity(accountId, zaloUserId, friend, conversation)
      : null;
  }

  async byConversation(ownerId: string, id: string) {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id, account: { userId: ownerId } },
      include: tagInclude,
    });
    if (!conversation)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    if (conversation.threadType === 'GROUP')
      return projectIdentity(
        conversation.accountId,
        conversation.threadId,
        null,
        conversation,
      );
    const friend = await this.prisma.zaloFriend.findFirst({
      where: {
        accountId: conversation.accountId,
        zaloUserId: conversation.threadId,
        account: { userId: ownerId },
      },
      include: tagInclude,
    });
    return projectIdentity(
      conversation.accountId,
      conversation.threadId,
      friend,
      conversation,
    );
  }

  async batch(
    ownerId: string,
    relations: { accountId: string; userId: string }[],
  ) {
    if (!relations.length) return new Map<string, ZaloCustomerIdentity>();
    const accounts = [...new Set(relations.map((r) => r.accountId))];
    const ids = [...new Set(relations.map((r) => r.userId))];
    const [friends, conversations] = await Promise.all([
      this.prisma.zaloFriend.findMany({
        where: {
          accountId: { in: accounts },
          zaloUserId: { in: ids },
          account: { userId: ownerId },
        },
        include: tagInclude,
      }),
      this.prisma.zaloConversation.findMany({
        where: {
          accountId: { in: accounts },
          threadId: { in: ids },
          threadType: 'USER',
          account: { userId: ownerId },
        },
        include: tagInclude,
      }),
    ]);
    const friendMap = new Map(
      friends.map((f) => [identityKey(f.accountId, f.zaloUserId), f]),
    );
    const conversationMap = new Map(
      conversations.map((c) => [identityKey(c.accountId, c.threadId), c]),
    );
    return new Map(
      relations.flatMap((r) => {
        const key = identityKey(r.accountId, r.userId);
        const friend = friendMap.get(key),
          conversation = conversationMap.get(key);
        return friend || conversation
          ? [
              [
                key,
                projectIdentity(r.accountId, r.userId, friend, conversation),
              ] as const,
            ]
          : [];
      }),
    );
  }

  /** Serialize both write surfaces on the same source-account row. */
  async replaceTags(
    ownerId: string,
    target: { friendId: string } | { conversationId: string },
    tags: string[],
  ) {
    if (
      !Array.isArray(tags) ||
      tags.length > 50 ||
      new Set(tags).size !== tags.length ||
      tags.some((t) => typeof t !== 'string')
    )
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidCrmTagList'),
      );
    await this.prisma.$transaction(async (tx) => {
      const friendTarget =
        'friendId' in target
          ? await tx.zaloFriend.findFirst({
              where: { id: target.friendId, account: { userId: ownerId } },
            })
          : null;
      const conversationTarget =
        'conversationId' in target
          ? await tx.zaloConversation.findFirst({
              where: {
                id: target.conversationId,
                account: { userId: ownerId },
              },
            })
          : null;
      const accountId =
        friendTarget?.accountId ?? conversationTarget?.accountId;
      if (!accountId)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.contactNotFound'),
        );
      const lock = await tx.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT id FROM zalo_personal_connections WHERE id = ${accountId} AND user_id = ${ownerId} FOR UPDATE`,
      );
      if (!lock.length)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.accountNotFound'),
        );
      if (
        tags.length &&
        (await tx.zaloTag.count({
          where: { id: { in: tags }, userId: ownerId },
        })) !== tags.length
      )
        throw new BadRequestException(
          I18nContext.current()!.t('zalo.tagsMustBelongToCaller'),
        );
      const group = conversationTarget?.threadType === 'GROUP';
      const userId = friendTarget?.zaloUserId ?? conversationTarget!.threadId;
      const friend = !group
        ? await tx.zaloFriend.findFirst({
            where: {
              accountId,
              zaloUserId: userId,
              account: { userId: ownerId },
            },
          })
        : null;
      const conversation =
        conversationTarget ??
        (await tx.zaloConversation.findFirst({
          where: {
            accountId,
            threadId: userId,
            threadType: 'USER',
            account: { userId: ownerId },
          },
        }));
      if (friend) {
        await tx.zaloFriendTag.deleteMany({ where: { friendId: friend.id } });
        if (tags.length)
          await tx.zaloFriendTag.createMany({
            data: tags.map((tagId) => ({ friendId: friend.id, tagId })),
          });
      }
      if (conversation) {
        await tx.zaloConversationTag.deleteMany({
          where: { conversationId: conversation.id },
        });
        if (tags.length)
          await tx.zaloConversationTag.createMany({
            data: tags.map((tagId) => ({
              conversationId: conversation.id,
              tagId,
            })),
          });
      }
    });
  }
}
