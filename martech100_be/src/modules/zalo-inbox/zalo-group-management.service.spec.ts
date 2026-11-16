import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import {
  ZaloGroupManagementService,
  validateGroupAvatar,
} from './zalo-group-management.service';
import {
  CreateZaloGroupDto,
  ZaloGroupAvatarDto,
} from './dto/manage-zalo-group.dto';

const account = {
  id: 'account-a',
  connectionId: 'session-a',
  status: 'CONNECTED',
  externalUserId: '100',
};
const group = {
  groupId: '200',
  creatorId: '100',
  adminIds: ['101'],
  name: 'Nhóm thật',
  avatarUrl: 'https://cdn.example/avatar.jpg',
  totalMembers: 3,
  members: [{ userId: '100', displayName: 'Chủ nhóm', avatarUrl: null }],
};
function build() {
  const saved = new Map<string, any>();
  const prisma = {
    zaloPersonalConnection: { findFirst: jest.fn().mockResolvedValue(account) },
    zaloFriend: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ zaloUserId: '102' }, { zaloUserId: '103' }]),
    },
    zaloConversation: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'conversation',
        threadId: '200',
        threadType: 'GROUP',
        account,
      }),
      upsert: jest.fn().mockResolvedValue({ id: 'conversation' }),
    },
    zaloInboxAction: {
      findUnique: jest.fn(
        async ({ where }) =>
          saved.get(where.ownerId_requestId.requestId) ?? null,
      ),
      create: jest.fn(async ({ data }) => {
        if (saved.has(data.requestId)) throw { code: 'P2002' };
        saved.set(data.requestId, { ...data, createdAt: new Date(), updatedAt: new Date() });
        return data;
      }),
      update: jest.fn(async ({ where, data }) => {
        const id = where.ownerId_requestId.requestId;
        const updated = { ...saved.get(id), ...data };
        saved.set(id, updated);
        return updated;
      }),
      updateMany: jest.fn(async ({ where, data }) => {
        const row = saved.get(where.requestId);
        if (!row || row.ownerId !== where.ownerId || row.status !== where.status || row.updatedAt !== where.updatedAt) return { count: 0 };
        saved.set(where.requestId, { ...row, ...data });
        return { count: 1 };
      }),
    },
  };
  const connector = {
    listGroups: jest.fn().mockResolvedValue([{threadId:'200',displayName:'Nhóm mới'}]),
    fetchConversationProfile: jest
      .fn()
      .mockResolvedValue({ threadType: 'GROUP', group }),
    mutateGroup: jest.fn().mockResolvedValue({
      groupId: '200',
      succeededMemberIds: ['102'],
      failedMemberIds: [],
    }),
  };
  const members = { remember: jest.fn(), invalidate: jest.fn() };
  const events = { emit: jest.fn() };
  const actions = new ZaloInboxActionsService(prisma as never, {} as never);
  const service = new ZaloGroupManagementService(
    prisma as never,
    connector as never,
    actions,
    members as never,
    events as never,
  );
  return { service, prisma, connector, members, events, actions };
}
const create = {
  sourceAccountId: 'account-a',
  name: 'Nhóm mới',
  memberIds: ['102'],
  requestId: 'request',
  confirm: true,
};

