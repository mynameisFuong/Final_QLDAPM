import { EventEmitter } from 'events';
import {
  API,
  LoginQRCallback,
  LoginQRCallbackEventType,
  ZaloApiError,
} from 'zca-js';
import { ZaloPersonalConnectionManager } from './zalo-personal-connection.manager';
import { ZaloPersonalLifecycleHandlers } from './zalo-personal.connector';
import { ZcaJsClient } from './zca-js-client.factory';

function createApi() {
  const listener = new EventEmitter() as EventEmitter & {
    start: jest.Mock;
    stop: jest.Mock;
  };
  listener.start = jest.fn();
  listener.stop = jest.fn();
  const findUser = jest.fn();
  const getFriendRequestStatus = jest.fn();
  const sendFriendRequest = jest.fn();
  return {
    api: {
      getOwnId: jest.fn(() => 'zalo-123'),
      fetchAccountInfo: jest.fn().mockResolvedValue({
        profile: {
          userId: 'zalo-123',
          displayName: 'Zalo User',
          zaloName: 'Zalo User',
          username: 'zalo-user',
          avatar: 'https://example.com/avatar.jpg',
        },
      }),
      findUser,
      getFriendRequestStatus,
      sendFriendRequest,
      listener,
    } as unknown as API,
    listener,
    findUser,
    getFriendRequestStatus,
    sendFriendRequest,
  };
}

function createHarness() {
  let qrCallback: LoginQRCallback | undefined;
  let resolveLogin!: (api: API) => void;
  let rejectLogin!: (error: Error) => void;
  const loginPromise = new Promise<API>((resolve, reject) => {
    resolveLogin = resolve;
    rejectLogin = reject;
  });
  const client: jest.Mocked<ZcaJsClient> = {
    loginQR: jest.fn((_options, callback) => {
      qrCallback = callback;
      return loginPromise;
    }),
    login: jest.fn(),
  };
  const factory = { create: jest.fn(() => client) };
  const manager = new ZaloPersonalConnectionManager(factory as never);
  const lifecycle: jest.Mocked<ZaloPersonalLifecycleHandlers> = {
    onStateChange: jest.fn().mockResolvedValue(undefined),
    onConnected: jest.fn().mockResolvedValue(undefined),
    onConnectionClosed: jest.fn().mockResolvedValue(undefined),
    onError: jest.fn().mockResolvedValue(undefined),
  };
  return {
    manager,
    lifecycle,
    client,
    getCallback: () => {
      if (!qrCallback) throw new Error('QR callback was not registered');
      return qrCallback;
    },
    resolveLogin,
    rejectLogin,
  };
}

