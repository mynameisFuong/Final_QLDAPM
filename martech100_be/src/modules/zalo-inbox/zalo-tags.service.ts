import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloCustomerIdentityResolver } from '../zalo-personal/zalo-customer-identity.resolver';
import {
  CreateZaloTagDto,
  ListZaloTagsDto,
  UpdateZaloTagDto,
} from './dto/zalo-tag.dto';
import { UpdateZaloConversationTagsDto } from './dto/update-zalo-conversation-tags.dto';
import { I18nContext } from 'nestjs-i18n';

/**
 * Reusable contact labels, scoped to the caller — mirrors `TagsService`
 * (Facebook's equivalent), but scoped to `userId` rather than to one nick:
 * a user with several Zalo nicks shares one tag catalogue across all of
 * them, the same labels usable no matter which nick a conversation or
 * friend came through.
 */
@Injectable()
export class ZaloTagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly identities: ZaloCustomerIdentityResolver = new ZaloCustomerIdentityResolver(
      prisma,
    ),
  ) {}

  async findAll(userId: string, filters: ListZaloTagsDto) {
    if (filters.accountId) {
      await this.assertOwnsAccount(userId, filters.accountId);
    }
    return this.prisma.zaloTag.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
      include: { _count: { select: { conversations: true } } },
    });
  }

  async create(userId: string, dto: CreateZaloTagDto) {
    await this.assertOwnsAccount(userId, dto.accountId);

    try {
      return await this.prisma.zaloTag.create({
        data: {
          userId,
          name: dto.name.trim(),
          ...(dto.color ? { color: dto.color } : {}),
        },
      });
    } catch (error) {
      throw this.rethrowDuplicate(error);
    }
  }

  async update(userId: string, id: string, dto: UpdateZaloTagDto) {
    await this.findOwnedOrThrow(userId, id);

    try {
      return await this.prisma.zaloTag.update({
        where: { id },
        data: {
          ...(dto.name ? { name: dto.name.trim() } : {}),
          ...(dto.color ? { color: dto.color } : {}),
        },
      });
    } catch (error) {
      throw this.rethrowDuplicate(error);
    }
  }

  /** Removes the tag; its conversation/friend links go with it (FK cascade). */
  async remove(userId: string, id: string) {
    await this.findOwnedOrThrow(userId, id);
    await this.prisma.zaloTag.delete({ where: { id } });
    return { id, deleted: true };
  }

  /** Replaces a conversation's full tag set (not a delta). */
  async setConversationTags(
    userId: string,
    conversationId: string,
    dto: UpdateZaloConversationTagsDto,
  ) {
    const conversation = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId } },
      select: { id: true },
    });
    if (!conversation) {
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    }

    if (dto.tags.length) {
      const valid = await this.prisma.zaloTag.count({
        where: { id: { in: dto.tags }, userId },
      });
      if (valid !== dto.tags.length) {
        throw new BadRequestException(
          I18nContext.current()!.t('zalo.tagNotOwnedByYou'),
        );
      }
    }

    await this.identities.replaceTags(userId, { conversationId }, dto.tags);

    return this.prisma.zaloConversation.findUnique({
      where: { id: conversationId },
      include: { tags: { include: { tag: true } } },
    });
  }

  private async assertOwnsAccount(
    userId: string,
    accountId: string,
  ): Promise<void> {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: accountId, userId },
      select: { id: true },
    });
    if (!account) {
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.nickNotFound'),
      );
    }
  }

  private async findOwnedOrThrow(userId: string, id: string) {
    const tag = await this.prisma.zaloTag.findFirst({
      where: { id, userId },
    });
    if (!tag) {
      throw new NotFoundException(I18nContext.current()!.t('zalo.tagNotFound'));
    }
    return tag;
  }

  /** P2002 = the (user_id, name) unique index; anything else passes through. */
  private rethrowDuplicate(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException('Bạn đã có tag trùng tên.');
    }
    return error;
  }
}
