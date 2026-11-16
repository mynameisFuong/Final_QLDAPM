import { ZaloCollaborationService } from './zalo-collaboration.service';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ThreadType, ZaloApiError } from 'zca-js';

describe('C2 native collaboration (mock Zalo only)', () => {
  let prisma: any, api: any, connector: any, events: any;
  let service: ZaloCollaborationService;
  let target: any, group: any, poll: any, reminder: any;
  let stored: Map<string, any>;
  const future = '2099-01-02T08:30:00+07:00';
  const create = {
    requestId: 'request',
    question: 'Lunch?',
    options: ['A', 'B'],
  };
  const save = {
    requestId: 'reminder-request',
    title: 'Meeting',
    startsAt: future,
    repeat: 0,
  };

  beforeEach(() => {
    stored = new Map();
    target = {
      id: 'conversation',
      accountId: 'account',
      threadId: 'group',
      threadType: 'GROUP',
      account: {
        userId: 'owner',
        externalUserId: 'self',
        status: 'CONNECTED',
        connectionId: 'connection',
      },
    };
    group = {
      groupId: 'group',
      creatorId: 'self',
      adminIds: [],
      memberIds: ['self', 'peer'],
      currentMems: [],
      setting: { lockCreatePoll: 0, lockCreatePost: 0 },
    };
    poll = {
      poll_id: 123,
      creator: 'self',
      question: 'Lunch?',
      options: [
        { option_id: 1, content: 'A', voted: true, votes: 1, voters: ['self'] },
        {
          option_id: 2,
          content: 'B',
          voted: false,
          votes: 2,
          voters: ['peer'],
        },
      ],
      joined: true,
      closed: false,
      allow_multi_choices: false,
      allow_add_new_option: true,
      is_anonymous: false,
      is_hide_vote_preview: false,
      expired_time: 0,
      updated_time: 100,
      num_vote: 3,
    };
    reminder = {
      id: 'r1',
      groupId: 'group',
      creatorId: 'self',
      emoji: '⏰',
      params: { title: 'Meeting' },
      startTime: Date.parse(future),
      repeat: 0,
    };
    prisma = {
      zaloConversation: {
        findFirst: jest.fn(async ({ where }) =>
          where.id === target.id &&
          where.account.userId === target.account.userId
            ? target
            : null,
        ),
      },
      zaloInboxAction: {
        findUnique: jest.fn(
          async ({ where }) =>
            stored.get(
              `${where.ownerId_requestId.ownerId}:${where.ownerId_requestId.requestId}`,
            ) ?? null,
        ),
        create: jest.fn(async ({ data }) => {
          const key = `${data.ownerId}:${data.requestId}`;
          if (stored.has(key)) throw { code: 'P2002' };
          stored.set(key, { ...data });
          return data;
        }),
        update: jest.fn(async ({ where, data }) => {
          const key = `${where.ownerId_requestId.ownerId}:${where.ownerId_requestId.requestId}`;
          stored.set(key, { ...stored.get(key), ...data });
          return stored.get(key);
        }),
      },
    };
    api = {
      getGroupInfo: jest.fn(async () => ({ gridInfoMap: { group } })),
      getListBoard: jest.fn(async () => ({
        items: [{ boardType: 3, data: poll }],
        count: 1,
      })),
      getPollDetail: jest.fn(async () => poll),
      createPoll: jest.fn(async () => poll),
      addPollOptions: jest.fn(async () => ({
        options: [...poll.options, { content: 'C', option_id: 3 }],
      })),
      votePoll: jest.fn(async () => ({
        options: [{ option_id: 2, voted: true }],
      })),
      lockPoll: jest.fn(async () => {
        poll = { ...poll, closed: true };
        return '';
      }),
      getListReminder: jest.fn(async () => [reminder]),
      createReminder: jest.fn(async () => reminder),
      editReminder: jest.fn(async () => reminder),
      removeReminder: jest.fn(async () => ''),
    };
    connector = { collaborationApi: jest.fn(() => api) };
    events = { emit: jest.fn() };
    const actions = new ZaloInboxActionsService(prisma, {} as any);
    service = new ZaloCollaborationService(prisma, connector, actions, events);
  });

  it('creates confirmed poll with exact SDK flags/time and realtime', async () => {
    const result = await service.createPoll('owner', 'conversation', {
      ...create,
      expiresAt: future,
      isAnonymous: true,
      hideVotePreview: true,
      allowMultiChoices: true,
    });
    expect(result).toMatchObject({
      confirmed: true,
      mode: 'NATIVE',
      poll: { pollId: '123' },
    });
    expect(api.createPoll).toHaveBeenCalledWith(
      expect.objectContaining({
        question: 'Lunch?',
        options: ['A', 'B'],
        expiredTime: Date.parse(future),
        isAnonymous: true,
        hideVotePreview: true,
        allowMultiChoices: true,
      }),
      'group',
    );
    expect(events.emit).toHaveBeenCalledWith(
      'owner',
      'conversation:update',
      expect.any(Object),
    );
  });

  it('reads actual board page and only group-bound detail', async () => {
    const result = await service.polls('owner', 'conversation', {
      page: 2,
      limit: 10,
    });
    expect(api.getListBoard).toHaveBeenCalledWith(
      { page: 2, count: 10 },
      'group',
    );
    expect(result.items[0]).toMatchObject({ pollId: '123', votes: 3 });
    await service.poll('owner', 'conversation', '123');
    expect(api.getPollDetail).toHaveBeenCalledWith(123);
  });

  it('rejects poll from another group before detail/vote/close', async () => {
    api.getListBoard.mockResolvedValue({
      items: [{ boardType: 3, data: { ...poll, poll_id: 456 } }],
    });
    await expect(
      service.poll('owner', 'conversation', '123'),
    ).rejects.toThrow();
    await expect(
      service.changePoll(
        'owner',
        'conversation',
        '123',
        { requestId: 'vote', optionIds: [2] },
        'VOTE',
      ),
    ).rejects.toThrow();
    expect(api.getPollDetail).not.toHaveBeenCalled();
    expect(api.votePoll).not.toHaveBeenCalled();
  });

  it('redacts anonymous voters and hidden results even if provider returns them', async () => {
    poll.is_anonymous = true;
    let result = await service.poll('owner', 'conversation', '123');
    expect(result.poll.options.every((item) => item.voters.length === 0)).toBe(
      true,
    );
    poll.is_hide_vote_preview = true;
    poll.joined = false;
    result = await service.poll('owner', 'conversation', '123');
    expect(result.poll.votes).toBeNull();
    expect(result.poll.options.every((item) => item.votes === null)).toBe(true);
  });

  it('adds options without changing existing votes; votes exact selection; closes with ACK', async () => {
    await service.changePoll(
      'owner',
      'conversation',
      '123',
      { requestId: 'add', options: ['C'] },
      'ADD_OPTIONS',
    );
    expect(api.addPollOptions).toHaveBeenCalledWith({
      pollId: 123,
      options: [{ content: 'C', voted: false }],
      votedOptionIds: [1],
    });
    await service.changePoll(
      'owner',
      'conversation',
      '123',
      { requestId: 'vote', optionIds: [2] },
      'VOTE',
    );
    expect(api.votePoll).toHaveBeenCalledWith(123, [2]);
    const result = await service.changePoll(
      'owner',
      'conversation',
      '123',
      { requestId: 'close' },
      'CLOSE',
    );
    expect(result).toMatchObject({
      confirmed: true,
      poll: { closed: true },
      syncStatus: 'SYNCED',
    });
  });

  it.each([
    ['ADD_OPTIONS', { options: ['A'] }],
    ['VOTE', { optionIds: [99] }],
    ['VOTE', { optionIds: [1, 2] }],
  ])('rejects invalid %s before mutation', async (action, dto) => {
    await expect(
      service.changePoll(
        'owner',
        'conversation',
        '123',
        { requestId: 'invalid', ...dto } as any,
        action as any,
      ),
    ).rejects.toThrow();
    expect(api.addPollOptions).not.toHaveBeenCalled();
    expect(api.votePoll).not.toHaveBeenCalled();
  });

  it.each(['closed', 'expired', 'options-locked'])(
    'rejects poll state %s',
    async (kind) => {
      if (kind === 'closed') poll.closed = true;
      if (kind === 'expired') poll.expired_time = Date.now() - 1;
      if (kind === 'options-locked') poll.allow_add_new_option = false;
      await expect(
        service.changePoll(
          'owner',
          'conversation',
          '123',
          { requestId: 'add', options: ['C'] },
          'ADD_OPTIONS',
        ),
      ).rejects.toThrow();
      expect(api.addPollOptions).not.toHaveBeenCalled();
    },
  );

  it('does not publish stale tally when confirmed action refresh fails', async () => {
    api.getPollDetail
      .mockResolvedValueOnce(poll)
      .mockRejectedValueOnce(new Error('offline'));
    const result = await service.changePoll(
      'owner',
      'conversation',
      '123',
      { requestId: 'vote', optionIds: [2] },
      'VOTE',
    );
    expect(result).toMatchObject({
      confirmed: true,
      pollId: '123',
      syncStatus: 'REFRESH_PENDING',
    });
    expect(result).not.toHaveProperty('poll');
  });

  it.each(['USER', 'GROUP'])(
    'creates/lists/edits/cancels %s reminder with UTC ms',
    async (type) => {
      target.threadType = type;
      if (type === 'USER')
        reminder = {
          ...reminder,
          reminderId: 'r1',
          toUid: 'group',
          creatorUid: 'self',
        };
      if (type === 'USER') {
        delete reminder.id;
        delete reminder.groupId;
        delete reminder.creatorId;
      }
      const expectedType = type === 'USER' ? ThreadType.User : ThreadType.Group;
      let result = await service.saveReminder('owner', 'conversation', save);
      expect(result).toMatchObject({
        confirmed: true,
        reminder: {
          startsAt: '2099-01-02T01:30:00.000Z',
          timezone: 'Asia/Ho_Chi_Minh',
        },
      });
      expect(api.createReminder).toHaveBeenCalledWith(
        expect.objectContaining({ startTime: Date.parse(future), repeat: 0 }),
        'group',
        expectedType,
      );
      await service.reminders('owner', 'conversation', { page: 1, limit: 20 });
      expect(api.getListReminder).toHaveBeenCalledWith(
        { page: 1, count: 20 },
        'group',
        expectedType,
      );
      await service.saveReminder(
        'owner',
        'conversation',
        { ...save, requestId: 'edit' },
        'r1',
      );
      expect(api.editReminder).toHaveBeenCalledWith(
        expect.objectContaining({ topicId: 'r1', title: 'Meeting' }),
        'group',
        expectedType,
      );
      result = await service.cancelReminder(
        'owner',
        'conversation',
        'r1',
        'cancel',
      );
      expect(result).toMatchObject({
        canceled: true,
        confirmationSource: 'PROVIDER_ACK',
      });
      expect(api.removeReminder).toHaveBeenCalledWith(
        'r1',
        'group',
        expectedType,
      );
      if (type === 'USER') expect(api.getGroupInfo).not.toHaveBeenCalled();
    },
  );

  it.each(['past', 'offset-missing'])(
    'rejects %s reminder timestamp without sending',
    async (kind) => {
      await expect(
        service.saveReminder('owner', 'conversation', {
          ...save,
          startsAt:
            kind === 'past'
              ? '2000-01-01T08:00:00+07:00'
              : '2099-01-01T08:00:00',
        }),
      ).rejects.toThrow();
      expect(api.createReminder).not.toHaveBeenCalled();
    },
  );

  it('isolates employee and source account, rejects personal poll', async () => {
    await expect(
      service.polls('other-employee', 'conversation', { page: 1, limit: 20 }),
    ).rejects.toThrow();
    await expect(
      service.saveReminder('owner', 'other-conversation', save),
    ).rejects.toThrow();
    expect(connector.collaborationApi).not.toHaveBeenCalled();
    target.threadType = 'USER';
    await expect(
      service.createPoll('owner', 'conversation', create),
    ).rejects.toThrow();
  });

  it('supports second owner/account without sharing cached results or session', async () => {
    await service.createPoll('owner', 'conversation', create);
    target = {
      ...target,
      id: 'conversation-2',
      accountId: 'account-2',
      account: {
        ...target.account,
        userId: 'owner-2',
        connectionId: 'connection-2',
      },
    };
    await service.createPoll('owner-2', 'conversation-2', create);
    expect(api.createPoll).toHaveBeenCalledTimes(2);
    expect(connector.collaborationApi).toHaveBeenCalledWith('connection-2');
    expect(stored.size).toBe(2);
  });

  it.each([
    'non-member',
    'unknown',
    'locked-poll',
    'locked-reminder',
    'close-other',
    'edit-other',
    'cancel-other',
  ])('enforces fresh group rights: %s', async (kind) => {
    group.creatorId = 'peer';
    if (kind === 'non-member') group.memberIds = ['peer'];
    if (kind === 'unknown')
      api.getGroupInfo.mockResolvedValue({ gridInfoMap: {} });
    if (kind === 'locked-poll') group.setting.lockCreatePoll = 1;
    if (kind === 'locked-reminder') group.setting.lockCreatePost = 1;
    if (kind === 'close-other') poll.creator = 'peer';
    if (kind === 'edit-other' || kind === 'cancel-other')
      reminder.creatorId = 'peer';
    const work =
      kind === 'locked-reminder'
        ? service.saveReminder('owner', 'conversation', save)
        : kind === 'close-other'
          ? service.changePoll(
              'owner',
              'conversation',
              '123',
              { requestId: 'close' },
              'CLOSE',
            )
          : kind === 'edit-other'
            ? service.saveReminder('owner', 'conversation', save, 'r1')
            : kind === 'cancel-other'
              ? service.cancelReminder('owner', 'conversation', 'r1', 'cancel')
              : service.createPoll('owner', 'conversation', create);
    await expect(work).rejects.toThrow();
    expect(api.createPoll).not.toHaveBeenCalled();
    expect(api.createReminder).not.toHaveBeenCalled();
    expect(api.editReminder).not.toHaveBeenCalled();
    expect(api.lockPoll).not.toHaveBeenCalled();
    expect(api.removeReminder).not.toHaveBeenCalled();
  });

  it('permits ordinary members when unlocked and admins when locked', async () => {
    group.creatorId = 'peer';
    await service.createPoll('owner', 'conversation', create);
    group.setting.lockCreatePost = 1;
    group.adminIds = ['self'];
    await service.saveReminder('owner', 'conversation', save);
    reminder.creatorId = 'peer';
    await service.cancelReminder('owner', 'conversation', 'r1', 'cancel');
    expect(api.removeReminder).toHaveBeenCalledTimes(1);
  });

  it.each(['offline', 'unsupported'])(
    'rejects %s without native operation or optimistic event',
    async (kind) => {
      if (kind === 'offline') target.account.status = 'DISCONNECTED';
      else delete connector.collaborationApi;
      await expect(
        service.createPoll('owner', 'conversation', create),
      ).rejects.toThrow();
      expect(api.createPoll).not.toHaveBeenCalled();
      expect(events.emit).not.toHaveBeenCalled();
      expect(stored.size).toBe(0);
      if (kind === 'unsupported')
        expect(service.capabilities().polls.mode).toBe('UNSUPPORTED');
    },
  );

  it('replays confirmed request; conflicts on changed payload; persists across service recreation', async () => {
    const first = await service.createPoll('owner', 'conversation', create);
    target.account.status = 'DISCONNECTED';
    const again = new ZaloCollaborationService(
      prisma,
      connector,
      new ZaloInboxActionsService(prisma, {} as any),
      events,
    );
    expect(await again.createPoll('owner', 'conversation', create)).toEqual(
      first,
    );
    await expect(
      again.createPoll('owner', 'conversation', {
        ...create,
        question: 'Changed',
      }),
    ).rejects.toThrow();
    expect(api.createPoll).toHaveBeenCalledTimes(1);
    expect(events.emit).toHaveBeenCalledTimes(1);
  });

  it('concurrent duplicate requests call provider once', async () => {
    const results = await Promise.allSettled([
      service.createPoll('owner', 'conversation', create),
      service.createPoll('owner', 'conversation', create),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(api.createPoll).toHaveBeenCalledTimes(1);
  });

  it.each(['api-error', 'no-confirmation', 'wrong-creator'])(
    'keeps %s uncertain with no retry/event',
    async (kind) => {
      if (kind === 'api-error')
        api.createPoll.mockRejectedValue(
          new Error('secret cookie must not leak'),
        );
      if (kind === 'no-confirmation') api.createPoll.mockResolvedValue(null);
      if (kind === 'wrong-creator')
        api.createPoll.mockResolvedValue({ ...poll, creator: 'peer' });
      await expect(
        service.createPoll('owner', 'conversation', create),
      ).rejects.toThrow();
      expect(stored.get('owner:request').status).toBe('UNCERTAIN');
      expect(events.emit).not.toHaveBeenCalled();
      await expect(
        service.createPoll('owner', 'conversation', create),
      ).rejects.toThrow();
      expect(api.createPoll).toHaveBeenCalledTimes(1);
    },
  );

  it('times out native operation and never retries or publishes late success', async () => {
    jest.useFakeTimers();
    try {
      let resolve: (value: any) => void = () => undefined;
      api.createPoll.mockImplementation(
        () =>
          new Promise((done) => {
            resolve = done;
          }),
      );
      const work = service.createPoll('owner', 'conversation', create);
      const check = expect(work).rejects.toThrow();
      await jest.advanceTimersByTimeAsync(20001);
      await check;
      expect(stored.get('owner:request').status).toBe('UNCERTAIN');
      resolve(poll);
      await jest.advanceTimersByTimeAsync(0);
      expect(events.emit).not.toHaveBeenCalled();
      await expect(
        service.createPoll('owner', 'conversation', create),
      ).rejects.toThrow();
      expect(api.createPoll).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('exposes a stable error code for provider read failures without raw provider data', async () => {
    api.getListReminder.mockRejectedValueOnce(
      new ZaloApiError('private provider response', 123),
    );
    try {
      await service.reminders('owner', 'conversation', { page: 1, limit: 50 });
      throw new Error('Expected provider failure');
    } catch (error) {
      expect(error.getStatus()).toBe(502);
      expect(error.getResponse()).toMatchObject({
        error: 'ZALO_API_ERROR',
        details: { providerCode: 123 },
      });
      expect(JSON.stringify(error.getResponse())).not.toContain(
        'private provider response',
      );
    }
    expect(api.createReminder).not.toHaveBeenCalled();
  });

  it('preserves membership errors in the HTTP error contract and never reads the board', async () => {
    group.creatorId = 'another-owner';
    group.memberIds = ['peer'];
    group.adminIds = [];
    try {
      await service.polls('owner', 'conversation', { page: 1, limit: 50 });
      throw new Error('Expected membership rejection');
    } catch (error) {
      expect(error.getStatus()).toBe(403);
      expect(error.getResponse()).toEqual({
        error: 'GROUP_MEMBERSHIP_REQUIRED',
      });
    }
    expect(api.getListBoard).not.toHaveBeenCalled();
  });

  it('read timeout returns error and never calls mutation', async () => {
    jest.useFakeTimers();
    try {
      api.getListBoard.mockImplementation(() => new Promise(() => undefined));
      const check = expect(
        service.poll('owner', 'conversation', '123'),
      ).rejects.toThrow();
      await jest.advanceTimersByTimeAsync(10001);
      await check;
      expect(api.createPoll).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('bounded lookup rejects without accepting an unverified ID', async () => {
    api.getListBoard.mockResolvedValue({
      items: Array.from({ length: 50 }, () => ({ boardType: 1, data: {} })),
    });
    await expect(
      service.poll('owner', 'conversation', '123'),
    ).rejects.toThrow();
    expect(api.getListBoard).toHaveBeenCalledTimes(5);
    expect(api.getPollDetail).not.toHaveBeenCalled();
  });

  it('explicit page verifies older poll/reminder without unbounded scanning', async () => {
    await service.poll('owner', 'conversation', '123', 100);
    expect(api.getListBoard).toHaveBeenCalledWith(
      { page: 100, count: 50 },
      'group',
    );
    expect(api.getListBoard).toHaveBeenCalledTimes(1);
    await service.saveReminder(
      'owner',
      'conversation',
      { ...save, lookupPage: 100 },
      'r1',
    );
    expect(api.getListReminder).toHaveBeenCalledWith(
      { page: 100, count: 50 },
      'group',
      ThreadType.Group,
    );
    expect(api.getListReminder).toHaveBeenCalledTimes(1);
  });

  it('does not expose a stale post-vote snapshot as SYNCED', async () => {
    const result = await service.changePoll(
      'owner',
      'conversation',
      '123',
      { requestId: 'vote', optionIds: [2] },
      'VOTE',
    );
    expect(result).toMatchObject({
      confirmed: true,
      syncStatus: 'REFRESH_PENDING',
    });
    expect(result).not.toHaveProperty('poll');
  });

  it('rejects wrong reminder thread and malformed confirmation', async () => {
    api.createReminder.mockResolvedValue({
      ...reminder,
      groupId: 'other-group',
    });
    await expect(
      service.saveReminder('owner', 'conversation', save),
    ).rejects.toThrow();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('numeric cancellation confirms only after complete provider-list absence', async () => {
    api.removeReminder.mockResolvedValue(1);
    api.getListReminder
      .mockResolvedValueOnce([reminder])
      .mockResolvedValueOnce([]);
    const result = await service.cancelReminder(
      'owner',
      'conversation',
      'r1',
      'cancel',
    );
    expect(result).toMatchObject({
      canceled: true,
      confirmationSource: 'COMPLETE_PROVIDER_LIST',
    });
  });

  it('numeric cancellation still listed is uncertain, no false success', async () => {
    api.removeReminder.mockResolvedValue(0);
    await expect(
      service.cancelReminder('owner', 'conversation', 'r1', 'cancel'),
    ).rejects.toThrow();
    expect(stored.get('owner:cancel').status).toBe('UNCERTAIN');
    expect(events.emit).not.toHaveBeenCalled();
  });

  it.each(['0', '-1', '1e3', '9007199254740992', 'cookie'])(
    'rejects unsafe provider poll id %s',
    async (id) => {
      await expect(service.poll('owner', 'conversation', id)).rejects.toThrow();
      expect(connector.collaborationApi).not.toHaveBeenCalled();
    },
  );
});
