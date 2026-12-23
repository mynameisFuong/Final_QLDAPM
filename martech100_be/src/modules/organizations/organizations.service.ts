import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OrganizationMemberRole, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookService } from '../facebook/facebook.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ZaloDashboardService } from '../zalo-inbox/zalo-dashboard.service';
import {
  CreateZaloTagDto,
  ListZaloTagsDto,
  UpdateZaloTagDto,
} from '../zalo-inbox/dto/zalo-tag.dto';
import { UpdateZaloConversationTagsDto } from '../zalo-inbox/dto/update-zalo-conversation-tags.dto';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';
import { ZaloInboxSyncService } from '../zalo-inbox/zalo-inbox-sync.service';
import { ZaloTagsService } from '../zalo-inbox/zalo-tags.service';
import { ZaloPersonalOutgoingAttachment } from '../zalo-personal/zalo-personal.connector';
import { ZaloPersonalService } from '../zalo-personal/zalo-personal.service';
import { I18nContext } from 'nestjs-i18n';

@Injectable()
export class OrganizationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly facebookService: FacebookService,
    private readonly zaloPersonal: ZaloPersonalService,
    private readonly zaloInboxQuery: ZaloInboxQueryService,
    private readonly zaloInboxSync: ZaloInboxSyncService,
    private readonly zaloTags: ZaloTagsService,
    private readonly zaloDashboard: ZaloDashboardService,
    private readonly notifications: NotificationsService,
  ) {}

  /** A user may belong to any number of organizations — no cap, no check here. */
  async createOrganization(userId: string, name: string) {
    const organization = await this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: { name, createdBy: userId },
      });
      await tx.organizationMember.create({
        data: { orgId: org.id, userId, role: OrganizationMemberRole.ADMIN },
      });
      return org;
    });

    return (
      (await this.getOne(organization.id, userId)) ?? {
        organization,
        role: OrganizationMemberRole.ADMIN,
        members: [],
      }
    );
  }

  /** Every organization `userId` belongs to, each with its own member list. */
  async listMine(userId: string) {
    const memberships = await this.prisma.organizationMember.findMany({
      where: { userId },
      include: { organization: true },
      orderBy: { joinedAt: 'asc' },
    });
    if (memberships.length === 0) return [];

    const orgIds = memberships.map((membership) => membership.orgId);
    const allMembers = await this.prisma.organizationMember.findMany({
      where: { orgId: { in: orgIds } },
      orderBy: { joinedAt: 'asc' },
    });
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: [...new Set(allMembers.map((member) => member.userId))] },
      },
      select: { id: true, username: true, email: true, role: true },
    });
    const usersById = new Map(users.map((user) => [user.id, user]));
    const membersByOrg = new Map<string, typeof allMembers>();
    for (const member of allMembers) {
      const list = membersByOrg.get(member.orgId) ?? [];
      list.push(member);
      membersByOrg.set(member.orgId, list);
    }

    return memberships.map((membership) => ({
      organization: {
        id: membership.organization.id,
        name: membership.organization.name,
        createdBy: membership.organization.createdBy,
        createdAt: membership.organization.createdAt,
      },
      role: membership.role,
      systemRole: usersById.get(userId)?.role ?? 'member',
      members: (membersByOrg.get(membership.orgId) ?? []).map((member) => ({
        userId: member.userId,
        username: usersById.get(member.userId)?.username ?? null,
        email: usersById.get(member.userId)?.email ?? null,
        role: member.role,
        systemRole: usersById.get(member.userId)?.role ?? 'member',
        joinedAt: member.joinedAt,
      })),
    }));
  }

  /** One organization `userId` belongs to, with its member list — or `null` if they don't. */
  async getOne(orgId: string, userId: string) {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
      include: { organization: true },
    });
    if (!membership) return null;

    const members = await this.prisma.organizationMember.findMany({
      where: { orgId: membership.orgId },
      orderBy: { joinedAt: 'asc' },
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: members.map((member) => member.userId) } },
      select: { id: true, username: true, email: true, role: true },
    });
    const usersById = new Map(users.map((user) => [user.id, user]));

    return {
      organization: {
        id: membership.organization.id,
        name: membership.organization.name,
        createdBy: membership.organization.createdBy,
        createdAt: membership.organization.createdAt,
      },
      role: membership.role,
      systemRole: usersById.get(userId)?.role ?? 'member',
      members: members.map((member) => ({
        userId: member.userId,
        username: usersById.get(member.userId)?.username ?? null,
        email: usersById.get(member.userId)?.email ?? null,
        role: member.role,
        systemRole: usersById.get(member.userId)?.role ?? 'member',
        joinedAt: member.joinedAt,
      })),
    };
  }

  /** Throws unless `userId` is an ADMIN member of `orgId`. */
  private async assertAdmin(orgId: string, userId: string): Promise<void> {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
    });
    if (!membership || membership.role !== OrganizationMemberRole.ADMIN) {
      throw new ForbiddenException(
        I18nContext.current()!.t('organizations.notOrgAdmin'),
      );
    }
  }

  /**
   * Throws unless `userId` belongs to `orgId`; returns their role so the
   * caller can scope what they see (a non-admin only gets their own data).
   */
  private async assertMember(
    orgId: string,
    userId: string,
  ): Promise<OrganizationMemberRole> {
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
    });
    if (!membership) {
      throw new ForbiddenException(
        I18nContext.current()!.t('organizations.notOrgMember'),
      );
    }
    return membership.role;
  }

  private async listMemberUserIds(orgId: string): Promise<string[]> {
    const members = await this.prisma.organizationMember.findMany({
      where: { orgId },
      select: { userId: true },
    });
    return members.map((member) => member.userId);
  }

  /**
   * Invites a user into the org by username — this never adds them
   * directly. The invited user gets a notification and must accept it
   * (see `respondToInvite`) before an `OrganizationMember` row exists.
   */
  async inviteMember(orgId: string, adminUserId: string, username: string) {
    await this.assertAdmin(orgId, adminUserId);

    const user = await this.prisma.user.findUnique({ where: { username } });
    if (!user) {
      throw new NotFoundException(
        I18nContext.current()!.t('organizations.userNotFound'),
      );
    }
    if (user.id === adminUserId) {
      throw new BadRequestException(
        I18nContext.current()!.t('organizations.alreadyMember'),
      );
    }

    const existingMembership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId: user.id } },
    });
    if (existingMembership) {
      throw new ConflictException(
        I18nContext.current()!.t('organizations.userAlreadyMember'),
      );
    }

    const [org, admin] = await Promise.all([
      this.prisma.organization.findUniqueOrThrow({ where: { id: orgId } }),
      this.prisma.user.findUnique({
        where: { id: adminUserId },
        select: { username: true },
      }),
    ]);

    let invite;
    try {
      invite = await this.prisma.organizationInvite.create({
        data: { orgId, userId: user.id, invitedBy: adminUserId },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          I18nContext.current()!.t('organizations.userHasPendingInvite'),
        );
      }
      throw error;
    }

    await this.notifications.create({
      userId: user.id,
      type: 'ORG_INVITE',
      title: `Lời mời tham gia tổ chức "${org.name}"`,
      body: `${admin?.username ?? 'Một admin'} đã mời bạn tham gia "${org.name}". Hãy chấp nhận hoặc từ chối trong Cài đặt.`,
      link: '/settings?tab=organizations',
      data: { orgId, inviteId: invite.id },
    });

    return {
      inviteId: invite.id,
      userId: user.id,
      username: user.username,
      status: invite.status,
    };
  }

  async listMyInvites(userId: string) {
    const invites = await this.prisma.organizationInvite.findMany({
      where: { userId, status: 'PENDING' },
      include: { organization: true },
      orderBy: { createdAt: 'desc' },
    });
    const inviters = await this.prisma.user.findMany({
      where: { id: { in: invites.map((invite) => invite.invitedBy) } },
      select: { id: true, username: true },
    });
    const invitersById = new Map(inviters.map((user) => [user.id, user]));

    return invites.map((invite) => ({
      inviteId: invite.id,
      orgId: invite.orgId,
      orgName: invite.organization.name,
      invitedBy: invitersById.get(invite.invitedBy)?.username ?? null,
      createdAt: invite.createdAt,
    }));
  }

  async respondToInvite(userId: string, inviteId: string, accept: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.organizationInvite.findUnique({
        where: { id: inviteId },
      });
      if (!invite || invite.userId !== userId) {
        throw new NotFoundException(
          I18nContext.current()!.t('organizations.invitationNotFound'),
        );
      }
      if (invite.status !== 'PENDING') {
        throw new ConflictException(
          I18nContext.current()!.t('organizations.invitationAlreadyProcessed'),
        );
      }

      const claimed = await tx.organizationInvite.updateMany({
        where: { id: inviteId, status: 'PENDING' },
        data: {
          status: accept ? 'ACCEPTED' : 'REJECTED',
          respondedAt: new Date(),
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          I18nContext.current()!.t('organizations.invitationAlreadyProcessed'),
        );
      }

      if (accept) {
        const existing = await tx.organizationMember.findUnique({
          where: { orgId_userId: { orgId: invite.orgId, userId } },
        });
        if (existing) {
          throw new BadRequestException(
            I18nContext.current()!.t('organizations.alreadyBelongToOrg'),
          );
        }
        await tx.organizationMember.create({
          data: {
            orgId: invite.orgId,
            userId,
            role: OrganizationMemberRole.MEMBER,
          },
        });
      }

      return { inviteId, status: accept ? 'ACCEPTED' : 'REJECTED' };
    });
  }

  async removeMember(orgId: string, adminUserId: string, targetUserId: string) {
    await this.assertAdmin(orgId, adminUserId);

    const target = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException(
        I18nContext.current()!.t('organizations.memberNotInOrg'),
      );
    }

    if (target.role === OrganizationMemberRole.ADMIN) {
      const owner = await this.prisma.organization.findUnique({
        where: { id: orgId }, select: { createdBy: true },
      });
      if (owner?.createdBy === targetUserId || targetUserId === adminUserId)
        throw new ForbiddenException('Không thể xóa chủ tổ chức hoặc chính mình.');
      const adminCount = await this.prisma.organizationMember.count({
        where: { orgId, role: OrganizationMemberRole.ADMIN },
      });
      if (adminCount <= 1) {
        throw new BadRequestException(
          I18nContext.current()!.t('organizations.cannotRemoveLastAdmin'),
        );
      }
    }

    await this.prisma.organizationMember.delete({
      where: { orgId_userId: { orgId, userId: targetUserId } },
    });

    return this.getOne(orgId, adminUserId);
  }

  async updateMemberRole(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    role: OrganizationMemberRole,
  ) {
    await this.assertAdmin(orgId, adminUserId);

    const target = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException(
        I18nContext.current()!.t('organizations.memberNotInOrg'),
      );
    }

    if (role === OrganizationMemberRole.ADMIN) {
      const org = await this.prisma.organization.findUnique({
        where: { id: orgId },
        select: { createdBy: true },
      });
      if (org?.createdBy !== adminUserId) {
        throw new ForbiddenException('Chỉ người tạo tổ chức được bổ nhiệm quản trị viên.');
      }
    }

    if (
      target.role === OrganizationMemberRole.ADMIN &&
      role === OrganizationMemberRole.MEMBER
    ) {
      if (target.userId === adminUserId) {
        throw new ForbiddenException(
          I18nContext.current()!.t('organizations.cannotDemoteSelf'),
        );
      }
      const owner = await this.prisma.organization.findUnique({
        where: { id: orgId }, select: { createdBy: true },
      });
      if (owner?.createdBy === targetUserId)
        throw new ForbiddenException('Không thể hạ quyền chủ tổ chức.');
      const adminCount = await this.prisma.organizationMember.count({
        where: { orgId, role: OrganizationMemberRole.ADMIN },
      });
      if (adminCount <= 1) {
        throw new BadRequestException(
          I18nContext.current()!.t('organizations.cannotRevokeLastAdmin'),
        );
      }
    }

    await this.prisma.organizationMember.update({
      where: { orgId_userId: { orgId, userId: targetUserId } },
      data: { role },
    });

    return this.getOne(orgId, adminUserId);
  }

  async requestToJoin(userId: string, orgId: string) {
    const org = await this.prisma.organization.findUnique({
      where: { id: orgId },
    });
    if (!org) {
      throw new NotFoundException(
        I18nContext.current()!.t('organizations.orgNotFound'),
      );
    }

    const existing = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId } },
    });
    if (existing) {
      throw new BadRequestException(
        I18nContext.current()!.t('organizations.alreadyBelongToOrg'),
      );
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const request = await tx.organizationJoinRequest.create({
          data: { orgId, userId },
        });
        const admins = await tx.organizationMember.findMany({
          where: { orgId, role: OrganizationMemberRole.ADMIN },
          select: { userId: true },
        });
        const applicant = await tx.user.findUnique({
          where: { id: userId },
          select: { username: true },
        });
        if (admins.length) {
          await tx.notification.createMany({
            data: admins.map((admin) => ({
              userId: admin.userId,
              type: 'ORG_JOIN_REQUEST',
              title: 'Yêu cầu tham gia tổ chức',
              body: `${applicant?.username ?? 'Người dùng'} muốn tham gia ${org.name}.`,
              link: `/settings?tab=organizations&orgId=${encodeURIComponent(orgId)}&requestId=${request.id}`,
              data: { source: 'MARTECH', orgId, requestId: request.id },
            })),
          });
        }
        return request;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          I18nContext.current()!.t('organizations.pendingJoinRequest'),
        );
      }
      throw error;
    }
  }

  async listJoinRequests(orgId: string, adminUserId: string) {
    await this.assertAdmin(orgId, adminUserId);

    const requests = await this.prisma.organizationJoinRequest.findMany({
      where: { orgId, status: 'PENDING' },
      orderBy: { requestedAt: 'desc' },
    });
    const users = await this.prisma.user.findMany({
      where: { id: { in: requests.map((request) => request.userId) } },
      select: { id: true, username: true, email: true },
    });
    const usersById = new Map(users.map((user) => [user.id, user]));

    return requests.map((request) => ({
      requestId: request.id,
      userId: request.userId,
      username: usersById.get(request.userId)?.username ?? null,
      email: usersById.get(request.userId)?.email ?? null,
      requestedAt: request.requestedAt,
    }));
  }

  async reviewJoinRequest(
    orgId: string,
    adminUserId: string,
    requestId: string,
    approve: boolean,
  ) {
    await this.assertAdmin(orgId, adminUserId);

    return this.prisma.$transaction(async (tx) => {
      const request = await tx.organizationJoinRequest.findUnique({
        where: { id: requestId },
      });
      if (!request || request.orgId !== orgId) {
        throw new NotFoundException(
          I18nContext.current()!.t('organizations.joinRequestNotFound'),
        );
      }
      if (request.status !== 'PENDING') {
        throw new ConflictException(
          I18nContext.current()!.t('organizations.requestAlreadyProcessed'),
        );
      }

      const claimed = await tx.organizationJoinRequest.updateMany({
        where: { id: requestId, status: 'PENDING' },
        data: {
          status: approve ? 'APPROVED' : 'REJECTED',
          reviewedAt: new Date(),
          reviewedBy: adminUserId,
        },
      });
      if (claimed.count !== 1) {
        throw new ConflictException(
          I18nContext.current()!.t('organizations.requestAlreadyProcessed'),
        );
      }

      if (approve) {
        const existing = await tx.organizationMember.findUnique({
          where: { orgId_userId: { orgId, userId: request.userId } },
        });
        if (existing) {
          throw new BadRequestException(
            I18nContext.current()!.t('organizations.userAlreadyMember'),
          );
        }
        await tx.organizationMember.create({
          data: {
            orgId,
            userId: request.userId,
            role: OrganizationMemberRole.MEMBER,
          },
        });
      }

      return { requestId, status: approve ? 'APPROVED' : 'REJECTED' };
    });
  }

  /** Throws unless `targetUserId` is a member of `orgId`. */
  private async assertMemberOfOrg(
    orgId: string,
    targetUserId: string,
  ): Promise<void> {
    const target = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId, userId: targetUserId } },
    });
    if (!target) {
      throw new NotFoundException(
        I18nContext.current()!.t('organizations.memberNotInOrg'),
      );
    }
  }

  async getMemberConnections(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    const [facebook, zalo, youtubeConnections, tiktok] = await Promise.all([
      this.facebookService.getLinkStatus(targetUserId),
      this.zaloPersonal.listAccounts(targetUserId),
      this.prisma.youTubeConnection.findMany({
        where: { userId: targetUserId, revokedAt: null },
        select: { channelId: true, channel: { select: { title: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.tikTokAccount.findMany({
        where: { orgId, connectedById: targetUserId },
        select: { id: true, displayName: true, publicUsername: true },
        orderBy: { displayName: 'asc' },
      }),
    ]);

    return {
      tiktok,
      facebook,
      zalo,
      youtube: youtubeConnections.map((connection) => ({
        channelId: connection.channelId,
        title: connection.channel.title,
      })),
    };
  }

  /** Org admin reads a member's Zalo conversation list — read-only. */
  async listMemberZaloConversations(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    options?: { accountId?: string; onlyUnanswered?: boolean },
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxQuery.listConversations(targetUserId, options);
  }

  /** Org admin reads one of a member's Zalo conversations — read-only. */
  async getMemberZaloConversation(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    conversationId: string,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxQuery.getConversation(targetUserId, conversationId);
  }

  /** Org admin reads older messages in a member's Zalo conversation — read-only. */
  async getMemberZaloOlderMessages(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    conversationId: string,
    before: Date,
    limit?: number,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxQuery.getOlderMessages(
      targetUserId,
      conversationId,
      before,
      limit,
    );
  }

  /**
   * Org admin sends a reply as one of a member's nicks. `ZaloInboxSyncService`
   * looks `accountId` up scoped to `targetUserId`, so an admin cannot smuggle
   * in an accountId belonging to a different member — it would just 404.
   */
  async sendMemberZaloMessage(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    accountId: string,
    threadId: string,
    text: string,
    attachment?: ZaloPersonalOutgoingAttachment,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxSync.sendMessage(
      targetUserId,
      accountId,
      threadId,
      text,
      attachment,
    );
  }

  /** Org admin reads the tag catalogue for one of a member's nicks. */
  async listMemberZaloTags(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    filters: ListZaloTagsDto,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloTags.findAll(targetUserId, filters);
  }

  /** Org admin sets the tag set on one of a member's conversations. */
  async setMemberConversationTags(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    conversationId: string,
    dto: UpdateZaloConversationTagsDto,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloTags.setConversationTags(targetUserId, conversationId, dto);
  }

  /** Org admin creates a tag on one of a member's nicks. */
  async createMemberZaloTag(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    dto: CreateZaloTagDto,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloTags.create(targetUserId, dto);
  }

  /** Org admin edits a tag belonging to one of a member's nicks. */
  async updateMemberZaloTag(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    tagId: string,
    dto: UpdateZaloTagDto,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloTags.update(targetUserId, tagId, dto);
  }

  /** Org admin deletes a tag belonging to one of a member's nicks. */
  async deleteMemberZaloTag(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    tagId: string,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloTags.remove(targetUserId, tagId);
  }

  async setMemberConversationUnread(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    conversationId: string,
    unread: boolean,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);
    // Use the account owner's shared state, never an admin-specific read watermark.
    return this.zaloInboxQuery.setUnread(targetUserId, conversationId, unread);
  }

  /** Org admin pins/unpins one of a member's conversations. */
  async setMemberConversationPinned(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    conversationId: string,
    pinned: boolean,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxQuery.setPinned(targetUserId, conversationId, pinned);
  }

  /** Org admin recalls a message sent from one of a member's nicks. */
  async undoMemberZaloMessage(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    messageId: string,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxSync.undoMessage(targetUserId, messageId);
  }

  /** Org admin reacts to a message in one of a member's conversations. */
  async reactToMemberZaloMessage(
    orgId: string,
    adminUserId: string,
    targetUserId: string,
    messageId: string,
    icon: string,
  ) {
    await this.assertAdmin(orgId, adminUserId);
    await this.assertMemberOfOrg(orgId, targetUserId);

    return this.zaloInboxSync.reactToMessage(targetUserId, messageId, icon);
  }

  /**
   * Org-wide Zalo dashboard: every nick belonging to any member, rolled up
   * into one view. Open to every member of the org, but a non-admin only
   * ever sees their own nicks — the same as if they were the sole member.
   */
  async getZaloDashboard(
    orgId: string,
    userId: string,
    filters?: { tagId?: string; dateFrom?: string; dateTo?: string },
  ) {
    const role = await this.assertMember(orgId, userId);

    const userIds =
      role === OrganizationMemberRole.ADMIN
        ? await this.listMemberUserIds(orgId)
        : [userId];

    return this.zaloDashboard.getDashboard(userIds, filters);
  }

  /**
   * Daily message-count timeline backing the dashboard's line chart. A
   * non-admin's `ownerUserIds` can only ever resolve to themselves — it is
   * never trusted as a way to widen scope to another member's nicks.
   */
  async getZaloDashboardDaily(
    orgId: string,
    userId: string,
    filters: {
      tagId?: string;
      accountIds?: string[];
      /** Narrows to nicks owned by these members — the FE's owner filter. */
      ownerUserIds?: string[];
      dateFrom: string;
      dateTo: string;
    },
  ) {
    const role = await this.assertMember(orgId, userId);

    let userIds: string[];
    if (role === OrganizationMemberRole.ADMIN) {
      const memberUserIds = await this.listMemberUserIds(orgId);
      // Intersected rather than trusted as-is: a caller-supplied userId that
      // isn't actually a member of this org must never widen the scope.
      userIds = filters.ownerUserIds
        ? memberUserIds.filter((id) => filters.ownerUserIds!.includes(id))
        : memberUserIds;
    } else {
      userIds = [userId];
    }

    const daily = await this.zaloDashboard.getDailyMessageCounts(userIds, {
      tagId: filters.tagId,
      accountIds: filters.accountIds,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    });
    return { daily };
  }

  /**
   * Bulk-sending stats backing the dashboard's "Gửi hàng loạt" section. Same
   * admin-sees-everyone / member-sees-self scoping as the rest of the
   * dashboard, intersected with any caller-supplied nick filter.
   */
  async getZaloBulkDashboard(
    orgId: string,
    userId: string,
    filters: {
      accountIds?: string[];
      /** Narrows to nicks owned by these members — the FE's owner filter. */
      ownerUserIds?: string[];
      dateFrom?: string;
      dateTo?: string;
    },
  ) {
    const role = await this.assertMember(orgId, userId);

    let userIds: string[];
    if (role === OrganizationMemberRole.ADMIN) {
      const memberUserIds = await this.listMemberUserIds(orgId);
      // Intersected rather than trusted as-is: a caller-supplied userId that
      // isn't actually a member of this org must never widen the scope.
      userIds = filters.ownerUserIds
        ? memberUserIds.filter((id) => filters.ownerUserIds!.includes(id))
        : memberUserIds;
    } else {
      userIds = [userId];
    }

    return this.zaloDashboard.getBulkStats(userIds, {
      accountIds: filters.accountIds,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
    });
  }
}
