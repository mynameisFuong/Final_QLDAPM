import { NotFoundException } from '@nestjs/common';
import { TikTokAccessService } from './tiktok-access.service';

describe('TikTok organization access', () => {
  const findMany = jest.fn();
  const service = new TikTokAccessService({
    organizationMember: { findMany },
  } as never);
  beforeEach(() => findMany.mockReset());

  it('limits unassigned accounts to their owner', async () => {
    findMany.mockResolvedValueOnce([]);
    expect(await service.accountWhere({ id: 'me' })).toEqual({
      OR: [{ orgId: null, connectedById: 'me' }],
    });
  });

  it('limits members to their own connections', async () => {
    findMany.mockResolvedValueOnce([{ orgId: 'a', role: 'MEMBER' }]);
    expect(await service.accountWhere({ id: 'me' })).toEqual({
      OR: [
        { orgId: null, connectedById: 'me' },
        { orgId: 'a', connectedById: 'me' },
      ],
    });
  });

  it('keeps admin, member and personal access separate across organizations', async () => {
    findMany
      .mockResolvedValueOnce([
        { orgId: 'a', role: 'ADMIN' },
        { orgId: 'b', role: 'ADMIN' },
        { orgId: 'c', role: 'MEMBER' },
      ])
      .mockResolvedValueOnce([
        { orgId: 'a', userId: 'me' },
        { orgId: 'a', userId: 'alice' },
        { orgId: 'b', userId: 'me' },
        { orgId: 'b', userId: 'bob' },
      ]);
    expect(await service.accountWhere({ id: 'me' })).toEqual({
      OR: [
        { orgId: null, connectedById: 'me' },
        { orgId: 'a', connectedById: { in: ['me', 'alice'] } },
        { orgId: 'b', connectedById: { in: ['me', 'bob'] } },
        { orgId: 'c', connectedById: 'me' },
      ],
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { orgId: { in: ['a', 'b'] } } }),
    );
  });

  it('filters by owner within managed organizations only', async () => {
    findMany
      .mockResolvedValueOnce([{ orgId: 'a', role: 'ADMIN' }])
      .mockResolvedValueOnce([{ orgId: 'a', userId: 'alice' }]);
    expect(await service.accountWhere({ id: 'me' }, 'alice')).toEqual({
      OR: [{ orgId: 'a', connectedById: { in: ['alice'] } }],
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { orgId: { in: ['a'] }, userId: 'alice' },
      }),
    );
  });

  it('rejects a foreign owner filter', async () => {
    findMany
      .mockResolvedValueOnce([{ orgId: 'a', role: 'ADMIN' }])
      .mockResolvedValueOnce([]);
    await expect(
      service.accountWhere({ id: 'me' }, 'other'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
