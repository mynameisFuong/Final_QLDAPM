import { InboxQueryService } from '../inbox/inbox-query.service';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';
import { UnifiedInboxService } from './unified-inbox.service';

describe('UnifiedInboxService', () => {
  const inboxQuery = { listConversations: jest.fn() };
  const zaloInboxQuery = { listConversations: jest.fn() };
  const service = new UnifiedInboxService(
    inboxQuery as unknown as InboxQueryService,
    zaloInboxQuery as unknown as ZaloInboxQueryService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('merges and sorts both sources by last message time, pinned first', async () => {
    inboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          threadId: 'fb-1',
          updatedTime: '2026-10-05T08:00:00.000Z',
          messageCount: 2,
          unreadCount: 1,
          pinnedAt: null,
          needsReply: true,
          customer: { name: 'Khách FB' },
          page: { name: 'Page A', pictureUrl: null },
          messages: [{ message: 'Chào shop' }],
        },
      ],
    });
    zaloInboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          conversationId: 'zalo-1',
          threadType: 'USER',
          name: 'Khách Zalo',
          avatarUrl: null,
          lastMessage: 'Có hàng không ạ',
          lastMessageAt: '2026-10-05T09:00:00.000Z',
          needsReply: true,
          unreadCount: 2,
          pinnedAt: '2026-10-05T07:00:00.000Z',
          messageCount: 3,
          account: { name: 'Nick A', avatarUrl: null },
        },
      ],
    });

    const result = await service.listConversations('user-a');

    expect(result.conversations.map((c) => c.id)).toEqual(['zalo-1', 'fb-1']);
    expect(result.conversations[0]).toEqual(
      expect.objectContaining({
        source: 'ZALO',
        pinnedAt: '2026-10-05T07:00:00.000Z',
      }),
    );
    expect(result.conversations[1]).toEqual(
      expect.objectContaining({
        source: 'FACEBOOK',
        accountLabel: 'Page A',
        contactName: 'Khách FB',
        lastMessage: 'Chào shop',
        lastMessageAt: '2026-10-05T08:00:00.000Z',
      }),
    );
  });

  it('skips the other source entirely when `source` narrows the query', async () => {
    zaloInboxQuery.listConversations.mockResolvedValue({ conversations: [] });

    await service.listConversations('user-a', { source: 'ZALO' });

    expect(inboxQuery.listConversations).not.toHaveBeenCalled();
    expect(zaloInboxQuery.listConversations).toHaveBeenCalledWith('user-a', {
      onlyUnanswered: undefined,
    });
  });
});
