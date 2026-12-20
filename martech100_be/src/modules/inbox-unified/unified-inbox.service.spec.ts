import { firstValueFrom, take, toArray } from 'rxjs';
import { CrmAccessService } from '../crm/crm-access.service';
import { InboxEventsService } from '../inbox/inbox-events.service';
import { InboxQueryService } from '../inbox/inbox-query.service';
import { ZaloInboxEventsService } from '../zalo-inbox/zalo-inbox-events.service';
import { ZaloInboxQueryService } from '../zalo-inbox/zalo-inbox-query.service';
import { UnifiedInboxController } from './unified-inbox.controller';
import { UnifiedInboxService } from './unified-inbox.service';

describe('UnifiedInboxService', () => {
  const inboxQuery = { listConversations: jest.fn() };
  const zaloInboxQuery = { listConversations: jest.fn() };
  const service = new UnifiedInboxService(
    inboxQuery as unknown as InboxQueryService,
    zaloInboxQuery as unknown as ZaloInboxQueryService,
  );

  beforeEach(() => jest.clearAllMocks());

  it('merges and sorts both sources by last message time, pinned first, with slim metadata', async () => {
    inboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          threadId: 'fb-1',
          updatedTime: '2026-10-05T08:00:00.000Z',
          messageCount: 2,
          unreadCount: 1,
          pinnedAt: null,
          needsReply: true,
          customer: {
            name: 'Khách FB',
            tags: [{ id: 't-fb', name: 'VIP', color: '#2563EB' }],
          },
          page: { id: 'page-1', name: 'Page A', pictureUrl: null },
          messages: [{ message: 'Chào shop', isFromPage: false }],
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
          tags: [{ id: 't-zalo', name: 'Zalo Lead', color: '#16A34A' }],
          account: {
            accountId: 'zalo-acc-1',
            name: 'Nick A',
            avatarUrl: null,
            status: 'connected',
          },
          messages: [{ id: 'm-1' }],
        },
      ],
    });

    const result = await service.listConversations('user-a');

    expect(result.conversations.map((c) => c.id)).toEqual(['zalo-1', 'fb-1']);
    expect(result.conversations[0]).toEqual(
      expect.objectContaining({
        source: 'ZALO',
        accountId: 'zalo-acc-1',
        accountStatus: 'connected',
        pinnedAt: '2026-10-05T07:00:00.000Z',
        lastMessagePreview: 'Có hàng không ạ',
        lastMessageIsFromSelf: false,
        tags: [{ id: 't-zalo', name: 'Zalo Lead', color: '#16A34A' }],
        messages: [],
      }),
    );
    expect(result.conversations[1]).toEqual(
      expect.objectContaining({
        source: 'FACEBOOK',
        accountId: 'page-1',
        accountLabel: 'Page A',
        accountStatus: 'connected',
        contactName: 'Khách FB',
        lastMessage: 'Chào shop',
        lastMessagePreview: 'Chào shop',
        lastMessageIsFromSelf: false,
        lastMessageAt: '2026-10-05T08:00:00.000Z',
        tags: [{ id: 't-fb', name: 'VIP', color: '#2563EB' }],
        messages: [],
      }),
    );
    expect(result.accounts).toEqual([
      {
        id: 'zalo-acc-1',
        source: 'ZALO',
        label: 'Nick A',
        avatarUrl: null,
        status: 'connected',
      },
      {
        id: 'page-1',
        source: 'FACEBOOK',
        label: 'Page A',
        avatarUrl: null,
        status: 'connected',
      },
    ]);
    expect(result.total).toBe(2);
    expect(result.totalAll).toBe(2);
    expect(result.unreadTotal).toBe(2);
    expect(result.unansweredTotal).toBe(2);
    expect(result.hasMore).toBe(false);
  });

  it('derives attachment preview fallback for captionless Facebook messages and supports includeMessages opt-in', async () => {
    inboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          threadId: 'fb-img',
          updatedTime: '2026-10-05T08:00:00.000Z',
          messageCount: 1,
          unreadCount: 0,
          pinnedAt: null,
          needsReply: false,
          customer: { name: 'Ảnh' },
          page: { id: 'p1', name: 'Page 1', pictureUrl: null },
          messages: [
            {
              id: 'm1',
              message: null,
              isFromPage: true,
              attachments: [{ id: 'a1', type: 'image', url: 'https://img' }],
            },
          ],
        },
      ],
    });
    zaloInboxQuery.listConversations.mockResolvedValue({ conversations: [] });

    const slim = await service.listConversations('user-a');
    expect(slim.conversations[0].lastMessagePreview).toBe('[Hình ảnh]');
    expect(slim.conversations[0].lastMessageIsFromSelf).toBe(true);
    expect(slim.conversations[0].messages).toEqual([]);

    const withMessages = await service.listConversations('user-a', {
      includeMessages: true,
    });
    expect(withMessages.conversations[0].messages).toHaveLength(1);
  });

  it('filters by q, unreadOnly, accountId, tagIds and paginates with limit/offset/hasMore', async () => {
    inboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          threadId: 'fb-1',
          updatedTime: '2026-10-05T10:00:00.000Z',
          messageCount: 1,
          unreadCount: 1,
          pinnedAt: null,
          needsReply: true,
          customer: {
            name: 'Nguyễn An',
            tags: [{ id: 'tag-1', name: 'Đơn mới', color: '#2563EB' }],
          },
          page: { id: 'page-1', name: 'Shop A', pictureUrl: null },
          messages: [{ message: 'Báo giá giúp mình' }],
        },
        {
          threadId: 'fb-2',
          updatedTime: '2026-10-05T09:00:00.000Z',
          messageCount: 1,
          unreadCount: 0,
          pinnedAt: null,
          needsReply: false,
          customer: { name: 'Trần Bình', tags: [] },
          page: { id: 'page-2', name: 'Shop B', pictureUrl: null },
          messages: [{ message: 'Cảm ơn shop' }],
        },
      ],
    });
    zaloInboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          conversationId: 'zalo-1',
          threadType: 'USER',
          name: 'Lê An',
          avatarUrl: null,
          lastMessage: 'Báo giá sỉ nhé',
          lastMessageAt: '2026-10-05T08:00:00.000Z',
          needsReply: true,
          unreadCount: 2,
          pinnedAt: null,
          messageCount: 1,
          tags: [{ id: 'tag-1', name: 'Đơn mới', color: '#2563EB' }],
          account: {
            accountId: 'zalo-1',
            name: 'Nick 1',
            avatarUrl: null,
            status: 'connected',
          },
        },
      ],
    });

    const searched = await service.listConversations('user-a', {
      q: 'báo giá',
      unreadOnly: true,
      tagIds: ['tag-1'],
      limit: 1,
      offset: 0,
    });
    expect(searched.conversations.map((c) => c.id)).toEqual(['fb-1']);
    expect(searched.total).toBe(2);
    expect(searched.totalAll).toBe(3);
    expect(searched.hasMore).toBe(true);
    // Filter catalogs still contain all accounts from the unfiltered set.
    expect(searched.accounts).toHaveLength(3);

    const page2 = await service.listConversations('user-a', {
      q: 'báo giá',
      unreadOnly: true,
      tagIds: ['tag-1'],
      limit: 1,
      offset: 1,
    });
    expect(page2.conversations.map((c) => c.id)).toEqual(['zalo-1']);
    expect(page2.hasMore).toBe(false);

    const byAccount = await service.listConversations('user-a', {
      accountId: 'page-2',
    });
    expect(byAccount.conversations.map((c) => c.id)).toEqual(['fb-2']);
  });

  it('prioritizes manual unread across sources and restores normal ordering once read', async () => {
    const facebook: { markedUnreadAt: string | null } & Record<
      string,
      unknown
    > = {
      threadId: 'fb',
      updatedTime: '2026-10-01T00:00:00Z',
      messageCount: 0,
      unreadCount: 1,
      markedUnreadAt: '2026-11-16T02:00:00Z',
      pinnedAt: null,
      needsReply: false,
      customer: { name: 'FB' },
      page: { id: 'p-1', name: 'Page', pictureUrl: null },
      messages: [],
    };
    inboxQuery.listConversations.mockResolvedValue({
      conversations: [facebook],
    });
    zaloInboxQuery.listConversations.mockResolvedValue({
      conversations: [
        {
          conversationId: 'zalo',
          threadType: 'USER',
          name: 'Zalo',
          avatarUrl: null,
          lastMessage: '',
          lastMessageAt: '2026-11-16T00:00:00Z',
          needsReply: false,
          unreadCount: 0,
          pinnedAt: '2026-11-16T00:00:00Z',
          messageCount: 0,
          account: {
            accountId: 'z-1',
            name: 'Nick',
            avatarUrl: null,
            status: 'connected',
          },
          messages: [],
        },
      ],
    });
    expect(
      (await service.listConversations('actor')).conversations.map(
        (row) => row.id,
      ),
    ).toEqual(['fb', 'zalo']);
    facebook.markedUnreadAt = null;
    facebook.unreadCount = 0;
    expect(
      (await service.listConversations('actor')).conversations.map(
        (row) => row.id,
      ),
    ).toEqual(['zalo', 'fb']);
  });

  it('skips the other source entirely when `source` narrows the query', async () => {
    zaloInboxQuery.listConversations.mockResolvedValue({ conversations: [] });

    await service.listConversations('user-a', { source: 'ZALO' });

    expect(inboxQuery.listConversations).not.toHaveBeenCalled();
    expect(zaloInboxQuery.listConversations).toHaveBeenCalledWith('user-a', {
      onlyUnanswered: undefined,
      includeMessages: false,
    });
  });
});

