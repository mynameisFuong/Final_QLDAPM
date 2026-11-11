import { Injectable, NotFoundException } from '@nestjs/common';
import { CrmChannel, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { safeZaloImage } from '../zalo-personal/zalo-customer-identity.resolver';
import { CrmAccessService, CrmScope } from './crm-access.service';
import { CrmDataset, SyncProfilesDto } from './dto/profile.dto';
import { I18nContext } from 'nestjs-i18n';

export interface SourceIdentity {
  channel: CrmChannel;
  accountId: string;
  externalId: string;
}
export interface SourceContact extends SourceIdentity {
  name: string | null;
  avatarUrl: string | null;
  phone: string | null;
  email: string | null;
  lastInteractionAt: Date | null;
  accountLabel: string | null;
  conversationId: string | null;
  tags: { id: string; name: string; color: string }[];
}
export const sourceKey = (source: SourceIdentity) =>
  JSON.stringify([source.channel, source.accountId, source.externalId]);

@Injectable()
export class CrmSourceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
  ) {}

  /** Batched database projection only: never calls Facebook or Zalo providers. */
  async load(
    scope: CrmScope,
    identities: SourceIdentity[],
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const unique = [
      ...new Map(identities.map((i) => [sourceKey(i), i])).values(),
    ];
    for (const i of unique)
      this.access.assertSource(scope, i.channel, i.accountId);
    const fb = unique.filter((i) => i.channel === 'FACEBOOK');
    const zalo = unique.filter(
      (i) =>
        i.channel === 'ZALO' && scope.zaloOwnIds[i.accountId] !== i.externalId,
    );
    const [customers, friends, conversations] = await Promise.all([
      fb.length
        ? db.customer.findMany({
            where: {
              OR: fb.map((i) => ({
                pageId: i.accountId,
                fbUserId: i.externalId,
              })),
            },
            select: {
              id: true,
              pageId: true,
              fbUserId: true,
              name: true,
              phone: true,
              email: true,
              page: { select: { pageName: true } },
              tags: {
                select: {
                  tag: { select: { id: true, name: true, color: true } },
                },
              },
              conversations: { select: { id: true } },
            },
          })
        : [],
      zalo.length
        ? db.zaloFriend.findMany({
            where: {
              OR: zalo.map((i) => ({
                accountId: i.accountId,
                zaloUserId: i.externalId,
              })),
            },
            select: {
              accountId: true,
              zaloUserId: true,
              name: true,
              avatar: true,
              profile: true,
              account: { select: { displayName: true } },
              tags: {
                select: {
                  tag: { select: { id: true, name: true, color: true } },
                },
              },
            },
          })
        : [],
      zalo.length
        ? db.zaloConversation.findMany({
            where: {
              threadType: 'USER',
              OR: zalo.map((i) => ({
                accountId: i.accountId,
                threadId: i.externalId,
              })),
            },
            select: {
              id: true,
              accountId: true,
              threadId: true,
              displayName: true,
              avatarUrl: true,
              lastMessageAt: true,
              account: { select: { displayName: true } },
              tags: {
                select: {
                  tag: { select: { id: true, name: true, color: true } },
                },
              },
            },
          })
        : [],
    ]);
    const timestamps = customers.length
      ? await db.message.groupBy({
          by: ['conversationId'],
          where: {
            conversationId: {
              in: customers.flatMap((c) => c.conversations.map((x) => x.id)),
            },
          },
          _max: { sentAt: true },
        })
      : [];
    const times = new Map(
      timestamps.map((t) => [t.conversationId, t._max.sentAt]),
    );
    const result = new Map<string, SourceContact>();
    for (const c of customers) {
      const identity = {
        channel: CrmChannel.FACEBOOK,
        accountId: c.pageId,
        externalId: c.fbUserId,
      };
      result.set(sourceKey(identity), {
        ...identity,
        name: c.name,
        avatarUrl: null,
        phone: c.phone,
        email: c.email,
        accountLabel: c.page.pageName,
        conversationId: c.conversations[0]?.id ?? null,
        lastInteractionAt: c.conversations.reduce<Date | null>(
          (latest, conversation) => {
            const time = times.get(conversation.id);
            return time && (!latest || time > latest) ? time : latest;
          },
          null,
        ),
        tags: c.tags.map((t) => t.tag),
      });
    }
    for (const c of conversations) {
      const identity = {
        channel: CrmChannel.ZALO,
        accountId: c.accountId,
        externalId: c.threadId,
      };
      result.set(sourceKey(identity), {
        ...identity,
        name: c.displayName,
        avatarUrl: safeZaloImage(c.avatarUrl),
        phone: null,
        email: null,
        accountLabel: c.account.displayName,
        conversationId: c.id,
        lastInteractionAt: c.lastMessageAt,
        tags: c.tags.map((t) => t.tag),
      });
    }
    for (const f of friends) {
      const identity = {
        channel: CrmChannel.ZALO,
        accountId: f.accountId,
        externalId: f.zaloUserId,
      };
      const old = result.get(sourceKey(identity));
      const profile =
        f.profile && typeof f.profile === 'object' && !Array.isArray(f.profile)
          ? f.profile
          : {};
      const phone =
        typeof profile.phoneNumber === 'string' ? profile.phoneNumber : null;
      result.set(sourceKey(identity), {
        ...identity,
        name: f.name || old?.name || null,
        avatarUrl: safeZaloImage(f.avatar) || old?.avatarUrl || null,
        phone,
        email: null,
        accountLabel: f.account.displayName,
        conversationId: old?.conversationId ?? null,
        lastInteractionAt: old?.lastInteractionAt ?? null,
        tags: [
          ...new Map(
            [...(old?.tags ?? []), ...f.tags.map((t) => t.tag)].map((t) => [
              t.id,
              t,
            ]),
          ).values(),
        ],
      });
    }
    return result;
  }

  async require(scope: CrmScope, identity: SourceIdentity) {
    const source = (await this.load(scope, [identity])).get(
      sourceKey(identity),
    );
    if (!source)
      throw new NotFoundException(
        I18nContext.current()!.t('crm.sourceContactNotFound'),
      );
    return source;
  }

  async batch(scope: CrmScope, dto: SyncProfilesDto) {
    const cursor = dto.after ? { id: { gt: dto.after } } : {};
    const paging = { orderBy: { id: 'asc' as const }, take: dto.limit };
    let rows: { id: string; identity: SourceIdentity }[];
    if (dto.dataset === CrmDataset.FACEBOOK) {
      rows = (
        await this.prisma.customer.findMany({
          where: { ...cursor, pageId: { in: scope.pageIds } },
          ...paging,
          select: { id: true, pageId: true, fbUserId: true },
        })
      ).map((c) => ({
        id: c.id,
        identity: {
          channel: CrmChannel.FACEBOOK,
          accountId: c.pageId,
          externalId: c.fbUserId,
        },
      }));
    } else if (dto.dataset === CrmDataset.ZALO_FRIENDS) {
      rows = (
        await this.prisma.zaloFriend.findMany({
          where: { ...cursor, accountId: { in: scope.zaloIds } },
          ...paging,
          select: { id: true, accountId: true, zaloUserId: true },
        })
      ).map((f) => ({
        id: f.id,
        identity: {
          channel: CrmChannel.ZALO,
          accountId: f.accountId,
          externalId: f.zaloUserId,
        },
      }));
    } else {
      rows = (
        await this.prisma.zaloConversation.findMany({
          where: {
            ...cursor,
            accountId: { in: scope.zaloIds },
            threadType: 'USER',
          },
          ...paging,
          select: { id: true, accountId: true, threadId: true },
        })
      ).map((c) => ({
        id: c.id,
        identity: {
          channel: CrmChannel.ZALO,
          accountId: c.accountId,
          externalId: c.threadId,
        },
      }));
    }
    const sources = await this.load(
      scope,
      rows.map((r) => r.identity),
    );
    return {
      sources: [...sources.values()],
      nextCursor: rows.length === dto.limit ? rows.at(-1)!.id : null,
    };
  }
}
