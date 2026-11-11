import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import { I18nContext } from 'nestjs-i18n';

@Injectable()
export class ZaloMessagePinsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events?: ZaloInboxEventsService,
  ) {}

  private async owned(ownerId: string, messageId: string) {
    const message = await this.prisma.zaloMessage.findFirst({
      where: {
        id: messageId,
        hiddenForSelfAt: null,
        conversation: { account: { userId: ownerId } },
      },
      select: { id: true, conversationId: true, zaloMessageId: true },
    });
    if (!message)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.messageNotFound'),
      );
    return message;
  }

  /** Pins are per CRM user, so other tabs of the same user must follow. */
  private notify(
    ownerId: string,
    message: Awaited<ReturnType<ZaloMessagePinsService['owned']>>,
    pinnedAt: string | null,
  ) {
    this.events?.emit(ownerId, 'message:update', {
      conversationId: message.conversationId,
      messageId: message.zaloMessageId,
      messageRowId: message.id,
      pinned: pinnedAt !== null,
      pinnedAt,
    });
  }

  async pin(ownerId: string, messageId: string) {
    const message = await this.owned(ownerId, messageId);
    const pin = await this.prisma.zaloMessagePin.upsert({
      where: { ownerId_messageId: { ownerId, messageId } },
      create: { ownerId, messageId },
      update: {},
      select: { pinnedAt: true },
    });
    this.notify(ownerId, message, pin.pinnedAt.toISOString());
    return {
      mode: 'LOCAL',
      messageId,
      conversationId: message.conversationId,
      pinnedAt: pin.pinnedAt.toISOString(),
    };
  }

  async unpin(ownerId: string, messageId: string) {
    const message = await this.owned(ownerId, messageId);
    await this.prisma.zaloMessagePin.deleteMany({
      where: { ownerId, messageId },
    });
    this.notify(ownerId, message, null);
    return { mode: 'LOCAL', messageId, pinned: false };
  }

  async list(
    ownerId: string,
    conversationId: string,
    limit: number,
    cursor?: string,
  ) {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId: ownerId } },
      select: { id: true, accountId: true },
    });
    if (!conversation)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    if (cursor) {
      const ownedCursor = await this.prisma.zaloMessagePin.findFirst({
        where: { id: cursor, ownerId, message: { conversationId } },
        select: { id: true },
      });
      if (!ownedCursor)
        throw new NotFoundException(
          I18nContext.current()!.t('zalo.pinNotFound'),
        );
    }
    const rows = await this.prisma.zaloMessagePin.findMany({
      where: { ownerId, message: { conversationId, hiddenForSelfAt: null } },
      orderBy: [{ pinnedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        pinnedAt: true,
        message: {
          select: {
            id: true,
            body: true,
            messageType: true,
            sentAt: true,
            senderId: true,
            undoneAt: true,
          },
        },
      },
    });
    const page = rows.slice(0, limit);
    return {
      mode: 'LOCAL',
      conversationId,
      sourceAccountId: conversation.accountId,
      items: page.map((row) => ({
        pinId: row.id,
        pinnedAt: row.pinnedAt.toISOString(),
        messageId: row.message.id,
        message: row.message.body,
        messageType: row.message.messageType,
        sentAt: row.message.sentAt.toISOString(),
        senderId: row.message.senderId,
        undoneAt: row.message.undoneAt?.toISOString() ?? null,
        location: { conversationId, messageId: row.message.id },
      })),
      pagination: {
        hasMore: rows.length > limit,
        nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
      },
    };
  }
}