describe('UnifiedInboxController SSE stream', () => {
  it('merges authorized Facebook events and user-scoped Zalo events with source tags', async () => {
    const fbEvents = new InboxEventsService();
    const zaloEvents = new ZaloInboxEventsService();
    const access = {
      canViewFacebookConversation: jest
        .fn()
        .mockImplementation(
          async (_userId: string, conversationId: string) =>
            conversationId === 'fb-allowed',
        ),
    } as unknown as CrmAccessService;

    const controller = new UnifiedInboxController(
      {} as UnifiedInboxService,
      fbEvents,
      zaloEvents,
      access,
    );

    const eventsPromise = firstValueFrom(
      controller.stream({ id: 'user-a' } as never).pipe(take(2), toArray()),
    );

    // Denied FB conversation should be skipped; allowed FB + own Zalo should emit.
    fbEvents.emitConversationChanged('fb-denied');
    fbEvents.emitConversationChanged('fb-allowed');
    zaloEvents.emit('user-other', 'message:new', { conversationId: 'z-other' });
    zaloEvents.emit('user-a', 'message:new', { conversationId: 'z-own' });

    const events = await eventsPromise;
    expect(events).toHaveLength(2);
    expect(events).toEqual(
      expect.arrayContaining([
        {
          type: 'conversation',
          data: { source: 'FACEBOOK', conversationId: 'fb-allowed' },
        },
        {
          type: 'conversation',
          data: {
            source: 'ZALO',
            eventType: 'message:new',
            conversationId: 'z-own',
            data: { conversationId: 'z-own' },
          },
        },
      ]),
    );
  });
});
