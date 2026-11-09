import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateNoteDto } from './dto/create-note.dto';
import { ListCustomersDto } from './dto/list-customers.dto';
import { UpdateTagsDto } from './dto/update-tags.dto';
import { CrmAccessService } from './crm-access.service';
import { recordCrmActivity } from './crm-audit';
import { I18nContext } from 'nestjs-i18n';

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
  ) {}

  async findAll(userId: string, filters: ListCustomersDto) {
    // Keep the legacy array shape, but only return explicitly approved Pages.
    const scope = await this.access.scope(userId);
    const where: Prisma.CustomerWhereInput = { pageId: { in: scope.pageIds } };

    if (filters.pageId) {
      this.access.assertSource(scope, 'FACEBOOK', filters.pageId);
      where.pageId = filters.pageId;
    }
    if (filters.phone) {
      where.phone = { contains: filters.phone };
    }
    // Accepts a tag id or its name, so a caller that only has the label
    // printed on a chip does not have to look the id up first.
    if (filters.tag) {
      where.tags = {
        some: { OR: [{ tagId: filters.tag }, { tag: { name: filters.tag } }] },
      };
    }

    const customers = await this.prisma.customer.findMany({
      where,
      include: {
        page: { select: { id: true, pageName: true } },
        tags: { include: { tag: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: filters.limit ?? 100,
      skip: ((filters.page ?? 1) - 1) * (filters.limit ?? 100),
    });
    if (!customers.length) return customers;
    const hidden = await this.prisma.crmIdentity.findMany({
      where: {
        scopeKey: scope.scopeKey,
        channel: 'FACEBOOK',
        OR: customers.map((c) => ({
          accountId: c.pageId,
          externalId: c.fbUserId,
        })),
        profile: { NOT: this.access.profileWhere(scope) },
      },
      select: { accountId: true, externalId: true },
    });
    const hiddenKeys = new Set(
      hidden.map((i) => JSON.stringify([i.accountId, i.externalId])),
    );
    return customers.filter(
      (c) => !hiddenKeys.has(JSON.stringify([c.pageId, c.fbUserId])),
    );
  }

  async addNote(userId: string, customerId: string, dto: CreateNoteDto) {
    if (!dto.content.trim())
      throw new BadRequestException(I18nContext.current()!.t('crm.emptyNote'));
    await this.findCustomerOrThrow(userId, customerId);

    return this.prisma.$transaction(async (tx) => {
      const scope = await this.access.scope(userId, tx);
      const customer = await this.findCustomerOrThrow(userId, customerId, tx);
      const note = await tx.customerNote.create({
        data: { customerId, userId, content: dto.content },
      });
      const identity = await tx.crmIdentity.findFirst({
        where: {
          scopeKey: scope.scopeKey,
          channel: 'FACEBOOK',
          accountId: customer.pageId,
          externalId: customer.fbUserId,
        },
      });
      await recordCrmActivity(
        tx,
        scope,
        'LEGACY_NOTE_CREATED',
        {
          customerId,
          noteId: note.id,
        },
        identity?.profileId,
      );
      return note;
    });
  }

  /**
   * Replaces the customer's tags with exactly `dto.tags` (tag ids). Rejects
   * ids belonging to another Page so a tag can't leak across Pages.
   */
  async updateTags(userId: string, customerId: string, dto: UpdateTagsDto) {
    const customer = await this.findCustomerOrThrow(userId, customerId);

    if (dto.tags.length) {
      const valid = await this.prisma.tag.count({
        where: { id: { in: dto.tags }, pageId: customer.pageId },
      });
      if (valid !== dto.tags.length) {
        throw new BadRequestException(
          I18nContext.current()!.t('crm.tagNotInPageScope'),
        );
      }
    }

    await this.prisma.$transaction(
      async (tx) => {
        const scope = await this.access.scope(userId, tx);
        this.access.assertSource(scope, 'FACEBOOK', customer.pageId);
        await this.findCustomerOrThrow(userId, customerId, tx);
        const before = await tx.customerTag.findMany({
          where: { customerId },
          select: { tagId: true },
        });
        await tx.customerTag.deleteMany({ where: { customerId } });
        if (dto.tags.length)
          await tx.customerTag.createMany({
            data: dto.tags.map((tagId) => ({ customerId, tagId })),
          });
        const identity = await tx.crmIdentity.findFirst({
          where: {
            scopeKey: scope.scopeKey,
            channel: 'FACEBOOK',
            accountId: customer.pageId,
            externalId: customer.fbUserId,
          },
        });
        await recordCrmActivity(
          tx,
          scope,
          'LEGACY_TAGS_CHANGED',
          {
            customerId,
            before: before.map((t) => t.tagId),
            after: dto.tags,
          },
          identity?.profileId,
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return this.prisma.customer.findUnique({
      where: { id: customerId },
      include: { tags: { include: { tag: true } } },
    });
  }

  private async findCustomerOrThrow(
    userId: string,
    customerId: string,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const scope = await this.access.scope(userId, db);
    const customer = await db.customer.findFirst({
      where: { id: customerId, pageId: { in: scope.pageIds } },
    });

    if (!customer) {
      throw new NotFoundException(
        I18nContext.current()!.t('crm.customerNotFound'),
      );
    }
    const identity = await db.crmIdentity.findFirst({
      where: {
        scopeKey: scope.scopeKey,
        channel: 'FACEBOOK',
        accountId: customer.pageId,
        externalId: customer.fbUserId,
      },
    });
    if (
      identity &&
      !(await db.crmProfile.findFirst({
        where: {
          AND: [{ id: identity.profileId }, this.access.profileWhere(scope)],
        },
        select: { id: true },
      }))
    )
      throw new NotFoundException(
        I18nContext.current()!.t('crm.customerNotFound'),
      );
    return customer;
  }
}
