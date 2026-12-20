import { InboxQueryService } from '../inbox/inbox-query.service';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';
import { TikTokQueryService } from '../tiktok/tiktok-query.service';
import { InsightsQueryService } from '../insights/insights-query.service';

describe('Platform hub summaries', () => {
  it('keeps Facebook access scope and counts messages without loading contents', async () => {
    const findMany = jest.fn().mockResolvedValue([{ _count: { messages: 2 } }, { _count: { messages: 5 } }]);
    const scope = jest.fn().mockResolvedValue({ pageIds: ['allowed-page'] });
    const service = new InboxQueryService({ conversation: { findMany } } as never, {} as never, { scope } as never);
    expect(await service.getHubSummary('user-a')).toEqual({ messageCount: 7, customerCount: 2 });
    expect(scope).toHaveBeenCalledWith('user-a');
    expect(findMany).toHaveBeenCalledWith({
      where: { page: { isActive: true }, pageId: { in: ['allowed-page'] } },
      select: { _count: { select: { messages: true } } },
    });
  });

  it('keeps Zalo ownership, excludes stale threads and omits deleted/hidden messages', async () => {
    const sync = new Date('2026-11-05T00:00:00Z');
    const findMany = jest.fn().mockResolvedValue([
      { threadType: 'USER', updatedAt: sync, account: { lastSyncedAt: sync }, _count: { messages: 3 } },
      { threadType: 'GROUP', updatedAt: sync, account: { lastSyncedAt: null }, _count: { messages: 4 } },
      { threadType: 'USER', updatedAt: new Date(0), account: { lastSyncedAt: sync }, _count: { messages: 100 } },
    ]);
    const service = new ZaloInboxQueryService({ zaloConversation: { findMany } } as never, {} as never, {} as never, {} as never);
    expect(await service.getHubSummary('user-a')).toEqual({ messageCount: 7, customerCount: 1 });
    expect(findMany.mock.calls[0][0].where.account).toEqual({ userId: 'user-a', status: { not: 'DISCONNECTED' } });
    expect(findMany.mock.calls[0][0].select._count.select.messages.where).toEqual({ deletedAt: null, hiddenForSelfAt: null });
    expect(findMany.mock.calls[0][0].include).toBeUndefined();
  });

  it('aggregates TikTok within the same tenant, source and 365-day window', async () => {
    const accountWhere = jest.fn().mockResolvedValue({ connectedById: 'user-a' });
    const count = jest.fn().mockResolvedValue(2);
    const aggregate = jest.fn().mockResolvedValue({ _count: { _all: 6 }, _sum: { comments: 12n } });
    const service = new TikTokQueryService({ tikTokAccount: { count }, tikTokVideo: { aggregate } } as never, { accountWhere } as never);
    const actor = { id: 'user-a', role: 'admin' as const };
    expect(await service.getHubSummary(actor)).toEqual({ accountCount: 2, videoCount: 6, comments: 12 });
    expect(accountWhere).toHaveBeenCalledWith(actor);
    const where = aggregate.mock.calls[0][0].where;
    expect(where.account).toEqual({ connectedById: 'user-a' });
    expect(where.sourceType).toBe('POST');
    expect(Math.abs(where.publishedAt.gte.getTime() - (Date.now() - 365 * 86400000))).toBeLessThan(1000);
  });

  it('aggregates Facebook comments over linked active pages in the requested range', async () => {
    const aggregate = jest.fn().mockResolvedValue({ _sum: { comments: 9 } });
    const service = new InsightsQueryService({ pageInsightDaily: { aggregate } } as never, {} as never, {} as never);
    const range = { from: new Date('2026-11-01'), to: new Date('2026-11-05'), days: 5 };
    jest.spyOn(service, 'resolveRange').mockReturnValue(range);
    expect(await service.getHubSummary({})).toEqual({ totals: { comments: 9 } });
    expect(aggregate).toHaveBeenCalledWith({
      where: { page: { isActive: true, linkStatus: 'LINKED' }, date: { gte: range.from, lte: range.to } },
      _sum: { comments: true },
    });
  });
});
