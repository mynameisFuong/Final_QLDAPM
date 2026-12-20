import { CrmAccessService } from './crm-access.service';

// The service formats its refusals through nestjs-i18n, which has no request
// context in a unit test.
jest.mock('nestjs-i18n', () => ({
  I18nContext: { current: () => ({ t: (key: string) => key }) },
}));

describe('CRM scope after multi-organization merge', () => {
  function harness(membership: { orgId: string; role: string } | null) {
    const db = {
      mcpOrganizationSource: { findMany: jest.fn().mockResolvedValue([]) },
      user: {
        findUnique: jest.fn().mockResolvedValue({ role: 'member' }),
      },
      organizationMember: {
        findFirst: jest.fn().mockResolvedValue(membership),
        findUnique: jest.fn().mockResolvedValue(membership),
        findMany: jest
          .fn()
          .mockResolvedValue([{ userId: 'user' }, { userId: 'colleague' }]),
      },
      userPagePermission: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ page: { facebookPageId: 'facebook-page' } }]),
        count: jest.fn().mockResolvedValue(0),
      },
      facebookPageAccessConnection: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      facebookPage: { findMany: jest.fn().mockResolvedValue([{ id: 'page' }]) },
      zaloPersonalConnection: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: 'zalo', externalUserId: 'self' }]),
      },
    };
    return { db, service: new CrmAccessService(db as never) };
  }

  it('uses only the selected membership and intersects accessible provider sources with tenant assignments', async () => {
    const { db, service } = harness({ orgId: 'org-b', role: 'MEMBER' });
    db.user.findUnique.mockResolvedValue({ role: 'admin' });
    db.facebookPage.findMany.mockResolvedValue([
      { id: 'page' },
      { id: 'other-page' },
    ]);
    db.mcpOrganizationSource.findMany.mockResolvedValue([
      { kind: 'FACEBOOK_PAGE', sourceId: 'page' },
    ]);
    expect(await service.scope('user', undefined, 'org-b', true)).toMatchObject(
      {
        scopeKey: 'org:org-b',
        admin: false,
        pageIds: ['page'],
        zaloIds: [],
      },
    );
    expect(db.organizationMember.findFirst).not.toHaveBeenCalled();
    expect(db.organizationMember.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { orgId_userId: { orgId: 'org-b', userId: 'user' } },
      }),
    );
    db.organizationMember.findUnique.mockResolvedValue(null);
    await expect(
      service.scope('user', undefined, 'org-b', true),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('keeps the earliest organization without elevating a member using another organization role', async () => {
    const { db, service } = harness({ orgId: 'original-org', role: 'MEMBER' });
    const scope = await service.scope('user');
    expect(db.organizationMember.findFirst).toHaveBeenCalledWith({
      where: { userId: 'user' },
      orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }],
      select: { orgId: true, role: true },
    });
    expect(scope).toMatchObject({
      scopeKey: 'org:original-org',
      admin: false,
      pageIds: ['page'],
      zaloIds: ['zalo'],
    });
    expect(db.organizationMember.findMany).not.toHaveBeenCalled();
    expect(db.zaloPersonalConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { in: ['user'] } } }),
    );
  });

  it('limits an admin to members of the selected organization, across the Facebook Pages approved for any of them', async () => {
    const { db, service } = harness({ orgId: 'original-org', role: 'ADMIN' });
    expect(await service.scope('user')).toMatchObject({
      scopeKey: 'org:original-org',
      admin: true,
    });
    expect(db.organizationMember.findMany).toHaveBeenCalledWith({
      where: { orgId: 'original-org' },
      select: { userId: true },
    });
    expect(db.zaloPersonalConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: { in: ['user', 'colleague'] } },
      }),
    );
    expect(db.userPagePermission.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: { in: ['user', 'colleague'] }, canView: true },
      }),
    );
  });

  it('preserves private workspace and ownership when no organization exists', async () => {
    const { db, service } = harness(null);
    expect(await service.scope('user')).toMatchObject({
      scopeKey: 'user:user',
      orgId: undefined,
      admin: true,
    });
    expect(db.organizationMember.findMany).not.toHaveBeenCalled();
    expect(db.zaloPersonalConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: { in: ['user'] } } }),
    );
  });

  it('elevates a platform-wide admin even when their own org membership is a MEMBER', async () => {
    const { db, service } = harness({ orgId: 'original-org', role: 'MEMBER' });
    db.user.findUnique.mockResolvedValue({ role: 'admin' });
    expect(await service.scope('user')).toMatchObject({
      scopeKey: 'org:original-org',
      admin: true,
    });
    expect(db.organizationMember.findMany).toHaveBeenCalledWith({
      where: { orgId: 'original-org' },
      select: { userId: true },
    });
  });

  it('uses the transaction snapshot for membership and account authorization', async () => {
    const original = harness(null),
      tx = harness({ orgId: 'original-org', role: 'MEMBER' });
    expect(await original.service.scope('user', tx.db as never)).toMatchObject({
      scopeKey: 'org:original-org',
      admin: false,
    });
    expect(original.db.organizationMember.findFirst).not.toHaveBeenCalled();
    expect(tx.db.organizationMember.findFirst).toHaveBeenCalledTimes(1);
  });

  it('authorizes an internal organization context using that membership, never the default or another organization role', async () => {
    const { db, service } = harness({ orgId: 'A', role: 'MEMBER' });
    db.organizationMember.findFirst.mockResolvedValue({
      orgId: 'B',
      role: 'ADMIN',
    });
    expect(await service.scope('user', db as never, 'A')).toMatchObject({
      scopeKey: 'org:A',
      admin: false,
    });
    expect(db.organizationMember.findUnique).toHaveBeenCalledWith({
      where: { orgId_userId: { orgId: 'A', userId: 'user' } },
      select: { orgId: true, role: true },
    });
    expect(db.organizationMember.findFirst).not.toHaveBeenCalled();
    expect(db.organizationMember.findMany).not.toHaveBeenCalled();
  });

  it('does not grant a plain member a Page they merely connected, with no permission row', async () => {
    const { db, service } = harness({ orgId: 'original-org', role: 'MEMBER' });
    db.userPagePermission.findMany.mockResolvedValue([]);
    db.facebookPageAccessConnection.findMany.mockResolvedValue([
      { page: { facebookPageId: 'own-page' } },
    ]);
    db.facebookPage.findMany.mockResolvedValue([]);
    expect(await service.scope('user')).toMatchObject({ pageIds: [] });
    expect(db.facebookPageAccessConnection.findMany).not.toHaveBeenCalled();
    expect(db.facebookPage.findMany).toHaveBeenCalledWith({
      where: { pageId: { in: [] } },
      select: { id: true },
    });
  });

  it("includes an admin's org-wide connected Pages, with no permission row", async () => {
    const { db, service } = harness({ orgId: 'original-org', role: 'ADMIN' });
    db.userPagePermission.findMany.mockResolvedValue([]);
    db.facebookPageAccessConnection.findMany.mockResolvedValue([
      { page: { facebookPageId: 'own-page' } },
    ]);
    expect(await service.scope('user')).toMatchObject({ pageIds: ['page'] });
    expect(db.facebookPageAccessConnection.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { not: 'REVOKED' },
          connection: {
            userId: { in: ['user', 'colleague'] },
            status: 'ACTIVE',
          },
        },
      }),
    );
    expect(db.facebookPage.findMany).toHaveBeenCalledWith({
      where: { pageId: { in: ['own-page'] } },
      select: { id: true },
    });
  });

  it('does not duplicate a Page that is both granted and self-linked for an admin', async () => {
    const { db, service } = harness({ orgId: 'original-org', role: 'ADMIN' });
    db.facebookPageAccessConnection.findMany.mockResolvedValue([
      { page: { facebookPageId: 'facebook-page' } },
    ]);
    await service.scope('user');
    expect(db.facebookPage.findMany).toHaveBeenCalledWith({
      where: { pageId: { in: ['facebook-page'] } },
      select: { id: true },
    });
  });

  it.each(['foreign', ''])(
    'rejects an unauthorized organization %j before reading source accounts or falling back to private admin',
    async (orgId) => {
      const { db, service } = harness(null);
      await expect(service.scope('user', db as never, orgId)).rejects.toThrow(
        'not in this organization',
      );
      expect(db.zaloPersonalConnection.findMany).not.toHaveBeenCalled();
      expect(db.userPagePermission.findMany).not.toHaveBeenCalled();
      expect(db.facebookPageAccessConnection.findMany).not.toHaveBeenCalled();
    },
  );

  describe('assertFacebookReply', () => {
    it('lets the owner of the Page connection reply without a permission row', async () => {
      const { db, service } = harness(null);
      db.facebookPageAccessConnection.count.mockResolvedValue(1);
      await expect(
        service.assertFacebookReply('user', 'facebook-page'),
      ).resolves.toBeUndefined();
    });

    it('still refuses a user with neither a grant nor the connection', async () => {
      const { db, service } = harness(null);
      db.facebookPageAccessConnection.count.mockResolvedValue(0);
      await expect(
        service.assertFacebookReply('user', 'facebook-page'),
      ).rejects.toThrow();
    });

    it('refuses a plain org member who owns the connection but has no permission row', async () => {
      const { db, service } = harness({ orgId: 'org-a', role: 'MEMBER' });
      db.facebookPageAccessConnection.count.mockResolvedValue(1);
      await expect(
        service.assertFacebookReply('user', 'facebook-page'),
      ).rejects.toThrow();
    });
  });
});
