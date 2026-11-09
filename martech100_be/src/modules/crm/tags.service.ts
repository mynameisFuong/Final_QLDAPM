import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTagDto, ListTagsDto, UpdateTagDto } from './dto/tag.dto';
import { CrmAccessService } from './crm-access.service';
import { recordCrmActivity } from './crm-audit';
import { I18nContext } from 'nestjs-i18n';

/**
 * Reusable customer labels, scoped to a Page.
 *
 * Pages are a shared resource here (several accounts can manage the same
 * Page), so tags are not scoped to a user either — everyone working a Page
 * sees and edits the same set, which is the point of a shared inbox.
 */
@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
  ) {}

  async findAll(userId: string, filters: ListTagsDto) {
    const scope = await this.access.scope(userId);
    if (filters.pageId)
      this.access.assertSource(scope, 'FACEBOOK', filters.pageId);
    return this.prisma.tag.findMany({
      where: { pageId: filters.pageId ?? { in: scope.pageIds } },
      orderBy: { name: 'asc' },
      include: { _count: { select: { customers: true } } },
      take: 500,
    });
  }

  async create(userId: string, dto: CreateTagDto) {
    if (!dto.name.trim())
      throw new BadRequestException(I18nContext.current()!.t('crm.emptyTag'));
    this.access.assertSource(
      await this.access.scope(userId),
      'FACEBOOK',
      dto.pageId,
    );
    const page = await this.prisma.facebookPage.findUnique({
      where: { id: dto.pageId },
      select: { id: true },
    });
    if (!page) {
      throw new NotFoundException(I18nContext.current()!.t('crm.pageNotFound'));
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const scope = await this.access.scope(userId, tx);
        this.access.assertSource(scope, 'FACEBOOK', dto.pageId);
        const tag = await tx.tag.create({
          data: {
            pageId: dto.pageId,
            name: dto.name.trim(),
            ...(dto.color ? { color: dto.color } : {}),
          },
        });
        await recordCrmActivity(tx, scope, 'LEGACY_TAG_CREATED', {
          tagId: tag.id,
          pageId: tag.pageId,
          name: tag.name,
          color: tag.color,
        });
        return tag;
      });
    } catch (error) {
      throw this.rethrowDuplicate(error);
    }
  }

  async update(userId: string, id: string, dto: UpdateTagDto) {
    if (dto.name !== undefined && !dto.name.trim())
      throw new BadRequestException(I18nContext.current()!.t('crm.emptyTag'));

    try {
      return await this.prisma.$transaction(async (tx) => {
        const before = await this.findOrThrow(userId, id, tx);
        const scope = await this.access.scope(userId, tx);
        const after = await tx.tag.update({
          where: { id },
          data: {
            ...(dto.name ? { name: dto.name.trim() } : {}),
            ...(dto.color ? { color: dto.color } : {}),
          },
        });
        await recordCrmActivity(tx, scope, 'LEGACY_TAG_UPDATED', {
          tagId: id,
          pageId: before.pageId,
          before: { name: before.name, color: before.color },
          after: { name: after.name, color: after.color },
        });
        return after;
      });
    } catch (error) {
      throw this.rethrowDuplicate(error);
    }
  }

  /** Removes the tag; its customer links go with it (FK cascade). */
  async remove(userId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const tag = await this.findOrThrow(userId, id, tx);
      const scope = await this.access.scope(userId, tx);
      await recordCrmActivity(tx, scope, 'LEGACY_TAG_DELETED', {
        tagId: id,
        pageId: tag.pageId,
        before: { name: tag.name, color: tag.color },
      });
      await tx.tag.delete({ where: { id } });
      return { id, deleted: true };
    });
  }

  private async findOrThrow(
    userId: string,
    id: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const scope = await this.access.scope(userId, db);
    const tag = await db.tag.findFirst({
      where: { id, pageId: { in: scope.pageIds } },
    });
    if (!tag) {
      throw new NotFoundException(I18nContext.current()!.t('crm.tagNotFound'));
    }
    return tag;
  }

  /** P2002 = the (page_id, name) unique index; anything else passes through. */
  private rethrowDuplicate(error: unknown) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      return new ConflictException('Page này đã có tag trùng tên.');
    }
    return error;
  }
}
