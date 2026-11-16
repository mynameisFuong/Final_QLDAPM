import { ProfilesService } from './profiles.service';
import { CrmAccessService } from './crm-access.service';

describe('CRM Zalo history after merge', () => {
  it('assigns a member in the profile organization despite another default; rejects foreign membership without writes', async () => {
    const members = [
      { userId: 'admin', orgId: 'A', role: 'ADMIN' },
      { userId: 'member', orgId: 'B', role: 'ADMIN' },
      { userId: 'member', orgId: 'A', role: 'MEMBER' },
      { userId: 'outsider', orgId: 'B', role: 'ADMIN' },
    ];
    const profile = {
      id: 'profile',
      scopeKey: 'org:A',
      version: 0,
      identities: [],
      tags: [],
      assignedTo: 'admin',
    };
    const prisma: any = {
      organizationMember: {
        findFirst: jest.fn(
          async ({ where }) =>
            members.find((m) => m.userId === where.userId) ?? null,
        ),
        findUnique: jest.fn(
          async ({ where }) =>
            members.find(
              (m) =>
                m.userId === where.orgId_userId.userId &&
                m.orgId === where.orgId_userId.orgId,
            ) ?? null,
        ),
        findMany: jest.fn(async ({ where }) =>
          members.filter((m) => m.orgId === where.orgId),
        ),
      },
      user: { findUnique: jest.fn().mockResolvedValue({ role: 'member' }) },
      userPagePermission: { findMany: jest.fn().mockResolvedValue([]) },
      facebookPageAccessConnection: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      facebookPage: { findMany: jest.fn().mockResolvedValue([]) },
      zaloPersonalConnection: { findMany: jest.fn().mockResolvedValue([]) },
      crmProfile: {
        findFirst: jest.fn().mockResolvedValue(profile),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        update: jest.fn(async ({ data }) => ({ ...profile, ...data })),
      },
      crmActivity: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((work: any) => work(prisma));
    const access = new CrmAccessService(prisma),
      service = new ProfilesService(prisma, access, {} as never);
    expect(await access.scope('member')).toMatchObject({
      scopeKey: 'org:B',
      admin: true,
    });
    expect(
      await service.assign('admin', 'profile', {
        version: 0,
        assignedTo: 'member',
      }),
    ).toMatchObject({ assignedTo: 'member' });
    prisma.crmProfile.update.mockClear();
    prisma.crmActivity.create.mockClear();
    await expect(
      service.assign('admin', 'profile', {
        version: 0,
        assignedTo: 'outsider',
      }),
    ).rejects.toThrow('not in this organization');
    expect(prisma.crmProfile.update).not.toHaveBeenCalled();
    expect(prisma.crmActivity.create).not.toHaveBeenCalled();
    (profile as any).identities = [
      { channel: 'FACEBOOK', accountId: 'unapproved-page' },
    ];
    await expect(
      service.assign('admin', 'profile', { version: 0, assignedTo: 'member' }),
    ).rejects.toThrow('not accessible');
    expect(prisma.crmProfile.update).not.toHaveBeenCalled();
  });

  it('links within the target organization and rejects a source the multi-organization assignee cannot access before writes', async () => {
    const identity = { id: 'identity', channel: 'FACEBOOK', accountId: 'page' };
    const target = {
      id: 'target',
      scopeKey: 'org:A',
      assignedTo: 'member',
      identities: [],
      tags: [],
    };
    const from = {
      id: 'from',
      scopeKey: 'org:A',
      identities: [identity, { ...identity, id: 'other' }],
      tags: [],
    };
    const prisma: any = {
      crmProfile: {
        findFirst: jest.fn(async ({ where }) =>
          where.AND[0].id === 'target' ? target : from,
        ),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      crmIdentity: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      crmActivity: { create: jest.fn().mockResolvedValue({}) },
      $transaction: jest.fn(),
    };
    prisma.$transaction.mockImplementation((work: any) => work(prisma));
    let sourceAllowed = true;
    const acl = new CrmAccessService(prisma);
    const access = {
      scope: jest.fn(async (userId, _tx, orgId) => ({
        userId,
        orgId: userId === 'member' && orgId !== 'A' ? 'B' : 'A',
        scopeKey: userId === 'member' && orgId !== 'A' ? 'org:B' : 'org:A',
        admin: true,
        pageIds: sourceAllowed ? ['page'] : [],
        zaloIds: [],
      })),
      profileWhere: jest.fn().mockReturnValue({ scopeKey: 'org:A' }),
      assertSource: (scope: any, channel: any, id: string) =>
        acl.assertSource(scope, channel, id),
    };
    const service = new ProfilesService(prisma, access as never, {} as never);
    const dto = {
      identityId: 'identity',
      fromProfileId: 'from',
      version: 0,
      fromVersion: 0,
    };
    expect(await service.link('admin', 'target', dto)).toMatchObject({
      profileId: 'target',
      version: 1,
    });
    expect(access.scope).toHaveBeenCalledWith('member', prisma, 'A');
    sourceAllowed = false;
    prisma.crmProfile.updateMany.mockClear();
    prisma.crmIdentity.updateMany.mockClear();
    await expect(service.link('admin', 'target', dto)).rejects.toThrow(
      'not accessible',
    );
    expect(prisma.crmProfile.updateMany).not.toHaveBeenCalled();
    expect(prisma.crmIdentity.updateMany).not.toHaveBeenCalled();
  });

  it('excludes deleted/hidden messages and redacts recalled content without deleting stored rows', async () => {
    const messages = [
      {
        id: 'visible',
        deletedAt: null,
        hiddenForSelfAt: null,
        undoneAt: null,
        body: 'visible',
      },
      {
        id: 'recalled',
        deletedAt: null,
        hiddenForSelfAt: null,
        undoneAt: new Date(),
        body: 'recalled secret',
      },
      {
        id: 'deleted',
        deletedAt: new Date(),
        hiddenForSelfAt: null,
        undoneAt: null,
        body: 'deleted secret',
      },
      {
        id: 'hidden',
        deletedAt: null,
        hiddenForSelfAt: new Date(),
        undoneAt: null,
        body: 'hidden secret',
      },
    ].map((m) => ({
      ...m,
      conversationId: 'conversation',
      sentAt: new Date('2026-10-01'),
      attachment: { url: 'https://fixture.invalid/media' },
    }));
    const prisma = {
      crmProfile: {
        findFirst: jest.fn().mockResolvedValue({ identities: [] }),
      },
      message: { findMany: jest.fn().mockResolvedValue([]) },
      zaloMessage: {
        findMany: jest.fn(async ({ where }) =>
          messages.filter(
            (m) =>
              (where.deletedAt === undefined ||
                m.deletedAt === where.deletedAt) &&
              (where.hiddenForSelfAt === undefined ||
                m.hiddenForSelfAt === where.hiddenForSelfAt),
          ),
        ),
      },
    };
    const access = {
      scope: jest.fn().mockResolvedValue({}),
      profileWhere: jest.fn().mockReturnValue({}),
    };
    const sources = {
      load: jest.fn().mockResolvedValue(
        new Map([
          [
            'source',
            {
              channel: 'ZALO',
              conversationId: 'conversation',
              accountId: 'account',
            },
          ],
        ]),
      ),
    };
    const service = new ProfilesService(
      prisma as never,
      access as never,
      sources as never,
    );
    const result = await service.interactions('user', 'profile', { limit: 20 });
    expect(result.items.map((m) => m.id).sort()).toEqual([
      'recalled',
      'visible',
    ]);
    expect(result.items.find((m) => m.id === 'recalled')).toMatchObject({
      body: null,
      attachment: null,
    });
    expect(result.items.find((m) => m.id === 'visible')?.body).toBe('visible');
    expect(messages).toHaveLength(4);
  });
});
