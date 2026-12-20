import { ForbiddenException } from '@nestjs/common';
import { InboxQueryService } from '../inbox/inbox-query.service';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';
import { UnifiedInboxService } from './unified-inbox.service';
import { UnifiedInboxController } from './unified-inbox.controller';

describe('delegated inbox source isolation (MOCK database)', () => {
  it('binds Facebook summary/list/detail to selected org source scope instead of implicit workspace', async () => {
    const findMany = jest.fn().mockResolvedValue([]),
      findFirst = jest.fn().mockResolvedValue(null);
    const prisma = { conversation: { findMany, findFirst } };
    const scope = jest.fn().mockResolvedValue({ pageIds: ['page-in-org-b'] });
    const service = new InboxQueryService(
      prisma as never,
      {} as never,
      { scope } as never,
    );
    await service.getHubSummary('actor', 'org-b');
    await service.listConversations('actor', {
      orgId: 'org-b',
      onlyUnanswered: true,
    });
    await expect(
      service.getConversation('actor', 'foreign-thread', 'org-b'),
    ).rejects.toThrow();
    expect(scope.mock.calls).toEqual(
      Array(3).fill(['actor', prisma, 'org-b', true]),
    );
    for (const call of [...findMany.mock.calls, ...findFirst.mock.calls])
      expect(call[0].where.pageId).toEqual({ in: ['page-in-org-b'] });
    expect(findMany.mock.calls[1][0].where.lastMessageFromPage).toBe(false);
  });

  it('requires current Zalo membership and intersects selected source assignments with existing ownership before queries', async () => {
    const membership = jest.fn().mockResolvedValue({ id: 'member' });
    const assignments = jest
      .fn()
      .mockResolvedValue([{ sourceId: 'account-in-b' }]);
    const findMany = jest.fn().mockResolvedValue([]),
      findFirst = jest.fn().mockResolvedValue(null);
    const prisma = {
      organizationMember: { findUnique: membership },
      mcpOrganizationSource: { findMany: assignments },
      zaloConversation: { findMany, findFirst },
    };
    const service = new ZaloInboxQueryService(
      prisma as never,
      {} as never,
      { batch: jest.fn().mockResolvedValue(new Map()) } as never,
      { resolveSenders: jest.fn().mockResolvedValue(new Map()) } as never,
    );
    await service.getHubSummary('actor', 'org-b');
    await service.listConversations('actor', {
      orgId: 'org-b',
      accountId: 'foreign-account',
    });
    await expect(
      service.getConversation('actor', 'foreign-conversation', 'org-b'),
    ).rejects.toThrow();
    expect(findMany.mock.calls[0][0].where.accountId).toEqual({
      in: ['account-in-b'],
    });
    expect(findMany.mock.calls[1][0].where.accountId).toEqual({ in: [] });
    expect(findFirst.mock.calls[0][0].where.accountId).toEqual({
      in: ['account-in-b'],
    });
    for (const call of [...findMany.mock.calls, ...findFirst.mock.calls])
      expect(call[0].where.account).toEqual({
        userId: 'actor',
        status: { not: 'DISCONNECTED' },
      });
    expect(assignments).toHaveBeenCalledWith({
      where: { orgId: 'org-b', kind: 'ZALO_ACCOUNT' },
      select: { sourceId: true },
    });
    membership.mockResolvedValue(null);
    findMany.mockClear();
    await expect(
      service.listConversations('actor', { orgId: 'org-b' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('threads selected org through unified routes and denies missing org before reading data', async () => {
    const facebook = {
      getHubSummary: jest
        .fn()
        .mockResolvedValue({ messageCount: 0, customerCount: 0 }),
      listConversations: jest.fn().mockResolvedValue({ conversations: [] }),
    };
    const zalo = {
      getHubSummary: jest
        .fn()
        .mockResolvedValue({ messageCount: 0, customerCount: 0 }),
      listConversations: jest.fn().mockResolvedValue({ conversations: [] }),
    };
    const service = new UnifiedInboxService(facebook as never, zalo as never);
    const controller = new UnifiedInboxController(service);
    const actor = {
      id: 'actor',
      delegated: { orgId: 'org-b', scopes: ['messages:read'] },
    } as never;
    await controller.summary(actor, {});
    await controller.listConversations(actor, { onlyUnanswered: true });
    for (const provider of [facebook, zalo]) {
      expect(provider.getHubSummary).toHaveBeenCalledWith('actor', 'org-b');
      expect(provider.listConversations).toHaveBeenCalledWith(
        'actor',
        expect.objectContaining({
          orgId: 'org-b',
          onlyUnanswered: true,
        }),
      );
    }
    expect(() =>
      controller.listConversations(
        { id: 'actor', delegated: { scopes: ['messages:read'] } } as never,
        {},
      ),
    ).toThrow(ForbiddenException);
  });
});
