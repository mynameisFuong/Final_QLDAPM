import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrganizationMemberRole } from '@prisma/client';
import { OrganizationsService } from './organizations.service';

// The service formats its refusals through nestjs-i18n, which has no request
// context in a unit test.
jest.mock('nestjs-i18n', () => ({
  I18nContext: { current: () => ({ t: (key: string) => key }) },
}));

describe('OrganizationsService (multi-org membership)', () => {
  const prisma: any = {
    organization: { create: jest.fn(), findUnique: jest.fn() },
    organizationMember: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
      count: jest.fn(),
    },
    organizationInvite: { findUnique: jest.fn(), updateMany: jest.fn() },
    organizationJoinRequest: { findUnique: jest.fn(), updateMany: jest.fn() },
    notification: { createMany: jest.fn() },
    user: { findUnique: jest.fn(), update: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  const query = {
    setUnread: jest
      .fn()
      .mockResolvedValue({ unreadCount: 0, markedUnreadAt: null }),
  };
  const sync = { sendMessage: jest.fn() };
  const service = new OrganizationsService(
    prisma,
    {} as never,
    {} as never,
    query as never,
    sync as never,
    {} as never,
    {} as never,
    { create: jest.fn() } as never,
  );

  beforeEach(() => jest.clearAllMocks());

  describe('shared Zalo read state', () => {
    it('writes the account owner state when an authorized org admin opens or marks their thread', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({ role: 'ADMIN' });
      await service.setMemberConversationUnread(
        'org',
        'admin',
        'owner',
        'thread',
        true,
      );
      await service.setMemberConversationUnread(
        'org',
        'admin',
        'owner',
        'thread',
        false,
      );
      expect(query.setUnread).toHaveBeenNthCalledWith(
        1,
        'owner',
        'thread',
        true,
      );
      expect(query.setUnread).toHaveBeenNthCalledWith(
        2,
        'owner',
        'thread',
        false,
      );
      expect(prisma.organizationMember.findUnique).toHaveBeenCalledWith({
        where: { orgId_userId: { orgId: 'org', userId: 'owner' } },
      });
    });
    it('rejects actors without org admin permission', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({
        role: 'MEMBER',
      });
      await expect(
        service.setMemberConversationUnread(
          'org',
          'member',
          'owner',
          'thread',
          true,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(query.setUnread).not.toHaveBeenCalled();
    });
    it('rejects targets outside the organization', async () => {
      prisma.organizationMember.findUnique
        .mockResolvedValueOnce({ role: 'ADMIN' })
        .mockResolvedValueOnce(null);
      await expect(
        service.setMemberConversationUnread(
          'org',
          'admin',
          'foreign',
          'thread',
          true,
        ),
      ).rejects.toThrow();
      expect(query.setUnread).not.toHaveBeenCalled();
    });
  });

  it('accepts an invite without changing the system role', async () => {
    prisma.organizationInvite.findUnique.mockResolvedValueOnce({
      orgId: 'org',
      userId: 'invitee',
      status: 'PENDING',
    });
    prisma.organizationInvite.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.organizationMember.findUnique.mockResolvedValueOnce(null);

    await service.respondToInvite('invitee', 'invite', true);

    expect(prisma.organizationMember.create).toHaveBeenCalledWith({
      data: { orgId: 'org', userId: 'invitee', role: 'MEMBER' },
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('approves a join request without changing the system role', async () => {
    prisma.organizationMember.findUnique
      .mockResolvedValueOnce({ role: 'ADMIN' })
      .mockResolvedValueOnce(null);
    prisma.organizationJoinRequest.findUnique.mockResolvedValueOnce({
      orgId: 'org',
      userId: 'applicant',
      status: 'PENDING',
    });
    prisma.organizationJoinRequest.updateMany.mockResolvedValueOnce({
      count: 1,
    });

    await service.reviewJoinRequest('org', 'owner', 'request', true);

    expect(prisma.organizationMember.create).toHaveBeenCalledWith({
      data: { orgId: 'org', userId: 'applicant', role: 'MEMBER' },
    });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  describe('createOrganization', () => {
    it('lets a user who already belongs to one org create a second one', async () => {
      prisma.organization.create.mockResolvedValue({
        id: 'org-b',
        name: 'Org B',
      });
      prisma.organizationMember.create.mockResolvedValue({});
      prisma.organizationMember.findUnique.mockResolvedValue({
        orgId: 'org-b',
        userId: 'user-1',
        role: 'ADMIN',
        organization: { id: 'org-b', name: 'Org B', createdAt: new Date() },
      });
      prisma.organizationMember.findMany.mockResolvedValue([]);
      prisma.user.findMany.mockResolvedValue([]);

      const result = await service.createOrganization('user-1', 'Org B');

      expect(prisma.organizationMember.findUnique).not.toHaveBeenCalledWith(
        expect.objectContaining({ where: { userId: 'user-1' } }),
      );
      expect(result.organization.id).toBe('org-b');
      expect(prisma.organizationMember.create).toHaveBeenCalledWith({
        data: { orgId: 'org-b', userId: 'user-1', role: 'ADMIN' },
      });
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  describe('listMine', () => {
    it('returns one entry per organization the user belongs to', async () => {
      prisma.organizationMember.findMany
        .mockResolvedValueOnce([
          {
            orgId: 'org-a',
            userId: 'user-1',
            role: 'ADMIN',
            joinedAt: new Date(),
            organization: { id: 'org-a', name: 'Org A', createdAt: new Date() },
          },
          {
            orgId: 'org-b',
            userId: 'user-1',
            role: 'MEMBER',
            joinedAt: new Date(),
            organization: { id: 'org-b', name: 'Org B', createdAt: new Date() },
          },
        ])
        .mockResolvedValueOnce([
          {
            orgId: 'org-a',
            userId: 'user-1',
            role: 'ADMIN',
            joinedAt: new Date(),
          },
          {
            orgId: 'org-b',
            userId: 'user-1',
            role: 'MEMBER',
            joinedAt: new Date(),
          },
        ]);
      prisma.user.findMany.mockResolvedValue([
        { id: 'user-1', username: 'u1', email: 'u1@x.com', role: 'admin' },
      ]);

      const result = await service.listMine('user-1');

      expect(result.map((entry) => entry.organization.id)).toEqual([
        'org-a',
        'org-b',
      ]);
      expect(result[0].role).toBe('ADMIN');
      expect(result[1].role).toBe('MEMBER');
    });

    it('returns an empty list for a user with no organizations', async () => {
      prisma.organizationMember.findMany.mockResolvedValueOnce([]);

      await expect(service.listMine('user-1')).resolves.toEqual([]);
    });
  });

  describe('assertAdmin / assertMember (composite key)', () => {
    it('looks memberships up by (orgId, userId), not by userId alone', async () => {
      prisma.organizationMember.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.removeMember('org-a', 'admin-1', 'target-1'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.organizationMember.findUnique).toHaveBeenCalledWith({
        where: { orgId_userId: { orgId: 'org-a', userId: 'admin-1' } },
      });
    });

    it('does not let an admin of org-a act on org-b using the same user id', async () => {
      // Membership exists for org-b, but the caller asked to act on org-a —
      // a composite-key lookup scoped to org-a correctly finds nothing.
      prisma.organizationMember.findUnique.mockResolvedValueOnce(null);

      await expect(
        service.removeMember('org-a', 'admin-1', 'target-1'),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('updateMemberRole', () => {
    it('blocks self-demotion even with another organization admin', async () => {
      prisma.organizationMember.findUnique
        .mockResolvedValueOnce({ role: 'ADMIN' })
        .mockResolvedValueOnce({ userId: 'owner', role: 'ADMIN' });
      prisma.organizationMember.count.mockResolvedValue(2);

      await expect(
        service.updateMemberRole('org', 'owner', 'owner', 'MEMBER'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.organizationMember.update).not.toHaveBeenCalled();
    });

    it('blocks a delegated org admin from appointing more admins', async () => {
      prisma.organizationMember.findUnique
        .mockResolvedValueOnce({ role: 'ADMIN' })
        .mockResolvedValueOnce({ role: 'MEMBER' });
      prisma.organization.findUnique.mockResolvedValueOnce({
        createdBy: 'owner',
      });
      await expect(
        service.updateMemberRole('org', 'delegate', 'member', 'ADMIN'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.organizationMember.update).not.toHaveBeenCalled();
    });

    it('lets the owner promote another member to org admin', async () => {
      prisma.organization.findUnique.mockResolvedValueOnce({
        createdBy: 'admin-1',
      });
      prisma.organizationMember.findUnique
        .mockResolvedValueOnce({
          orgId: 'org-a',
          userId: 'admin-1',
          role: 'ADMIN',
        }) // assertAdmin(caller)
        .mockResolvedValueOnce({
          orgId: 'org-a',
          userId: 'target-1',
          role: 'MEMBER',
        }) // target lookup
        .mockResolvedValueOnce({
          orgId: 'org-a',
          userId: 'admin-1',
          role: 'ADMIN',
          organization: { id: 'org-a', name: 'Org A', createdAt: new Date() },
        }); // getOne()'s own membership lookup
      prisma.organizationMember.update.mockResolvedValue({});
      prisma.organizationMember.findMany.mockResolvedValue([]);
      prisma.user.findMany.mockResolvedValue([]);

      await service.updateMemberRole(
        'org-a',
        'admin-1',
        'target-1',
        OrganizationMemberRole.ADMIN,
      );

      expect(prisma.organizationMember.update).toHaveBeenCalledWith({
        where: { orgId_userId: { orgId: 'org-a', userId: 'target-1' } },
        data: { role: OrganizationMemberRole.ADMIN },
      });
    });

    it('rejects a non-admin member trying to promote someone', async () => {
      prisma.organizationMember.findUnique.mockResolvedValueOnce({
        orgId: 'org-a',
        userId: 'member-1',
        role: 'MEMBER',
      });

      await expect(
        service.updateMemberRole(
          'org-a',
          'member-1',
          'target-1',
          OrganizationMemberRole.ADMIN,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(prisma.organizationMember.update).not.toHaveBeenCalled();
    });
  });

  it('sends through the member account only for an admin of the same organization', async () => {
    const send = () => service.sendMemberZaloMessage('org', 'admin', 'member', 'nick', 'thread', 'hello');
    prisma.organizationMember.findUnique.mockResolvedValueOnce({ role: 'MEMBER' });
    await expect(send()).rejects.toBeInstanceOf(ForbiddenException);
    prisma.organizationMember.findUnique.mockResolvedValueOnce({ role: 'ADMIN' }).mockResolvedValueOnce(null);
    await expect(send()).rejects.toThrow('organizations.memberNotInOrg');
    expect(sync.sendMessage).not.toHaveBeenCalled();
    prisma.organizationMember.findUnique.mockResolvedValueOnce({ role: 'ADMIN' }).mockResolvedValueOnce({ role: 'MEMBER' });
    await send();
    expect(sync.sendMessage).toHaveBeenCalledWith('member', 'nick', 'thread', 'hello', undefined);
  });

  describe('requestToJoin', () => {
    it('allows requesting to join a second org even while already in one', async () => {
      prisma.organization.findUnique.mockResolvedValue({ id: 'org-b', name: 'Team' });
      prisma.organizationMember.findUnique.mockResolvedValue(null);
      prisma.organizationMember.findMany.mockResolvedValue([{ userId: 'a' }, { userId: 'b' }]);
      prisma.user.findUnique.mockResolvedValue({ username: 'alice' });
      prisma.organizationJoinRequest = {
        create: jest.fn().mockResolvedValue({ id: 'req-1' }),
      };

      await expect(
        service.requestToJoin('user-1', 'org-b'),
      ).resolves.toMatchObject({ id: 'req-1' });
      expect(prisma.organizationMember.findMany).toHaveBeenCalledWith({
        where: { orgId: 'org-b', role: 'ADMIN' }, select: { userId: true },
      });
      expect(prisma.notification.createMany).toHaveBeenCalledWith({
        data: ['a', 'b'].map((userId) => expect.objectContaining({
          userId, type: 'ORG_JOIN_REQUEST', body: 'alice muốn tham gia Team.',
          link: '/settings?tab=organizations&orgId=org-b&requestId=req-1',
        })),
      });
    });

    it('blocks requesting to join an org the user is already in', async () => {
      prisma.organization.findUnique.mockResolvedValue({ id: 'org-a' });
      prisma.organizationMember.findUnique.mockResolvedValue({
        orgId: 'org-a',
        userId: 'user-1',
      });

      await expect(
        service.requestToJoin('user-1', 'org-a'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