describe('Zalo group management', () => {
  afterEach(() => jest.useRealTimers());

  it('reconciles only an exact owner/member/time match without creating again', async () => {
    const h=build();
    h.connector.mutateGroup.mockRejectedValueOnce(new Error('unknown result'));
    await expect(h.service.create('owner',create)).rejects.toThrow();
    h.connector.fetchConversationProfile.mockResolvedValue({threadType:'GROUP',group:{...group,name:create.name,createdAt:Date.now(),members:[...group.members,{userId:'102'}],totalMembers:2}} as never);
    const result = await h.service.reconcile('owner',create);
    expect(result).toMatchObject({status:'SUCCESS',result:{confirmed:true,conversationId:'conversation',reconciled:true}});
    expect(h.connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it('never declares a same-name old group successful or missing groups failed', async () => {
    const h=build();
    h.connector.mutateGroup.mockRejectedValueOnce(new Error('unknown result'));
    await expect(h.service.create('owner',create)).rejects.toThrow();
    h.connector.fetchConversationProfile.mockResolvedValue({threadType:'GROUP',group:{...group,createdAt:1}} as never);
    await expect(h.service.reconcile('owner',create)).resolves.toMatchObject({status:'UNCERTAIN',result:{errorCode:'GROUP_NOT_VERIFIED'}});
    h.connector.listGroups.mockResolvedValue([]);
    await expect(h.service.reconcile('owner',create)).resolves.toMatchObject({status:'UNCERTAIN'});
    expect(h.connector.mutateGroup).toHaveBeenCalledTimes(1);
    expect(h.prisma.zaloConversation.upsert).not.toHaveBeenCalled();
  });

  it('rejects reconciliation with altered payload before reading provider', async () => {
    const h=build();h.connector.mutateGroup.mockRejectedValueOnce(new Error('unknown result'));
    await expect(h.service.create('owner',create)).rejects.toThrow();
    await expect(h.service.reconcile('owner',{...create,name:'different'})).rejects.toBeInstanceOf(ConflictException);
    expect(h.connector.listGroups).not.toHaveBeenCalled();
  });

  it('reports why a missing group cannot be reconciled without inferring failure', async () => {
    const h = build();
    h.connector.mutateGroup.mockRejectedValueOnce(new Error('unknown result'));
    await expect(h.service.create('owner', create)).rejects.toThrow();
    h.connector.listGroups.mockResolvedValue([]);
    await expect(h.service.actionStatus('owner', create.requestId)).resolves.toMatchObject({
      status: 'UNCERTAIN', result: { errorCode: 'GROUP_NOT_VERIFIED', reconciliation: { totalGroups: 0, namedCandidates: 0 } },
    });
    expect(h.connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it('records a late explicit provider rejection after the HTTP deadline', async () => {
    jest.useFakeTimers();
    try {
      const h = build();
      let reject!: (reason: unknown) => void;
      h.connector.mutateGroup.mockReturnValueOnce(new Promise((_resolve, r) => { reject = r; }));
      const first = h.service.create('owner', create);
      const timedOut = expect(first).rejects.toBeInstanceOf(ServiceUnavailableException);
      await jest.advanceTimersByTimeAsync(20001);
      await timedOut;
      reject(new ServiceUnavailableException({ code: 'GROUP_PROVIDER_REJECTED', providerRejected: true, providerCode: 166 }));
      await jest.advanceTimersByTimeAsync(0);
      await expect(h.service.actionStatus('owner', create.requestId)).resolves.toMatchObject({
        status: 'FAILED', result: { providerRejected: true, providerCode: 166 },
      });
      expect(h.connector.mutateGroup).toHaveBeenCalledTimes(1);
    } finally { jest.useRealTimers(); }
  });

  it('validates all selected members in one source-account-scoped query before provider calls', async () => {
    const h = build();
    h.prisma.zaloFriend.findMany.mockResolvedValue([]);
    await expect(h.service.create('owner', create)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(h.prisma.zaloFriend.findMany).toHaveBeenCalledWith({
      where: {
        accountId: 'account-a',
        account: { userId: 'owner' },
        zaloUserId: { in: ['102'] },
      },
      select: { zaloUserId: true },
    });
    expect(h.connector.mutateGroup).not.toHaveBeenCalled();
    expect(h.prisma.zaloInboxAction.create).not.toHaveBeenCalled();
    expect(h.prisma.zaloConversation.upsert).not.toHaveBeenCalled();
  });

  it.each([
    ['100'],
    ['0'],
    ['102', '102'],
    Array.from({ length: 51 }, (_, i) => String(i + 200)),
  ])(
    'rejects self, invalid or excessive member lists before mutation (%j)',
    async (...ids) => {
      const h = build();
      await expect(
        h.service.create('owner', { ...create, memberIds: ids }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(h.connector.mutateGroup).not.toHaveBeenCalled();
    },
  );

  it('replays the same payload without revalidating changed contacts or creating again', async () => {
    const h = build();
    await h.service.create('owner', { ...create, memberIds: ['102', '103'] });
    h.prisma.zaloFriend.findMany.mockResolvedValue([]);
    await expect(
      h.service.create('owner', { ...create, memberIds: ['102', '103'] }),
    ).resolves.toMatchObject({
      confirmed: true,
      conversationId: 'conversation',
    });
    expect(h.connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it('respects the actual maximum returned by the provider before adding members', async () => {
    const h = build();
    h.connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group: { ...group, maxMembers: 3 },
    } as never);
    await expect(
      h.service.changeMembers(
        'owner',
        'conversation',
        { requestId: 'r-limit', confirm: true, memberIds: ['102'] },
        'ADD',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(h.connector.mutateGroup).not.toHaveBeenCalled();
  });

  it('preserves provider confirmation if Inbox persistence fails and blocks duplicate creation', async () => {
    const h = build();
    h.prisma.zaloConversation.upsert.mockRejectedValue(
      new Error('database unavailable'),
    );
    await expect(h.service.create('owner', create)).rejects.toMatchObject({
      response: expect.objectContaining({
        code: 'GROUP_SYNC_FAILED',
        confirmed: true,
        groupId: '200',
      }),
    });
    await expect(
      h.actions.status('owner', create.requestId),
    ).resolves.toMatchObject({
      status: 'UNCERTAIN',
      result: {
        confirmed: true,
        groupId: '200',
        conversationId: null,
        syncStatus: 'SYNC_PENDING',
      },
    });
    await expect(h.service.create('owner', create)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(h.connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it.each(['GRANT_ADMIN', 'REVOKE_ADMIN'] as const)(
    'allows only owner to %s for verified current members',
    async (action) => {
      const { service, connector } = build();
      const dto = { requestId: 'r1', confirm: true, memberIds: ['101'] };
      connector.fetchConversationProfile.mockResolvedValue({
        threadType: 'GROUP',
        group: {
          ...group,
          members: [
            ...group.members,
            { userId: '101', displayName: null, avatarUrl: null },
          ],
        },
      });
      await expect(
        service.changeMembers('owner', 'conversation', dto, action),
      ).resolves.toMatchObject({ confirmed: true, action });
      expect(connector.mutateGroup).toHaveBeenCalledWith('session-a', {
        action,
        groupId: '200',
        memberIds: ['101'],
      });
      connector.mutateGroup.mockClear();
      connector.fetchConversationProfile.mockResolvedValue({
        threadType: 'GROUP',
        group: { ...group, creatorId: '999', adminIds: ['100'] },
      });
      await expect(
        service.changeMembers(
          'owner',
          'conversation',
          { ...dto, requestId: 'r2' },
          action,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      connector.fetchConversationProfile.mockResolvedValue({
        threadType: 'GROUP',
        group,
      });
      for (const id of ['100', 'unknown']) {
        await expect(
          service.changeMembers(
            'owner',
            'conversation',
            {
              ...dto,
              requestId: id,
              memberIds: [id],
            },
            action,
          ),
        ).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(connector.mutateGroup).not.toHaveBeenCalled();
    },
  );

  it('permits deputy rename and member add, but denies member removal', async () => {
    const { service, connector } = build();
    connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group: { ...group, creatorId: '999', adminIds: ['100'] },
    });
    await service.rename('owner', 'conversation', {
      requestId: 'r1',
      confirm: true,
      name: 'Name',
    });
    connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group: { ...group, creatorId: '999', adminIds: [] },
    });
    await service.changeMembers(
      'owner',
      'conversation',
      { requestId: 'r2', confirm: true, memberIds: ['102'] },
      'ADD',
    );
    await expect(
      service.changeMembers(
        'owner',
        'conversation',
        { requestId: 'r3', confirm: true, memberIds: ['102'] },
        'REMOVE',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(connector.mutateGroup).toHaveBeenCalledTimes(2);
  });

  it('rejects reuse of requestId with a different payload', async () => {
    const { service, connector } = build();
    await service.create('owner', create);
    await expect(
      service.create('owner', { ...create, name: 'Different' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it('lets only one simultaneous identical request reach the provider', async () => {
    const { service, connector, prisma } = build();
    const results = await Promise.allSettled([
      service.create('owner', create),
      service.create('owner', create),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toEqual([
      expect.objectContaining({ reason: expect.any(ConflictException) }),
    ]);
    expect(connector.mutateGroup).toHaveBeenCalledTimes(1);
    expect(prisma.zaloConversation.upsert).toHaveBeenCalledTimes(1);
    await service.create('owner', create);
    expect(connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it('serializes same-group changes and deduplicates concurrent identical requests', async () => {
    const { service, connector } = build();
    let resolve!: (value: {
      groupId: string;
      succeededMemberIds: string[];
      failedMemberIds: string[];
    }) => void;
    const pending = new Promise<{
      groupId: string;
      succeededMemberIds: string[];
      failedMemberIds: string[];
    }>((r) => {
      resolve = r;
    });
    connector.mutateGroup.mockReturnValueOnce(pending);
    const dto = { requestId: 'r1', confirm: true, name: 'Name' };
    const first = service.rename('owner', 'conversation', dto);
    await new Promise<void>((r) => setImmediate(r));
    await expect(
      service.rename('owner', 'conversation', dto),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.rename('owner', 'conversation', { ...dto, requestId: 'r2' }),
    ).rejects.toBeInstanceOf(ConflictException);
    resolve({ groupId: '200', succeededMemberIds: [], failedMemberIds: [] });
    await first;
    await service.rename('owner', 'conversation', { ...dto, requestId: 'r2' });
    expect(connector.mutateGroup).toHaveBeenCalledTimes(2);
  });

  it('keeps group locked after timeout until upstream settles and never replays uncertain requests', async () => {
    jest.useFakeTimers();
    const { service, connector, prisma } = build();
    let resolve!: (value: {
      groupId: string;
      succeededMemberIds: string[];
      failedMemberIds: string[];
    }) => void;
    connector.mutateGroup.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const first = service.create('owner', create);
    const rejected = expect(first).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await jest.advanceTimersByTimeAsync(20001);
    await rejected;
    await expect(
      service.create('owner', { ...create, requestId: 'r2' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(service.create('owner', create)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.zaloConversation.upsert).not.toHaveBeenCalled();
    resolve({ groupId: '200', succeededMemberIds: [], failedMemberIds: [] });
    await jest.advanceTimersByTimeAsync(0);
    await expect(service.actionStatus('owner', create.requestId)).resolves.toMatchObject({ status: 'SUCCESS', result: { groupId: '200', conversationId: 'conversation' } });
    expect(prisma.zaloInboxAction.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'UNCERTAIN' } }),
    );
    await service.create('owner', { ...create, requestId: 'r2' });
    expect(connector.mutateGroup).toHaveBeenCalledTimes(2);
  });

  it('rejects incorrect group confirmation and does not update caches or DB', async () => {
    const { service, connector, prisma, members, events } = build();
    connector.mutateGroup.mockResolvedValue({
      groupId: 'wrong',
      succeededMemberIds: [],
      failedMemberIds: [],
    });
    await expect(
      service.rename('owner', 'conversation', {
        requestId: 'r1',
        confirm: true,
        name: 'Name',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(prisma.zaloConversation.upsert).not.toHaveBeenCalled();
    expect(members.remember).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });

  it('creates only after provider confirmation, syncs metadata, and replays without another creation', async () => {
    const { service, connector, prisma, members } = build();
    const first = await service.create('owner', create);
    const replay = await service.create('owner', create);
    expect(first).toEqual(replay);
    expect(first).toMatchObject({
      confirmed: true,
      syncStatus: 'SYNCED',
      sourceAccountId: 'account-a',
      groupId: '200',
    });
    expect(connector.mutateGroup).toHaveBeenCalledTimes(1);
    expect(connector.mutateGroup).toHaveBeenCalledWith('session-a', {
      action: 'CREATE',
      name: 'Nhóm mới',
      memberIds: ['102'],
    });
    expect(
      prisma.zaloConversation.upsert.mock.invocationCallOrder[0],
    ).toBeGreaterThan(connector.mutateGroup.mock.invocationCallOrder[0]);
    expect(members.remember).toHaveBeenCalledWith(
      'owner',
      'account-a',
      '200',
      group.members,
      3,
      group,
    );
  });

  it.each(['ADD', 'REMOVE'] as const)(
    'handles %s and partial member failures without inventing success',
    async (action) => {
      const { service, connector } = build();
      connector.mutateGroup.mockResolvedValue({
        groupId: '200',
        succeededMemberIds: ['102'],
        failedMemberIds: ['103'],
      });
      const result = await service.changeMembers(
        'owner',
        'conversation',
        { requestId: 'request', confirm: true, memberIds: ['102', '103'] },
        action,
      );
      expect(result).toMatchObject({
        partial: true,
        succeededMemberIds: ['102'],
        failedMemberIds: ['103'],
      });
      expect(connector.mutateGroup).toHaveBeenCalledWith('session-a', {
        action,
        groupId: '200',
        memberIds: ['102', '103'],
      });
    },
  );

  it('renames without touching message records', async () => {
    const { service, connector, events } = build();
    await service.rename('owner', 'conversation', {
      requestId: 'request',
      confirm: true,
      name: 'Tên mới',
    });
    expect(connector.mutateGroup).toHaveBeenCalledWith('session-a', {
      action: 'RENAME',
      groupId: '200',
      name: 'Tên mới',
    });
    expect(events.emit).toHaveBeenCalledWith(
      'owner',
      'conversation:update',
      expect.objectContaining({ conversationId: 'conversation' }),
    );
  });

  it('rejects management by a member and removal of creator before provider mutation', async () => {
    const { service, connector } = build();
    connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group: { ...group, creatorId: '999', adminIds: [] },
    });
    await expect(
      service.rename('owner', 'conversation', {
        requestId: 'r1',
        confirm: true,
        name: 'Tên mới',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group,
    });
    await expect(
      service.changeMembers(
        'owner',
        'conversation',
        { requestId: 'r2', confirm: true, memberIds: ['100'] },
        'REMOVE',
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(connector.mutateGroup).not.toHaveBeenCalled();
  });

  it('rejects offline and foreign-account requests without any provider call', async () => {
    const { service, prisma, connector } = build();
    prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
      ...account,
      status: 'DISCONNECTED',
    });
    await expect(service.create('owner', create)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    prisma.zaloPersonalConnection.findFirst.mockResolvedValue(null);
    await expect(service.create('other-owner', create)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(prisma.zaloPersonalConnection.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'account-a', userId: 'other-owner' },
      }),
    );
    expect(connector.mutateGroup).not.toHaveBeenCalled();
  });

  it('retains existing group data when provider fails and blocks blind retry', async () => {
    const { service, connector, prisma } = build();
    connector.mutateGroup.mockRejectedValue(
      new Error('private upstream message'),
    );
    await expect(service.create('owner', create)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(service.create('owner', create)).rejects.toThrow(
      'không tự gửi lại',
    );
    expect(prisma.zaloConversation.upsert).not.toHaveBeenCalled();
    expect(connector.mutateGroup).toHaveBeenCalledTimes(1);
  });

  it('reports confirmed action but metadata pending on refresh failure', async () => {
    const { service, connector, members } = build();
    connector.fetchConversationProfile.mockRejectedValue(new Error('offline'));
    expect(await service.create('owner', create)).toMatchObject({
      confirmed: true,
      syncStatus: 'METADATA_PENDING',
    });
    expect(members.invalidate).toHaveBeenCalledWith(
      'owner',
      'account-a',
      '200',
    );
  });

  it('does not act on a personal conversation or unknown group permissions', async () => {
    const { service, connector, prisma } = build();
    prisma.zaloConversation.findFirst.mockResolvedValue({
      threadType: 'USER',
      account,
    });
    await expect(
      service.rename('owner', 'conversation', {
        requestId: 'r',
        name: 'Tên',
        confirm: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    prisma.zaloConversation.findFirst.mockResolvedValue({
      threadType: 'GROUP',
      threadId: '200',
      account,
    });
    connector.fetchConversationProfile.mockResolvedValue({
      threadType: 'GROUP',
      group: { ...group, creatorId: null },
    });
    await expect(
      service.rename('owner', 'conversation', {
        requestId: 'r',
        name: 'Tên',
        confirm: true,
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(connector.mutateGroup).not.toHaveBeenCalled();
  });

  it('searches candidates only within the authorized source account', async () => {
    const { service, prisma } = build();
    await service.candidates('owner', {
      sourceAccountId: 'account-a',
      q: 'Nguyễn',
      page: 1,
      limit: 20,
    });
    expect(prisma.zaloFriend.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          accountId: 'account-a',
          account: { userId: 'owner' },
        }),
        take: 21,
      }),
    );
  });

  it('validates member IDs, confirmation and trimmed name', async () => {
    const good = plainToInstance(CreateZaloGroupDto, {
      sourceAccountId: '00000000-0000-4000-8000-000000000001',
      requestId: '00000000-0000-4000-8000-000000000002',
      name: ' Nhóm ',
      memberIds: ['123'],
      confirm: true,
    });
    expect(await validate(good)).toHaveLength(0);
    expect(good.name).toBe('Nhóm');
    good.memberIds = ['123', '123'];
    good.confirm = false;
    good.name = ' ';
    expect((await validate(good)).length).toBeGreaterThan(0);
    const avatar = plainToInstance(ZaloGroupAvatarDto, {
      requestId: good.requestId,
      confirm: 'true',
    });
    expect(await validate(avatar)).toHaveLength(0);
  });

  it('uploads validated JPEG bytes without trusting client dimensions or paths', async () => {
    const { service, connector } = build();
    const buffer = Buffer.from([
      255, 216, 255, 192, 0, 11, 8, 0, 16, 0, 32, 1, 1, 0x11, 0, 255, 217,
    ]);
    const file = { buffer, originalname: 'avatar.jpg', mimetype: 'image/jpeg' };
    expect(validateGroupAvatar(file)).toMatchObject({ width: 32, height: 16 });
    await service.avatar('owner', 'conversation', 'request', file);
    expect(connector.mutateGroup).toHaveBeenCalledWith('session-a', {
      action: 'AVATAR',
      groupId: '200',
      image: buffer,
      width: 32,
      height: 16,
    });
    expect(() =>
      validateGroupAvatar({ ...file, originalname: '../avatar.jpg' }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateGroupAvatar({ ...file, mimetype: 'image/png' }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateGroupAvatar({ ...file, buffer: Buffer.from('not an image') }),
    ).toThrow(BadRequestException);
  });
});
