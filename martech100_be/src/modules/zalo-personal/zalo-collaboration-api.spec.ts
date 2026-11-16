import { API, ThreadType } from 'zca-js';
import { collaborationApi } from './zalo-collaboration-api';
import { ZcaJsZaloPersonalConnector } from './zca-js-zalo-personal.connector';

describe('C2 exact zca-js 2.2.0 adapter', () => {
  it.each([
    ['getGroupInfo', ['group']],
    ['getListBoard', [{ page: 2, count: 50 }, 'group']],
    ['getPollDetail', [123]],
    [
      'createPoll',
      [{ question: 'Q', options: ['A', 'B'], expiredTime: 0 }, 'group'],
    ],
    [
      'addPollOptions',
      [
        {
          pollId: 123,
          options: [{ content: 'C', voted: false }],
          votedOptionIds: [1],
        },
      ],
    ],
    ['votePoll', [123, [2]]],
    ['lockPoll', [123]],
    [
      'createReminder',
      [
        { title: 'Meeting', startTime: 1234, repeat: 0 },
        'user',
        ThreadType.User,
      ],
    ],
    [
      'createReminder',
      [
        { title: 'Meeting', startTime: 1234, repeat: 0 },
        'group',
        ThreadType.Group,
      ],
    ],
    [
      'editReminder',
      [
        { topicId: 'r1', title: 'Meeting', startTime: 1234 },
        'group',
        ThreadType.Group,
      ],
    ],
    ['removeReminder', ['r1', 'user', ThreadType.User]],
    ['getListReminder', [{ page: 2, count: 20 }, 'group', ThreadType.Group]],
  ])(
    'passes %s arguments and provider result without coercion',
    async (name, args) => {
      const sdk = {
        [name as string]: jest
          .fn()
          .mockResolvedValue({ confirmation: 'provider' }),
      };
      const gateway: any = collaborationApi(() =>
        Promise.resolve(sdk as unknown as API),
      );
      expect(await gateway[name as string](...(args as any[]))).toEqual({
        confirmation: 'provider',
      });
      expect(sdk[name as string]).toHaveBeenCalledWith(...(args as any[]));
    },
  );

  // The handle is resolved per call so a nick that is RECONNECTING when the
  // caller obtains it is waited out rather than failed — see
  // `zalo-connection-status.ts`.
  it('resolves the session per call instead of capturing it up front', async () => {
    const sdk = { votePoll: jest.fn().mockResolvedValue({ ok: true }) };
    const resolve = jest.fn().mockResolvedValue(sdk as unknown as API);
    const gateway: any = collaborationApi(resolve);

    expect(resolve).not.toHaveBeenCalled();
    await gateway.votePoll({ topicId: 'p1', options: ['a'] });
    await gateway.votePoll({ topicId: 'p1', options: ['b'] });
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('delegates current connection through the manager and propagates offline errors', () => {
    const manager = { collaborationApi: jest.fn().mockReturnValue({}) };
    const connector = new ZcaJsZaloPersonalConnector(manager as any);
    connector.collaborationApi('connection');
    expect(manager.collaborationApi).toHaveBeenCalledWith('connection');
    manager.collaborationApi.mockImplementation(() => {
      throw new Error('offline');
    });
    expect(() => connector.collaborationApi('offline-connection')).toThrow(
      'offline',
    );
  });
});
