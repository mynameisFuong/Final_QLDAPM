import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export interface CreateNotificationInput {
  userId: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  data?: Record<string, unknown>;
}

export interface UpsertUnreadNotificationInput extends CreateNotificationInput {
  /** Groups this with an existing unread notification of the same user+type. */
  dedupeKey: string;
}

/**
 * Generic, type-driven notification store. A new notification kind later is
 * just a new `type` string with its own title/body/link/data shape — never a
 * new table, column, or endpoint.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateNotificationInput): Promise<void> {
    try {
      await this.prisma.notification.create({
        data: {
          userId: input.userId,
          type: input.type,
          title: input.title,
          body: input.body,
          link: input.link,
          data: toJsonValue(input.data),
        },
      });
    } catch (error) {
      this.logger.warn(
        `Không tạo được thông báo (${input.type}): ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Updates the existing unread notification for this user+type+dedupeKey in
   * place (new title/body/timestamp) instead of creating another row — a
   * burst of messages on the same conversation surfaces as one notification,
   * not one per message.
   */
  async upsertUnread(input: UpsertUnreadNotificationInput): Promise<void> {
    try {
      const existing = await this.prisma.notification.findFirst({
        where: {
          userId: input.userId,
          type: input.type,
          dedupeKey: input.dedupeKey,
          readAt: null,
        },
        select: { id: true },
      });

      if (existing) {
        await this.prisma.notification.update({
          where: { id: existing.id },
          data: {
            title: input.title,
            body: input.body,
            link: input.link,
            data: toJsonValue(input.data),
            createdAt: new Date(),
          },
        });
        return;
      }

      await this.prisma.notification.create({
        data: {
          userId: input.userId,
          type: input.type,
          title: input.title,
          body: input.body,
          link: input.link,
          data: toJsonValue(input.data),
          dedupeKey: input.dedupeKey,
        },
      });
    } catch (error) {
      this.logger.warn(
        `Không tạo/cập nhật được thông báo (${input.type}): ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  async listForUser(
    userId: string,
    options: { onlyUnread?: boolean; limit?: number } = {},
  ) {
    return this.prisma.notification.findMany({
      where: {
        userId,
        ...(options.onlyUnread ? { readAt: null } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: options.limit ?? 50,
    });
  }

  async countUnread(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async countMessageConversations(
    userId: string,
  ): Promise<{ zalo: number; facebook: number }> {
    const notifications = await this.prisma.notification.findMany({
      where: {
        userId,
        type: 'INBOX_MESSAGE',
        dedupeKey: { not: null },
      },
      select: { dedupeKey: true, data: true },
    });

    const conversations = {
      zalo: new Set<string>(),
      facebook: new Set<string>(),
    };

    for (const notification of notifications) {
      if (!notification.dedupeKey) continue;
      const data = notification.data as Record<string, unknown> | null;
      const source = String(data?.source ?? data?.platform ?? '').toUpperCase();
      if (source === 'ZALO') conversations.zalo.add(notification.dedupeKey);
      if (source === 'FACEBOOK') conversations.facebook.add(notification.dedupeKey);
    }

    return {
      zalo: conversations.zalo.size,
      facebook: conversations.facebook.size,
    };
  }

  /** Scoped to `userId` so one user can never mark another's notification read. */
  async markRead(userId: string, id: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  async markAllRead(userId: string): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
  }

  /**
   * Clears the notification an inbox conversation's `upsertUnread` created
   * for it (matched by `type` + `dedupeKey`, e.g. the conversation id) once
   * the user has actually read that conversation — so the bell doesn't keep
   * flagging a thread the user already opened.
   */
  async markReadByDedupeKey(
    userId: string,
    type: string,
    dedupeKey: string,
  ): Promise<void> {
    await this.prisma.notification.updateMany({
      where: { userId, type, dedupeKey, readAt: null },
      data: { readAt: new Date() },
    });
  }
}

function toJsonValue(
  data: Record<string, unknown> | undefined,
): Prisma.InputJsonValue | undefined {
  return data as Prisma.InputJsonValue | undefined;
}
