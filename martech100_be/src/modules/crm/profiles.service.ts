import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { safeZaloImage } from '../zalo-personal/zalo-customer-identity.resolver';
import { CrmAccessService, CrmScope } from './crm-access.service';
import { recordCrmActivity } from './crm-audit';
import {
  CrmSourceService,
  SourceContact,
  sourceKey,
} from './crm-source.service';
import {
  AssignProfileDto,
  CreateProfileDto,
  CrmTagDto,
  InteractionQueryDto,
  LinkIdentityDto,
  ProfileIdentityDto,
  ProfileListDto,
  ProfileNoteDto,
  ProfileTagsDto,
  SplitIdentityDto,
  SyncProfilesDto,
  UpdateProfileDto,
} from './dto/profile.dto';
import { I18nContext } from 'nestjs-i18n';

const include = { identities: true, tags: { include: { tag: true } } } as const;
type Profile = Prisma.CrmProfileGetPayload<{ include: typeof include }>;
type Tx = Prisma.TransactionClient;

@Injectable()
export class ProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
    private readonly sources: CrmSourceService,
  ) {}

  private transaction<T>(scope: CrmScope, fn: (tx: Tx) => Promise<T>) {
    return this.prisma
      .$transaction(
        async (tx) => {
          const current = scope.requireSourceAssignment
            ? await this.access.scope(scope.userId, tx, scope.orgId, true)
            : await this.access.scope(scope.userId, tx);
          if (current.scopeKey !== scope.scopeKey)
            throw new ForbiddenException(
              I18nContext.current()!.t('crm.orgMembershipChanged'),
            );
          Object.assign(scope, current);
          return fn(tx);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          maxWait: 5000,
          timeout: 20000,
        },
      )
      .catch((error: unknown) => {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2002', 'P2034'].includes(error.code)
        )
          throw new ConflictException(
            I18nContext.current()!.t('crm.concurrentUpdate'),
          );
        throw error;
      });
  }

  private audit(
    tx: Tx,
    scope: CrmScope,
    profileId: string,
    action: string,
    data: Prisma.InputJsonValue,
  ) {
    return recordCrmActivity(tx, scope, action, data, profileId);
  }

  private async profile(tx: Tx, scope: CrmScope, id: string) {
    const p = await tx.crmProfile.findFirst({
      where: { AND: [{ id }, this.access.profileWhere(scope)] },
      include,
    });
    if (!p)
      throw new NotFoundException(
        I18nContext.current()!.t('crm.profileNotFoundOrNotAccessible'),
      );
    return p;
  }

  private async claim(tx: Tx, p: Profile, version: number) {
    const result = await tx.crmProfile.updateMany({
      where: { id: p.id, scopeKey: p.scopeKey, version },
      data: { version: { increment: 1 } },
    });
    if (result.count !== 1)
      throw new ConflictException(
        I18nContext.current()!.t('crm.profileChanged'),
      );
  }

  private fields(dto: CreateProfileDto) {
    if (dto.avatarUrl && !safeZaloImage(dto.avatarUrl))
      throw new BadRequestException(
        I18nContext.current()!.t('crm.invalidAvatarUrl'),
      );
    if (dto.name !== undefined && !dto.name?.trim())
      throw new BadRequestException(
        I18nContext.current()!.t('crm.emptyCustomerName'),
      );
    return Object.fromEntries(
      Object.entries({
        name: dto.name?.trim(),
        phone: dto.phone === null ? null : dto.phone?.trim(),
        email: dto.email === null ? null : dto.email?.trim(),
        avatarUrl: dto.avatarUrl,
      }).filter(([, value]) => value !== undefined),
    );
  }

  async create(userId: string, dto: CreateProfileDto, orgId?: string) {
    if (!dto.name?.trim())
      throw new BadRequestException(
        I18nContext.current()!.t('crm.customerNameRequired'),
      );
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    return this.transaction(scope, async (tx) => {
      const profile = await tx.crmProfile.create({
        data: {
          ...this.fields(dto),
          scopeKey: scope.scopeKey,
          source: 'MANUAL',
          createdBy: userId,
          assignedTo: userId,
        },
      });
      await this.audit(tx, scope, profile.id, 'CREATED', { source: 'MANUAL' });
      return profile;
    });
  }

  private where(
    scope: CrmScope,
    dto: ProfileListDto,
  ): Prisma.CrmProfileWhereInput {
    return {
      AND: [
        this.access.profileWhere(scope),
        ...(dto.search
          ? [
              {
                OR: ['name', 'phone', 'email'].map((field) => ({
                  [field]: { contains: dto.search },
                })),
              },
            ]
          : []),
        ...(dto.channel
          ? [{ identities: { some: { channel: dto.channel } } }]
          : []),
        ...(dto.tagId ? [{ tags: { some: { tagId: dto.tagId } } }] : []),
        ...(dto.assignedTo ? [{ assignedTo: dto.assignedTo }] : []),
      ],
    };
  }

  private async hydrate(scope: CrmScope, profiles: Profile[]) {
    const contacts = await this.sources.load(
      scope,
      profiles.flatMap((p) => p.identities),
    );
    return profiles.map((p) => {
      const identities = p.identities.map((i) => ({
        ...i,
        source: contacts.get(sourceKey(i)) ?? null,
      }));
      const times = identities
        .map((i) => i.source?.lastInteractionAt)
        .filter((t): t is Date => !!t);
      return {
        ...p,
        tags: p.tags.map((t) => t.tag),
        identities,
        lastInteractionAt: times.length
          ? new Date(Math.max(...times.map((t) => t.getTime())))
          : null,
      };
    });
  }

  async list(userId: string, dto: ProfileListDto, orgId?: string) {
    const scope = await this.access.scope(
        userId,
        undefined,
        orgId,
        orgId !== undefined,
      ),
      where = this.where(scope, dto);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmProfile.findMany({
        where,
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
        orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        include,
      }),
      this.prisma.crmProfile.count({ where }),
    ]);
    return {
      items: await this.hydrate(scope, items),
      total,
      page: dto.page,
      limit: dto.limit,
    };
  }

  async detail(userId: string, id: string, orgId?: string) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    const p = await this.profile(this.prisma, scope, id);
    return (await this.hydrate(scope, [p]))[0];
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateProfileDto,
    orgId?: string,
  ) {
    const scope = await this.access.scope(
        userId,
        undefined,
        orgId,
        orgId !== undefined,
      ),
      fields = this.fields(dto);
    if (!Object.keys(fields).length)
      throw new BadRequestException(
        I18nContext.current()!.t('crm.noProfileFieldsSupplied'),
      );
    return this.transaction(scope, async (tx) => {
      const p = await this.profile(tx, scope, id);
      await this.claim(tx, p, dto.version);
      const updated = await tx.crmProfile.update({
        where: { id },
        data: fields,
      });
      const before = Object.fromEntries(
        Object.keys(fields).map((key) => [key, p[key as keyof Profile]]),
      ) as Prisma.InputJsonObject;
      await this.audit(tx, scope, id, 'UPDATED', { before, after: fields });
      return updated;
    });
  }

  async assign(
    userId: string,
    id: string,
    dto: AssignProfileDto,
    orgId?: string,
  ) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    return this.transaction(scope, async (tx) => {
      if (!scope.admin && dto.assignedTo !== userId)
        throw new ForbiddenException(
          I18nContext.current()!.t('crm.onlyAdminsCanReassign'),
        );
      const targetScope = dto.assignedTo
        ? await this.access.scope(
            dto.assignedTo,
            tx,
            scope.orgId,
            orgId !== undefined,
          )
        : undefined;
      if (targetScope && targetScope.scopeKey !== scope.scopeKey)
        throw new ForbiddenException(
          I18nContext.current()!.t('crm.assigneeNotInOrg'),
        );
      const p = await this.profile(tx, scope, id);
      if (targetScope)
        for (const i of p.identities)
          this.access.assertSource(targetScope, i.channel, i.accountId);
      await this.claim(tx, p, dto.version);
      const result = await tx.crmProfile.update({
        where: { id },
        data: { assignedTo: dto.assignedTo },
      });
      await this.audit(tx, scope, id, 'ASSIGNED', {
        before: p.assignedTo,
        after: dto.assignedTo,
      });
      return result;
    });
  }

  async note(userId: string, id: string, dto: ProfileNoteDto, orgId?: string) {
    if (!dto.content.trim())
      throw new BadRequestException(I18nContext.current()!.t('crm.emptyNote'));
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    return this.transaction(scope, async (tx) => {
      await this.profile(tx, scope, id);
      return this.audit(tx, scope, id, 'NOTE_CREATED', {
        content: dto.content.trim(),
      });
    });
  }

  async activity(
    userId: string,
    id: string,
    dto: ProfileListDto,
    orgId?: string,
  ) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    await this.profile(this.prisma, scope, id);
    const where = { profileId: id, scopeKey: scope.scopeKey };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmActivity.findMany({
        where,
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.crmActivity.count({ where }),
    ]);
    return { items, total, page: dto.page, limit: dto.limit };
  }

  async listTags(userId: string, orgId?: string) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    return this.prisma.crmTag.findMany({
      where: { scopeKey: scope.scopeKey },
      orderBy: { name: 'asc' },
      take: 500,
    });
  }

  async createTag(userId: string, dto: CrmTagDto, orgId?: string) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    if (!dto.name.trim())
      throw new BadRequestException(I18nContext.current()!.t('crm.emptyTag'));
    return this.transaction(scope, async (tx) =>
      tx.crmTag.create({
        data: {
          scopeKey: scope.scopeKey,
          name: dto.name.trim(),
          color: dto.color,
        },
      }),
    );
  }

  async assignees(userId: string, orgId?: string) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    const ids =
      scope.orgId && scope.admin
        ? (
            await this.prisma.organizationMember.findMany({
              where: { orgId: scope.orgId },
              select: { userId: true },
            })
          ).map((m) => m.userId)
        : [userId];
    return this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, username: true },
      orderBy: { username: 'asc' },
      take: 500,
    });
  }

  async notes(userId: string, id: string, dto: ProfileListDto, orgId?: string) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    await this.profile(this.prisma, scope, id);
    const where = {
      profileId: id,
      scopeKey: scope.scopeKey,
      action: { in: ['NOTE_CREATED', 'NOTE_IMPORTED'] },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.crmActivity.findMany({
        where,
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.crmActivity.count({ where }),
    ]);
    return { items, total, page: dto.page, limit: dto.limit };
  }

  async sourceNotes(userId: string, id: string, dto: ProfileListDto) {
    const scope = await this.access.scope(userId),
      p = await this.profile(this.prisma, scope, id);
    const fb = p.identities.filter((i) => i.channel === 'FACEBOOK');
    const members = scope.orgId
      ? (
          await this.prisma.organizationMember.findMany({
            where: { orgId: scope.orgId },
            select: { userId: true },
          })
        ).map((m) => m.userId)
      : [userId];
    const where = {
      userId: { in: members },
      customer: {
        OR: fb.map((i) => ({ pageId: i.accountId, fbUserId: i.externalId })),
      },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.customerNote.findMany({
        where,
        skip: (dto.page - 1) * dto.limit,
        take: dto.limit,
        select: {
          id: true,
          userId: true,
          content: true,
          createdAt: true,
          customerId: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.customerNote.count({ where }),
    ]);
    return {
      items,
      total,
      page: dto.page,
      limit: dto.limit,
      source: 'LEGACY_FACEBOOK_NOTES',
    };
  }

  async tags(userId: string, id: string, dto: ProfileTagsDto, orgId?: string) {
    const scope = await this.access.scope(
      userId,
      undefined,
      orgId,
      orgId !== undefined,
    );
    return this.transaction(scope, async (tx) => {
      const p = await this.profile(tx, scope, id);
      const count = await tx.crmTag.count({
        where: { scopeKey: scope.scopeKey, id: { in: dto.tags } },
      });
      if (count !== dto.tags.length)
        throw new BadRequestException(
          I18nContext.current()!.t('crm.tagNotInScope'),
        );
      await this.claim(tx, p, dto.version);
      await tx.crmProfileTag.deleteMany({ where: { profileId: id } });
      if (dto.tags.length)
        await tx.crmProfileTag.createMany({
          data: dto.tags.map((tagId) => ({ profileId: id, tagId })),
        });
      await this.audit(tx, scope, id, 'TAGS_CHANGED', {
        before: p.tags.map((t) => t.tagId),
        after: dto.tags,
      });
      return { id, tags: dto.tags, version: dto.version + 1 };
    });
  }

  private async importSources(scope: CrmScope, sources: SourceContact[]) {
    const unique = [...new Map(sources.map((s) => [sourceKey(s), s])).values()];
    if (!unique.length)
      return { created: 0, existing: 0, profiles: [] as string[] };
    return this.transaction(scope, async (tx) => {
      for (const s of unique)
        this.access.assertSource(scope, s.channel, s.accountId);
      const existing = await tx.crmIdentity.findMany({
        where: {
          scopeKey: scope.scopeKey,
          OR: unique.map(({ channel, accountId, externalId }) => ({
            channel,
            accountId,
            externalId,
          })),
        },
      });
      const known = new Map(existing.map((i) => [sourceKey(i), i.profileId]));
      const fresh = unique
        .filter((s) => !known.has(sourceKey(s)))
        .map((s) => ({ source: s, profileId: randomUUID() }));
      if (fresh.length) {
        await tx.crmProfile.createMany({
          data: fresh.map(({ source: s, profileId }) => ({
            id: profileId,
            scopeKey: scope.scopeKey,
            name: s.name,
            avatarUrl: s.avatarUrl,
            phone: s.phone,
            email: s.email,
            source: s.channel,
            createdBy: scope.userId,
            assignedTo: scope.userId,
          })),
        });
        await tx.crmIdentity.createMany({
          data: fresh.map(({ source: s, profileId }) => ({
            id: randomUUID(),
            scopeKey: scope.scopeKey,
            profileId,
            channel: s.channel,
            accountId: s.accountId,
            externalId: s.externalId,
          })),
        });
        await tx.crmActivity.createMany({
          data: fresh.map(({ source: s, profileId }) => ({
            id: randomUUID(),
            scopeKey: scope.scopeKey,
            profileId,
            actorId: scope.userId,
            action: 'IMPORTED',
            data: { channel: s.channel },
          })),
        });
      }
      // No writes to source tables, and repeat sync never moves a manually linked identity.
      return {
        created: fresh.length,
        existing: existing.length,
        profiles: [
          ...existing.map((i) => i.profileId),
          ...fresh.map((p) => p.profileId),
        ],
      };
    });
  }

  async fromSource(userId: string, dto: ProfileIdentityDto) {
    const scope = await this.access.scope(userId);
    const result = await this.importSources(scope, [
      await this.sources.require(scope, dto),
    ]);
    // Existing identity may belong to a profile assigned to another employee.
    // Authorize again before returning its id or details.
    return this.detail(userId, result.profiles[0]);
  }

  async sync(userId: string, dto: SyncProfilesDto) {
    const scope = await this.access.scope(userId),
      batch = await this.sources.batch(scope, dto);
    const { created, existing } = await this.importSources(
      scope,
      batch.sources,
    );
    return {
      created,
      existing,
      nextCursor: batch.nextCursor,
      source: 'DATABASE_ONLY',
      providerCalled: false,
    };
  }

  /** Cache projection; never retries a provider operation or overwrites CRM decisions. */
  async automaticSync(userId: string, dto: SyncProfilesDto) {
    const scope = await this.access.scope(userId);
    // An org admin can view other owners' accounts, but background creation belongs
    // to the actual owner. Transaction authorization below remains unchanged.
    const owned = await this.prisma.zaloPersonalConnection.findMany({
      where: { userId },
      select: { id: true },
    });
    scope.zaloIds = owned.map((a) => a.id);
    const batch = await this.sources.batch(scope, dto);
    if (!batch.sources.length)
      return {
        created: 0,
        existing: 0,
        profiles: [] as string[],
        updated: 0,
        nextCursor: batch.nextCursor,
      };
    const imported = await this.importSources(scope, batch.sources);
    const updated = await this.transaction(scope, async (tx) => {
      const contacts = await this.sources.load(scope, batch.sources, tx);
      const profiles = await tx.crmProfile.findMany({
        where: {
          AND: [
            this.access.profileWhere(scope),
            { id: { in: imported.profiles }, source: { not: 'MANUAL' } },
          ],
        },
        include,
      });
      const edits = await tx.crmActivity.findMany({
        where: {
          scopeKey: scope.scopeKey,
          profileId: { in: profiles.map((p) => p.id) },
          action: 'UPDATED',
        },
        select: { profileId: true, data: true },
      });
      let count = 0;
      for (const profile of profiles) {
        // A manually linked multi-channel profile has no implicit primary identity.
        if (profile.identities.length !== 1) continue;
        const contact = contacts.get(sourceKey(profile.identities[0]));
        if (!contact) continue;
        const protectedFields = new Set(
          edits
            .filter((a) => a.profileId === profile.id)
            .flatMap((a) => {
              const data = a.data as { after?: Record<string, unknown> } | null;
              return Object.keys(data?.after ?? {});
            }),
        );
        const data: Prisma.CrmProfileUpdateInput = {};
        if (
          contact.name &&
          !protectedFields.has('name') &&
          contact.name !== profile.name
        )
          data.name = contact.name.slice(0, 255);
        if (
          contact.avatarUrl &&
          !protectedFields.has('avatarUrl') &&
          contact.avatarUrl !== profile.avatarUrl
        )
          data.avatarUrl = contact.avatarUrl;
        if (!Object.keys(data).length) continue;
        await this.claim(tx, profile, profile.version);
        await tx.crmProfile.update({ where: { id: profile.id }, data });
        await this.audit(tx, scope, profile.id, 'AUTO_SYNCED', {
          fields: Object.keys(data),
          channel: contact.channel,
        });
        count++;
      }
      return count;
    });
    return { ...imported, updated, nextCursor: batch.nextCursor };
  }

  async link(userId: string, targetId: string, dto: LinkIdentityDto) {
    if (targetId === dto.fromProfileId)
      throw new BadRequestException(
        I18nContext.current()!.t('crm.profilesMustDiffer'),
      );
    const scope = await this.access.scope(userId);
    return this.transaction(scope, async (tx) => {
      const target = await this.profile(tx, scope, targetId),
        from = await this.profile(tx, scope, dto.fromProfileId);
      const identity = from.identities.find((i) => i.id === dto.identityId);
      if (!identity)
        throw new NotFoundException(
          I18nContext.current()!.t('crm.identityNotInSourceProfile'),
        );
      if (target.identities.length >= 50)
        throw new BadRequestException(
          I18nContext.current()!.t('crm.maxSourceIdentities'),
        );
      if (target.assignedTo && target.assignedTo !== userId) {
        const assignee = await this.access.scope(
          target.assignedTo,
          tx,
          scope.orgId,
        );
        if (assignee.scopeKey !== scope.scopeKey)
          throw new ForbiddenException(
            I18nContext.current()!.t('crm.assigneeLeftOrg'),
          );
        this.access.assertSource(
          assignee,
          identity.channel,
          identity.accountId,
        );
      }
      await this.claim(tx, target, dto.version);
      await this.claim(tx, from, dto.fromVersion);
      const moved = await tx.crmIdentity.updateMany({
        where: {
          id: identity.id,
          scopeKey: scope.scopeKey,
          profileId: from.id,
        },
        data: { profileId: target.id },
      });
      if (moved.count !== 1)
        throw new ConflictException(
          I18nContext.current()!.t('crm.identityChanged'),
        );
      let importedNotes = 0;
      // Moving the final identity links the whole source profile. Preserve its
      // internal notes on the target as new provenance records; original audit
      // rows remain immutable. A partial identity move does not copy notes/tags.
      if (from.identities.length === 1) {
        const activities = await tx.crmActivity.findMany({
          where: {
            scopeKey: scope.scopeKey,
            profileId: { in: [from.id, target.id] },
            action: { in: ['NOTE_CREATED', 'NOTE_IMPORTED'] },
          },
          take: 2001,
        });
        if (activities.length > 2000)
          throw new BadRequestException(
            I18nContext.current()!.t('crm.tooManyNotesToLink'),
          );
        const origin = (a: (typeof activities)[number]) => {
          const data = a.data as Record<string, unknown>;
          return typeof data.originActivityId === 'string'
            ? data.originActivityId
            : a.id;
        };
        const known = new Set(
          activities.filter((a) => a.profileId === target.id).map(origin),
        );
        const copied = activities.filter(
          (a) => a.profileId === from.id && !known.has(origin(a)),
        );
        if (copied.length)
          await tx.crmActivity.createMany({
            data: copied.map((a) => {
              const data = a.data as Prisma.InputJsonObject;
              return {
                id: randomUUID(),
                scopeKey: scope.scopeKey,
                profileId: target.id,
                actorId: scope.userId,
                action: 'NOTE_IMPORTED',
                data: {
                  ...data,
                  originActivityId: origin(a),
                  originActorId: data.originActorId ?? a.actorId,
                  originCreatedAt:
                    data.originCreatedAt ?? a.createdAt.toISOString(),
                },
              };
            }),
          });
        importedNotes = copied.length;
        const tags = [
          ...new Set([...from.tags, ...target.tags].map((t) => t.tagId)),
        ];
        if (tags.length > 50)
          throw new BadRequestException(
            I18nContext.current()!.t('crm.linkedProfileExceedsTags'),
          );
        if (from.tags.length)
          await tx.crmProfileTag.createMany({
            data: from.tags.map((t) => ({
              profileId: target.id,
              tagId: t.tagId,
            })),
            skipDuplicates: true,
          });
      }
      const data = {
        identityId: identity.id,
        fromProfileId: from.id,
        toProfileId: target.id,
        importedNotes,
      };
      await this.audit(tx, scope, target.id, 'IDENTITY_LINKED', data);
      await this.audit(tx, scope, from.id, 'IDENTITY_MOVED', data);
      return {
        profileId: target.id,
        version: dto.version + 1,
        fromVersion: dto.fromVersion + 1,
      };
    });
  }

  async split(userId: string, id: string, dto: SplitIdentityDto) {
    const scope = await this.access.scope(userId);
    return this.transaction(scope, async (tx) => {
      const from = await this.profile(tx, scope, id),
        identity = from.identities.find((i) => i.id === dto.identityId);
      if (!identity || from.identities.length < 2)
        throw new BadRequestException(
          I18nContext.current()!.t('crm.splitRequiresMultiChannelIdentity'),
        );
      const source = await this.sources.require(scope, identity);
      await this.claim(tx, from, dto.version);
      const target = await tx.crmProfile.create({
        data: {
          scopeKey: scope.scopeKey,
          name: source.name,
          avatarUrl: source.avatarUrl,
          phone: source.phone,
          email: source.email,
          source: source.channel,
          createdBy: userId,
          assignedTo: userId,
        },
      });
      await tx.crmIdentity.update({
        where: { id: identity.id },
        data: { profileId: target.id },
      });
      const data = {
        identityId: identity.id,
        fromProfileId: id,
        toProfileId: target.id,
      };
      await this.audit(tx, scope, id, 'IDENTITY_SPLIT', data);
      await this.audit(tx, scope, target.id, 'CREATED_BY_SPLIT', data);
      // Notes/tags/assignment remain on the original profile; nothing is silently copied.
      return { profileId: target.id, fromVersion: dto.version + 1 };
    });
  }

  async stats(userId: string, orgId?: string) {
    const scope = await this.access.scope(
        userId,
        undefined,
        orgId,
        orgId !== undefined,
      ),
      visible = this.access.profileWhere(scope);
    const [total, unassigned, byChannel, facebookCustomers, zaloCustomers] =
      await this.prisma.$transaction([
        this.prisma.crmProfile.count({ where: visible }),
        this.prisma.crmProfile.count({
          where: { AND: [visible, { assignedTo: null }] },
        }),
        this.prisma.crmIdentity.groupBy({
          by: ['channel'],
          orderBy: { channel: 'asc' },
          where: { profile: visible },
          _count: true,
        }),
        this.prisma.crmProfile.count({
          where: {
            AND: [visible, { identities: { some: { channel: 'FACEBOOK' } } }],
          },
        }),
        this.prisma.crmProfile.count({
          where: {
            AND: [visible, { identities: { some: { channel: 'ZALO' } } }],
          },
        }),
      ]);
    return {
      totalCustomers: total,
      unassigned,
      customersByChannel: { FACEBOOK: facebookCustomers, ZALO: zaloCustomers },
      identitiesByChannel: byChannel.map((r) => ({
        channel: r.channel,
        count: r._count,
      })),
    };
  }

  async interactions(userId: string, id: string, dto: InteractionQueryDto) {
    const scope = await this.access.scope(userId),
      profile = await this.profile(this.prisma, scope, id);
    const sources = [
      ...(await this.sources.load(scope, profile.identities)).values(),
    ];
    const fbIds = sources
      .filter((s) => s.channel === 'FACEBOOK')
      .flatMap((s) => (s.conversationId ? [s.conversationId] : []));
    const zaloIds = sources
      .filter((s) => s.channel === 'ZALO')
      .flatMap((s) => (s.conversationId ? [s.conversationId] : []));
    let cursor: { time: string; key: string } | undefined;
    if (dto.cursor) {
      try {
        cursor = JSON.parse(Buffer.from(dto.cursor, 'base64url').toString());
        if (
          !cursor ||
          !Number.isFinite(Date.parse(cursor.time)) ||
          typeof cursor.key !== 'string' ||
          !/^[FZ]:[0-9a-f-]{36}$/.test(cursor.key)
        )
          throw new Error();
      } catch {
        throw new BadRequestException(
          I18nContext.current()!.t('crm.invalidHistoryCursor'),
        );
      }
    }
    const timeWhere = (
      prefix: 'F' | 'Z',
    ): {
      OR?: {
        sentAt: Date | { lt: Date };
        id?: { lt: string } | { in: string[] };
      }[];
    } =>
      !cursor
        ? {}
        : {
            OR: [
              { sentAt: { lt: new Date(cursor.time) } },
              {
                sentAt: new Date(cursor.time),
                ...(prefix === cursor.key[0]
                  ? { id: { lt: cursor.key.slice(2) } }
                  : prefix < cursor.key[0]
                    ? {}
                    : { id: { in: [] } }),
              },
            ],
          };
    const select = { id: true, conversationId: true, body: true, sentAt: true };
    const [facebook, zalo] = await Promise.all([
      this.prisma.message.findMany({
        where: { conversationId: { in: fbIds }, ...timeWhere('F') },
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        take: dto.limit + 1,
        select: {
          ...select,
          isFromPage: true,
          fbMessageId: true,
          senderName: true,
        },
      }),
      this.prisma.zaloMessage.findMany({
        where: {
          conversationId: { in: zaloIds },
          hiddenForSelfAt: null,
          deletedAt: null,
          ...timeWhere('Z'),
        },
        orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
        take: dto.limit + 1,
        select: {
          ...select,
          isFromSelf: true,
          undoneAt: true,
          zaloMessageId: true,
          messageType: true,
          attachment: true,
          senderName: true,
        },
      }),
    ]);
    const byConversation = new Map(
      sources.map((s) => [`${s.channel}:${s.conversationId}`, s]),
    );
    const all = [
      ...facebook.map((m) => ({
        ...m,
        key: `F:${m.id}`,
        channel: 'FACEBOOK',
        outgoing: m.isFromPage,
        providerMessageId: m.fbMessageId,
      })),
      ...zalo.map((m) => ({
        ...m,
        body: m.undoneAt ? null : m.body,
        attachment: m.undoneAt ? null : m.attachment,
        key: `Z:${m.id}`,
        channel: 'ZALO',
        outgoing: m.isFromSelf,
        providerMessageId: m.zaloMessageId,
      })),
    ].sort(
      (a, b) =>
        b.sentAt.getTime() - a.sentAt.getTime() ||
        (a.key < b.key ? 1 : a.key > b.key ? -1 : 0),
    );
    const page = all.slice(0, dto.limit),
      last = page[page.length - 1];
    return {
      items: page.map((m) => ({
        ...m,
        sourceAccountId: byConversation.get(`${m.channel}:${m.conversationId}`)
          ?.accountId,
        accountLabel: byConversation.get(`${m.channel}:${m.conversationId}`)
          ?.accountLabel,
      })),
      nextCursor:
        all.length > dto.limit && last
          ? Buffer.from(
              JSON.stringify({
                time: last.sentAt.toISOString(),
                key: last.key,
              }),
            ).toString('base64url')
          : null,
      coverage: 'STORED_HISTORY_ONLY',
    };
  }
}