function emitGenerated(callback: LoginQRCallback) {
  callback({
    type: LoginQRCallbackEventType.QRCodeGenerated,
    data: {
      code: 'internal-code',
      image: 'cXItYnl0ZXM=',
      token: 'internal-token',
      options: { enabledCheckOCR: false, enabledMultiLayer: false },
    },
    actions: {
      saveToFile: jest.fn(),
      retry: jest.fn(),
      abort: jest.fn(),
    },
  });
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

describe('ZaloPersonalConnectionManager', () => {
  const credentials = {
    cookie: [{ key: 'zpw_sek', value: 'secret' }],
    imei: 'test-imei',
    userAgent: 'test-user-agent',
    language: 'vi',
  };

  it('forwards receipt listeners from active runtimes, restores subscriptions and ignores stale sessions', async () => {
    const h = createHarness();
    const first = createApi();
    const second = createApi();
    const id = '00000000-0000-4000-8000-000000000030';
    h.client.login
      .mockResolvedValueOnce(first.api)
      .mockResolvedValueOnce(second.api);
    const receipt = jest.fn();
    const unsubscribe = h.manager.onReceipt(receipt);
    await h.manager.restore('owner', id, credentials, h.lifecycle);
    const seen = {
      type: 0,
      data: { idTo: 'peer', realMsgId: 'm', msgId: 'client' },
    };
    first.listener.emit('seen_messages', [seen]);
    expect(receipt).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'owner',
        connectionId: id,
        providerMessageId: 'm',
        kind: 'SEEN',
      }),
    );
    h.manager.disconnect(id);
    first.listener.emit('seen_messages', [seen]);
    expect(receipt).toHaveBeenCalledTimes(1);
    await h.manager.restore('owner', id, credentials, h.lifecycle);
    first.listener.emit('seen_messages', [seen]);
    second.listener.emit('seen_messages', [seen]);
    expect(receipt).toHaveBeenCalledTimes(2);
    unsubscribe();
    second.listener.emit('seen_messages', [seen]);
    expect(receipt).toHaveBeenCalledTimes(2);
    h.manager.disconnect(id);
  });

  it('uses confirmed native mute/pin signatures for USER/GROUP without sending read receipts', async () => {
    const h = createHarness();
    const runtime = createApi();
    const id = '00000000-0000-4000-8000-000000000031';
    runtime.api.setMute = jest.fn().mockResolvedValue('');
    runtime.api.setPinnedConversations = jest.fn().mockResolvedValue('');
    runtime.api.sendSeenEvent = jest.fn();
    h.client.login.mockResolvedValue(runtime.api);
    await h.manager.restore('owner', id, credentials, h.lifecycle);
    try {
      await h.manager.setMutedConversation(id, 'peer', 'USER', true, 60);
      expect(runtime.api.setMute).toHaveBeenCalledWith(
        { action: 1, duration: 60 },
        'peer',
        0,
      );
      await h.manager.setMutedConversation(id, 'group', 'GROUP', false);
      expect(runtime.api.setMute).toHaveBeenLastCalledWith(
        { action: 3, duration: -1 },
        'group',
        1,
      );
      await h.manager.setPinnedConversation(id, 'group', 'GROUP', true);
      expect(runtime.api.setPinnedConversations).toHaveBeenCalledWith(
        true,
        'group',
        1,
      );
      jest.mocked(runtime.api.setMute).mockResolvedValueOnce(null as never);
      await expect(
        h.manager.setMutedConversation(id, 'peer', 'USER', true),
      ).rejects.toThrow('xác nhận');
      expect(runtime.api.sendSeenEvent).not.toHaveBeenCalled();
    } finally {
      h.manager.disconnect(id);
    }
  });

  it('adapts group mutations to the installed zca-js 2.2.0 API without real calls', async () => {
    const h = createHarness();
    const runtime = createApi();
    const api = runtime.api;
    api.createGroup = jest.fn().mockResolvedValue({
      groupId: '200',
      sucessMembers: ['102'],
      errorMembers: ['103'],
    });
    api.addUserToGroup = jest.fn().mockResolvedValue({ errorMembers: ['103'] });
    api.removeUserFromGroup = jest.fn().mockResolvedValue({ errorMembers: [] });
    api.changeGroupName = jest.fn().mockResolvedValue({ status: 1 });
    api.changeGroupAvatar = jest.fn().mockResolvedValue('');
    api.addGroupDeputy = jest.fn().mockResolvedValue('');
    api.removeGroupDeputy = jest.fn().mockResolvedValue('');
    h.client.login.mockResolvedValue(api);
    await h.manager.restore(
      'owner',
      '00000000-0000-4000-8000-000000000010',
      credentials,
      h.lifecycle,
    );
    try {
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'CREATE',
          name: 'Name',
          memberIds: ['102', '103'],
        }),
      ).resolves.toEqual({
        groupId: '200',
        succeededMemberIds: ['102'],
        failedMemberIds: ['103'],
      });
      expect(api.createGroup).toHaveBeenCalledWith({
        name: 'Name',
        members: ['102', '103'],
      });
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'ADD',
          groupId: '200',
          memberIds: ['102', '103'],
        }),
      ).resolves.toMatchObject({
        succeededMemberIds: ['102'],
        failedMemberIds: ['103'],
      });
      await h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
        action: 'REMOVE',
        groupId: '200',
        memberIds: ['102'],
      });
      expect(api.addUserToGroup).toHaveBeenCalledWith(['102', '103'], '200');
      expect(api.removeUserFromGroup).toHaveBeenCalledWith(['102'], '200');
      await h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
        action: 'RENAME',
        groupId: '200',
        name: 'Name',
      });
      expect(api.changeGroupName).toHaveBeenCalledWith('Name', '200');
      const image = Buffer.from('mock jpeg');
      await h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
        action: 'AVATAR',
        groupId: '200',
        image,
        width: 32,
        height: 16,
      });
      expect(api.changeGroupAvatar).toHaveBeenCalledWith(
        {
          data: image,
          filename: 'avatar.jpg',
          metadata: { width: 32, height: 16, totalSize: image.length },
        },
        '200',
      );
      for (const action of ['GRANT_ADMIN', 'REVOKE_ADMIN'] as const) {
        await expect(
          h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
            action,
            groupId: '200',
            memberIds: ['102'],
          }),
        ).resolves.toMatchObject({
          succeededMemberIds: ['102'],
          failedMemberIds: [],
        });
      }
      expect(api.addGroupDeputy).toHaveBeenCalledWith(['102'], '200');
      expect(api.removeGroupDeputy).toHaveBeenCalledWith(['102'], '200');
      jest.mocked(api.addGroupDeputy).mockResolvedValueOnce(null as never);
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'GRANT_ADMIN',
          groupId: '200',
          memberIds: ['102'],
        }),
      ).rejects.toThrow('xác nhận');
      jest
        .mocked(api.createGroup)
        .mockResolvedValueOnce({ groupId: '200' } as never);
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'CREATE',
          name: 'Name',
          memberIds: ['102'],
        }),
      ).resolves.toEqual({
        groupId: '200',
        succeededMemberIds: [],
        failedMemberIds: [],
      });
      jest.mocked(api.removeUserFromGroup).mockResolvedValueOnce(null as never);
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'REMOVE',
          groupId: '200',
          memberIds: ['102'],
        }),
      ).rejects.toThrow('xác nhận');
      jest.mocked(api.changeGroupAvatar).mockResolvedValueOnce(null as never);
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'AVATAR',
          groupId: '200',
          image,
          width: 32,
          height: 16,
        }),
      ).rejects.toThrow('xác nhận');
      jest
        .mocked(api.changeGroupName)
        .mockRejectedValueOnce(new ZaloApiError('private', 166));
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'RENAME',
          groupId: '200',
          name: 'Name',
        }),
      ).rejects.toMatchObject({
        response: { code: 'ZALO_GROUP_PERMISSION_DENIED' },
      });
      jest
        .mocked(api.changeGroupName)
        .mockRejectedValueOnce(new Error('private upstream'));
      await expect(
        h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
          action: 'RENAME',
          groupId: '200',
          name: 'Name',
        }),
      ).rejects.toMatchObject({
        response: { code: 'ZALO_GROUP_ACTION_FAILED' },
      });
      api.leaveGroup = jest.fn().mockResolvedValue({ errorMembers: [] });
      await expect(
        h.manager.leaveGroup(
          '00000000-0000-4000-8000-000000000010',
          '200',
          'GROUP',
        ),
      ).resolves.toBeUndefined();
      expect(api.leaveGroup).toHaveBeenCalledWith('200');
      jest
        .mocked(api.leaveGroup)
        .mockRejectedValueOnce(new ZaloApiError('not a member', 166));
      await expect(
        h.manager.leaveGroup(
          '00000000-0000-4000-8000-000000000010',
          '200',
          'GROUP',
        ),
      ).resolves.toBeUndefined();
      jest
        .mocked(api.leaveGroup)
        .mockRejectedValueOnce(new ZaloApiError('owner must transfer', 170));
      await expect(
        h.manager.leaveGroup(
          '00000000-0000-4000-8000-000000000010',
          '200',
          'GROUP',
        ),
      ).rejects.toMatchObject({
        response: { code: 'ZALO_LEAVE_GROUP_FAILED' },
      });
    } finally {
      h.manager.disconnect('00000000-0000-4000-8000-000000000010');
    }
    await expect(
      h.manager.mutateGroup('00000000-0000-4000-8000-000000000010', {
        action: 'CREATE',
        name: 'Name',
        memberIds: ['102'],
      }),
    ).rejects.toThrow('not connected');
  });

  it('reads paginated friends from the selected existing runtime without starting another session', async () => {
    const h = createHarness();
    const first = createApi();
    const second = createApi();
    const ids = [
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ];
    second.api.getOwnId = jest.fn(() => 'zalo-second');
    first.api.getAllFriends = jest
      .fn()
      .mockResolvedValue([{ userId: 'friend-a' }]);
    second.api.getAllFriends = jest
      .fn()
      .mockResolvedValue([{ userId: 'friend-b' }]);
    h.client.login
      .mockResolvedValueOnce(first.api)
      .mockResolvedValueOnce(second.api);
    await h.manager.restore('user-a', ids[0], credentials, h.lifecycle);
    await h.manager.restore('user-a', ids[1], credentials, h.lifecycle);
    h.client.login.mockClear();
    await expect(h.manager.listFriends(ids[1], 200, 3)).resolves.toEqual([
      { userId: 'friend-b' },
    ]);
    expect(second.api.getAllFriends).toHaveBeenCalledWith(200, 3);
    expect(first.api.getAllFriends).not.toHaveBeenCalled();
    expect(h.client.login).not.toHaveBeenCalled();
    expect(h.client.loginQR).not.toHaveBeenCalled();
    ids.forEach((id) => h.manager.disconnect(id));
    await expect(h.manager.listFriends(ids[1], 200, 1)).rejects.toThrow(
      'not connected',
    );
  });

  // The rule in `zalo-connection-status.ts`: RECONNECTING is a relogin in
  // flight, never an error. A request that arrives mid-relogin waits it out
  // and then runs, instead of being rejected as offline.
  it('waits out a reconnecting nick rather than failing the request', async () => {
    const h = createHarness();
    const { api } = createApi();
    const id = '00000000-0000-4000-8000-0000000000a1';
    let resolveLogin!: (value: API) => void;
    h.client.login.mockReturnValue(
      new Promise<API>((resolve) => {
        resolveLogin = resolve;
      }),
    );

    const restored = h.manager.restore('owner', id, credentials, h.lifecycle);
    await flush();
    expect(h.manager.getStatus(id)?.state).toBe('RECONNECTING');

    const pending = h.manager.awaitConnectedRuntime(id);
    resolveLogin(api);
    await restored;

    await expect(pending).resolves.toMatchObject({ state: 'CONNECTED' });
  });

  it('still fails fast for a state that will never resolve on its own', async () => {
    const h = createHarness();
    const id = '00000000-0000-4000-8000-0000000000a2';
    h.client.login.mockRejectedValue(new Error('nope'));
    await h.manager
      .restore('owner', id, credentials, h.lifecycle)
      .catch(() => undefined);

    await expect(h.manager.awaitConnectedRuntime(id)).rejects.toThrow(
      'not connected',
    );
  });

  it('maps batched getGroupInfo avatars and member counts, skipping unresolved groups', async () => {
    const h = createHarness();
    const runtime = createApi();
    const connectionId = '33333333-3333-4333-8333-333333333333';
    runtime.api.getAllGroups = jest.fn().mockResolvedValue({
      gridVerMap: { 'group-1': '1', 'group-2': '1' },
    });
    runtime.api.getGroupInfo = jest.fn().mockResolvedValue({
      gridInfoMap: {
        'group-1': {
          name: 'Nhóm A',
          fullAvt: 'https://example.com/full-group.jpg',
          avt: 'https://example.com/group.jpg',
          totalMember: 12,
          memberIds: ['1', '2'],
        },
      },
    });
    h.client.login.mockResolvedValue(runtime.api);
    await h.manager.restore('user-a', connectionId, credentials, h.lifecycle);

    await expect(h.manager.listGroups(connectionId)).resolves.toEqual([
      {
        threadId: 'group-1',
        displayName: 'Nhóm A',
        avatarUrl: 'https://example.com/full-group.jpg',
        memberCount: 12,
        members: [],
      },
    ]);
    expect(runtime.api.getGroupInfo).toHaveBeenCalledWith([
      'group-1',
      'group-2',
    ]);
    jest.mocked(runtime.api.getAllGroups).mockClear();
    jest.mocked(runtime.api.getGroupInfo).mockClear();
    await h.manager.listGroups(connectionId, ['group-1', 'group-1']);
    expect(runtime.api.getAllGroups).not.toHaveBeenCalled();
    expect(runtime.api.getGroupInfo).toHaveBeenCalledTimes(1);
    expect(runtime.api.getGroupInfo).toHaveBeenCalledWith(['group-1']);
    h.manager.disconnect(connectionId);
  });

  it('enriches only authorized group members in one bounded batch', async () => {
    const h = createHarness();
    const runtime = createApi();
    const connectionId = '44444444-4444-4444-8444-444444444444';
    runtime.api.getGroupInfo = jest.fn().mockResolvedValue({
      gridInfoMap: {
        'group-1': {
          name: 'Group',
          totalMember: 3,
          memberIds: ['friend', 'nonfriend', 'unavailable'],
          currentMems: [
            {
              id: 'friend',
              dName: 'Friend',
              avatar: 'https://example.com/friend.jpg',
            },
          ],
        },
      },
    });
    runtime.api.getGroupMembersInfo = jest.fn().mockResolvedValue({
      profiles: {
        nonfriend: {
          id: 'nonfriend',
          displayName: 'Allowed',
          avatar: 'https://example.com/member.jpg',
        },
        unavailable: {
          id: 'another-group',
          displayName: 'Wrong',
          avatar: 'https://example.com/wrong.jpg',
        },
      },
    });
    h.client.login.mockResolvedValue(runtime.api);
    await h.manager.restore('user-a', connectionId, credentials, h.lifecycle);
    const profile = await h.manager.fetchConversationProfile(
      connectionId,
      'group-1',
      'GROUP',
    );
    expect(runtime.api.getGroupInfo).toHaveBeenCalledWith('group-1');
    expect(runtime.api.getGroupMembersInfo).toHaveBeenCalledTimes(1);
    expect(runtime.api.getGroupMembersInfo).toHaveBeenCalledWith([
      'nonfriend',
      'unavailable',
    ]);
    expect(profile?.group?.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          userId: 'friend',
          avatarUrl: 'https://example.com/friend.jpg',
        }),
        expect.objectContaining({
          userId: 'nonfriend',
          avatarUrl: 'https://example.com/member.jpg',
        }),
      ]),
    );
    expect(
      profile?.group?.members.find((member) => member.userId === 'unavailable'),
    ).toBeUndefined();
    h.manager.disconnect(connectionId);
  });

  it('uses native delete-only-me and a single-recipient text forward, checking provider acknowledgement', async () => {
    const h = createHarness();
    const runtime = createApi();
    const connectionId = '55555555-5555-4555-8555-555555555555';
    runtime.api.deleteMessage = jest.fn().mockResolvedValue({ status: 1 });
    runtime.api.forwardMessage = jest.fn().mockResolvedValue({
      success: [{ clientId: 'client', msgId: 'confirmed' }],
      fail: [],
    });
    h.client.login.mockResolvedValue(runtime.api);
    await h.manager.restore('user-a', connectionId, credentials, h.lifecycle);
    await h.manager.deleteMessageForMe(
      connectionId,
      'group-1',
      'GROUP',
      'provider',
      'client',
      'sender',
    );
    expect(runtime.api.deleteMessage).toHaveBeenCalledWith(
      {
        data: { msgId: 'provider', cliMsgId: 'client', uidFrom: 'sender' },
        threadId: 'group-1',
        type: expect.any(Number),
      },
      true,
    );
    await expect(
      h.manager.forwardText(connectionId, 'group-1', 'GROUP', 'hello'),
    ).resolves.toEqual({ messageId: 'confirmed' });
    expect(runtime.api.forwardMessage).toHaveBeenCalledWith(
      { message: 'hello' },
      ['group-1'],
      expect.any(Number),
    );
    jest.mocked(runtime.api.forwardMessage).mockResolvedValue({
      success: [],
      fail: [{ clientId: 'client', error_code: 'NO' }],
    });
    await expect(
      h.manager.forwardText(connectionId, 'group-1', 'GROUP', 'hello'),
    ).rejects.toMatchObject({ status: 502 });
    h.manager.disconnect(connectionId);
  });

  it('uploads voice audio to the same thread, then sends its Zalo url, requiring both acknowledgements', async () => {
    const h = createHarness();
    const runtime = createApi();
    const connectionId = '66666666-6666-4666-8666-666666666666';
    runtime.api.uploadAttachment = jest
      .fn()
      .mockResolvedValue([
        { fileType: 'others', fileUrl: 'https://voice.example/a.aac' },
      ]);
    runtime.api.sendVoice = jest.fn().mockResolvedValue({ msgId: 987 });
    h.client.login.mockResolvedValue(runtime.api);
    await h.manager.restore('user-a', connectionId, credentials, h.lifecycle);
    const attachment = {
      buffer: Buffer.from('audio'),
      filename: 'voice-1.aac',
      contentType: 'audio/aac',
    };
    await expect(
      h.manager.sendVoice(connectionId, 'group-1', 'GROUP', attachment),
    ).resolves.toEqual({
      messageId: '987',
      voiceUrl: 'https://voice.example/a.aac',
    });
    const [source, uploadThread, uploadType] = jest.mocked(
      runtime.api.uploadAttachment,
    ).mock.calls[0];
    expect(source).toMatchObject({
      filename: 'voice-1.aac',
      metadata: { totalSize: 5 },
    });
    expect(runtime.api.sendVoice).toHaveBeenCalledWith(
      { voiceUrl: 'https://voice.example/a.aac' },
      uploadThread,
      uploadType,
    );
    expect(uploadThread).toBe('group-1');

    jest.mocked(runtime.api.uploadAttachment).mockResolvedValue([]);
    await expect(
      h.manager.sendVoice(connectionId, 'group-1', 'GROUP', attachment),
    ).rejects.toMatchObject({ status: 502 });
    expect(runtime.api.sendVoice).toHaveBeenCalledTimes(1);
    h.manager.disconnect(connectionId);
  });

  it('uses native sendCard and styles without losing Unicode names or accepting zero ids', async () => {
    const h = createHarness();
    const runtime = createApi();
    const id = '66666666-6666-4666-8666-666666666667';
    runtime.api.sendCard = jest.fn().mockResolvedValue({ msgId: 321 });
    runtime.api.sendMessage = jest
      .fn()
      .mockResolvedValue({ message: null, attachment: [{ msgId: 654 }] });
    h.client.login.mockResolvedValue(runtime.api);
    await h.manager.restore('owner', id, credentials, h.lifecycle);
    try {
      await expect(
        h.manager.sendContactCard(id, 'peer', 'USER', '123'),
      ).resolves.toEqual({ messageId: '321' });
      expect(runtime.api.sendCard).toHaveBeenCalledWith(
        { userId: '123' },
        'peer',
        0,
      );
      const filename = 'Hóa đơn Nguyễn Ánh.pdf';
      await expect(
        h.manager.sendMessage(id, 'peer', 'USER', '', {
          buffer: Buffer.from('%PDF-1.7'),
          filename,
          contentType: 'application/pdf',
        }),
      ).resolves.toEqual({ messageId: '654' });
      expect(runtime.api.sendMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          attachments: [expect.objectContaining({ filename })],
        }),
        'peer',
        0,
      );
      const { TextStyle } = await import('zca-js');
      const styles = [{ start: 0, len: 3, st: TextStyle.Bold }];
      jest
        .mocked(runtime.api.sendMessage)
        .mockResolvedValue({ message: { msgId: 987 }, attachment: [] });
      await h.manager.sendMessage(
        id,
        'peer',
        'USER',
        'Xin chào',
        undefined,
        undefined,
        undefined,
        styles,
      );
      expect(runtime.api.sendMessage).toHaveBeenLastCalledWith(
        { msg: 'Xin chào', styles },
        'peer',
        0,
      );
      jest.mocked(runtime.api.sendCard).mockResolvedValue({ msgId: 0 });
      await expect(
        h.manager.sendContactCard(id, 'peer', 'USER', '123'),
      ).resolves.toEqual({ messageId: null });
    } finally {
      h.manager.disconnect(id);
    }
  });

  it('creates an ephemeral QR challenge and blocks duplicate connect', async () => {
    const harness = createHarness();
    const challengePromise = harness.manager.start('user-a', harness.lifecycle);
    await flush();
    emitGenerated(harness.getCallback());

    const challenge = await challengePromise;

    expect(challenge).toEqual({
      connectionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      status: 'waiting_for_qr_scan',
      qrCode: 'data:image/png;base64,cXItYnl0ZXM=',
      expiresAt: expect.any(String),
    });
    expect(JSON.stringify(challenge)).not.toMatch(
      /internal-code|internal-token|cookie|imei/i,
    );
    await expect(
      harness.manager.start('user-a', harness.lifecycle),
    ).rejects.toThrow('already in progress');
    harness.manager.disconnect(challenge.connectionId);
  });

  it('marks an expired QR challenge and removes its bitmap', async () => {
    const harness = createHarness();
    const challengePromise = harness.manager.start('user-a', harness.lifecycle);
    await flush();
    emitGenerated(harness.getCallback());
    const challenge = await challengePromise;

    harness.getCallback()({
      type: LoginQRCallbackEventType.QRCodeExpired,
      data: null,
      actions: { retry: jest.fn(), abort: jest.fn() },
    });
    await flush();

    expect(harness.manager.getStatus(challenge.connectionId)).toEqual({
      state: 'EXPIRED',
      externalUserId: undefined,
    });
    expect(harness.lifecycle.onStateChange).toHaveBeenCalledWith({
      connectionId: challenge.connectionId,
      state: 'EXPIRED',
      challengeExpiresAt: null,
    });
    harness.manager.disconnect(challenge.connectionId);
  });

  it('finishes mocked login, emits a versioned credential, and cleans listener', async () => {
    const harness = createHarness();
    const { api, listener } = createApi();
    const challengePromise = harness.manager.start('user-a', harness.lifecycle);
    await flush();
    emitGenerated(harness.getCallback());
    const challenge = await challengePromise;
    harness.getCallback()({
      type: LoginQRCallbackEventType.GotLoginInfo,
      data: {
        cookie: [{ key: 'zpw_sek', value: 'secret' }],
        imei: 'test-imei',
        userAgent: 'test-user-agent',
      },
      actions: null,
    });
    harness.resolveLogin(api);
    await flush();
    await flush();

    expect(harness.lifecycle.onConnected).toHaveBeenCalledTimes(1);
    const session = harness.lifecycle.onConnected.mock.calls[0][0];
    expect(session).toEqual(
      expect.objectContaining({
        connectionId: challenge.connectionId,
        externalUserId: 'zalo-123',
        displayName: 'Zalo User',
        connectionMethod: 'zca-js-qr',
      }),
    );
    expect(JSON.parse(session.credential)).toEqual({
      version: 1,
      provider: 'zca-js',
      data: {
        cookie: [{ key: 'zpw_sek', value: 'secret' }],
        imei: 'test-imei',
        userAgent: 'test-user-agent',
        language: 'vi',
      },
    });
    expect(listener.start).toHaveBeenCalledWith({ retryOnClose: false });

    harness.manager.disconnect(challenge.connectionId);
    expect(listener.stop).toHaveBeenCalledTimes(1);
    expect(harness.manager.getStatus(challenge.connectionId)).toBeNull();
  });

  it('never promotes a QR session that expires while the account profile is pending', async () => {
    const harness = createHarness();
    const { api, listener } = createApi();
    const profile = await api.fetchAccountInfo();
    let completeProfile!: (value: typeof profile) => void;
    jest.spyOn(api, 'fetchAccountInfo').mockReturnValue(
      new Promise((resolve) => {
        completeProfile = resolve;
      }),
    );
    const pending = harness.manager.start('user-a', harness.lifecycle);
    await flush();
    emitGenerated(harness.getCallback());
    const challenge = await pending;
    harness.getCallback()({
      type: LoginQRCallbackEventType.GotLoginInfo,
      data: { cookie: [], imei: 'test', userAgent: 'test' },
      actions: null,
    });
    harness.resolveLogin(api);
    await flush();
    harness.getCallback()({
      type: LoginQRCallbackEventType.QRCodeExpired,
      data: null,
      actions: { retry: jest.fn(), abort: jest.fn() },
    });
    await flush();
    completeProfile(profile);
    await flush();
    expect(harness.lifecycle.onConnected).not.toHaveBeenCalled();
    expect(listener.start).not.toHaveBeenCalled();
    expect(listener.stop).toHaveBeenCalled();
    harness.manager.disconnect(challenge.connectionId);
  });

  it('marks a dropped socket as ERROR, not RECONNECTING, since zca-js already gave up retrying by the time "closed" fires', async () => {
    const harness = createHarness();
    const { api, listener } = createApi();
    const challengePromise = harness.manager.start('user-a', harness.lifecycle);
    await flush();
    emitGenerated(harness.getCallback());
    const challenge = await challengePromise;
    harness.getCallback()({
      type: LoginQRCallbackEventType.GotLoginInfo,
      data: {
        cookie: [{ key: 'zpw_sek', value: 'secret' }],
        imei: 'test-imei',
        userAgent: 'test-user-agent',
      },
      actions: null,
    });
    harness.resolveLogin(api);
    await flush();
    await flush();
    harness.lifecycle.onStateChange.mockClear();

    // zca-js's own `retryOnClose` already exhausted its bounded retries for
    // this close code before emitting "closed" — nothing is actually
    // reconnecting at this point, the socket is simply dead.
    listener.emit('closed');

    expect(harness.manager.getStatus(challenge.connectionId)).toEqual(
      expect.objectContaining({ state: 'ERROR' }),
    );
    expect(harness.lifecycle.onStateChange).toHaveBeenCalledWith({
      connectionId: challenge.connectionId,
      state: 'ERROR',
    });
  });

  it('uses zca-js findUser and resolves friendship status', async () => {
    const harness = createHarness();
    const { api, findUser, getFriendRequestStatus } = createApi();
    harness.client.login.mockResolvedValue(api);
    findUser.mockResolvedValue({
      uid: '123456789',
      display_name: 'Zalo User',
      zalo_name: 'Zalo User',
      avatar: 'https://example.com/avatar.jpg',
    });
    getFriendRequestStatus.mockResolvedValue({
      is_friend: 0,
      is_requested: 0,
      is_requesting: 1,
      isSeenFriendReq: false,
      addFriendPrivacy: 0,
    });
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );

    await expect(
      harness.manager.findContactByPhone(
        '11111111-1111-4111-8111-111111111111',
        '0867184252',
      ),
    ).resolves.toEqual({
      userId: '123456789',
      displayName: 'Zalo User',
      avatarUrl: 'https://example.com/avatar.jpg',
      friendshipStatus: 'OUTGOING_REQUEST',
    });
    expect(findUser).toHaveBeenCalledWith('0867184252');
  });

  it('maps zca-js code 216/no data to not found', async () => {
    const harness = createHarness();
    const { api, findUser } = createApi();
    harness.client.login.mockResolvedValue(api);
    findUser.mockResolvedValue(undefined);
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );

    await expect(
      harness.manager.findContactByPhone(
        '11111111-1111-4111-8111-111111111111',
        '0867184252',
      ),
    ).resolves.toBeNull();
  });

  it('returns a sanitized 502 when zca-js rejects lookup', async () => {
    const harness = createHarness();
    const { api, findUser } = createApi();
    harness.client.login.mockResolvedValue(api);
    findUser.mockRejectedValue(new Error('private upstream detail'));
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );

    await expect(
      harness.manager.findContactByPhone(
        '11111111-1111-4111-8111-111111111111',
        '0867184252',
      ),
    ).rejects.toMatchObject({ status: 502 });
  });

  it('preserves upstream lookup errors only for the explicit bulk adapter option', async () => {
    const harness = createHarness();
    const { api, findUser } = createApi();
    const protection = new ZaloApiError('rate limit', 429);
    findUser.mockRejectedValue(protection);
    harness.client.login.mockResolvedValue(api);
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );
    await expect(
      harness.manager.findContactByPhone(
        '11111111-1111-4111-8111-111111111111',
        '84901234567',
        { rawErrors: true, includeFriendship: false },
      ),
    ).rejects.toBe(protection);
  });

  it('bulk lookup does not make an extra friendship-status request', async () => {
    const harness = createHarness();
    const { api, findUser, getFriendRequestStatus } = createApi();
    findUser.mockResolvedValue({
      uid: '123456789',
      display_name: 'Real lookup result',
    });
    harness.client.login.mockResolvedValue(api);
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );
    await expect(
      harness.manager.findContactByPhone(
        '11111111-1111-4111-8111-111111111111',
        '84901234567',
        { rawErrors: true, includeFriendship: false },
      ),
    ).resolves.toMatchObject({
      userId: '123456789',
      friendshipStatus: 'UNKNOWN',
    });
    expect(getFriendRequestStatus).not.toHaveBeenCalled();
  });

  it('shares a lookup budget across bulk and interactive requests before dispatch', async () => {
    const harness = createHarness();
    const { api, findUser } = createApi();
    findUser.mockResolvedValue(undefined);
    harness.client.login.mockResolvedValue(api);
    const id = '11111111-1111-4111-8111-111111111111';
    await harness.manager.restore('user-a', id, credentials, harness.lifecycle);
    for (let i = 0; i < 10; i++)
      await harness.manager.findContactByPhone(id, '84901234567', {
        rawErrors: true,
        includeFriendship: false,
      });
    await expect(
      harness.manager.findContactByPhone(id, '84901234567'),
    ).rejects.toMatchObject({ status: 429 });
    expect(findUser).toHaveBeenCalledTimes(10);
  });

  it('calls zca-js sendFriendRequest only through the explicit method', async () => {
    const harness = createHarness();
    const { api, sendFriendRequest } = createApi();
    harness.client.login.mockResolvedValue(api);
    sendFriendRequest.mockResolvedValue('');
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );

    await expect(
      harness.manager.sendFriendRequest(
        '11111111-1111-4111-8111-111111111111',
        '123456789',
        'Xin chào',
      ),
    ).resolves.toBe('sent');
    expect(sendFriendRequest).toHaveBeenCalledWith('Xin chào', '123456789');
  });

  it('treats zca-js code 222 as a successful acceptance', async () => {
    const harness = createHarness();
    const { api, sendFriendRequest } = createApi();
    const accepted = new ZaloApiError('incoming request', 222);
    harness.client.login.mockResolvedValue(api);
    sendFriendRequest.mockRejectedValue(accepted);
    await harness.manager.restore(
      'user-a',
      '11111111-1111-4111-8111-111111111111',
      credentials,
      harness.lifecycle,
    );

    await expect(
      harness.manager.sendFriendRequest(
        '11111111-1111-4111-8111-111111111111',
        '123456789',
        'Xin chào',
      ),
    ).resolves.toBe('accepted_their_request');
  });
});
