import { ZaloBulkAdapter } from './zalo-bulk.adapter';

const originalEnv = process.env;
afterEach(() => {
  process.env = originalEnv;
});
function fixture() {
  process.env = {
    ...originalEnv,
    NODE_ENV: 'development',
    DATABASE_URL:
      'mysql://demo:demo@localhost:3306/martech100_compare_20261201',
    ZALO_BULK_LOCAL_DEMO: 'true',
  };
  const prisma = {
    zaloFriend: {
      findFirst: jest
        .fn()
        .mockImplementation(async ({ where }) =>
          where.profile.equals === '+84900000001'
            ? { zaloUserId: '99984900000001', name: '[DEMO] Khách đã lưu' }
            : null,
        ),
    },
    zaloPersonalConnection: {
      findFirst: jest.fn().mockResolvedValue({
        status: 'EXPIRED',
        connectionId: null,
        externalUserId: 'local-zalo-bulk-demo-v1:owner:1',
      }),
    },
  };
  const connector = {
    getConnectionStatus: jest.fn(),
    findContactByPhone: jest.fn(),
  };
  const sync = { ensureDirectConversation: jest.fn(), sendMessage: jest.fn() };
  const adapter = new ZaloBulkAdapter(
    prisma as never,
    connector as never,
    sync as never,
  );
  return { adapter, prisma, connector, sync };
}
it('simulates an owned demo account without a Zalo session or any external send', async () => {
  const f = fixture();
  const session = await f.adapter.ready('owner', 'demo');
  expect(f.prisma.zaloPersonalConnection.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: 'demo', userId: 'owner' } }),
  );
  expect(await f.adapter.lookup(session, '+84900000001')).toMatchObject({
    userId: '99984900000001',
    displayName: '[DEMO] Khách đã lưu',
  });
  expect(f.prisma.zaloFriend.findFirst).toHaveBeenCalledWith({
    where: {
      accountId: 'demo',
      account: { userId: 'owner' },
      profile: { path: '$.phoneNumber', equals: '+84900000001' },
    },
    select: { zaloUserId: true, name: true },
  });
  expect(await f.adapter.lookup(session, '+84900000000')).toBeNull();
  await f.adapter.prepare('demo', 'local-demo-84900000001', 'Demo');
  expect(
    await f.adapter.send(
      'owner',
      'demo',
      'local-demo-84900000001',
      'Demo message',
    ),
  ).toMatchObject({ messageId: expect.stringMatching(/^local-demo-/) });
  expect(f.connector.getConnectionStatus).not.toHaveBeenCalled();
  expect(f.connector.findContactByPhone).not.toHaveBeenCalled();
  expect(f.sync.ensureDirectConversation).not.toHaveBeenCalled();
  expect(f.sync.sendMessage).not.toHaveBeenCalled();
});
it.each([
  { NODE_ENV: 'production' },
  {
    DATABASE_URL:
      'mysql://demo:demo@db.example.com:3306/martech100_compare_20261201',
  },
  { DATABASE_URL: 'mysql://demo:demo@localhost:3306/production' },
  { ZALO_BULK_LOCAL_DEMO: 'false' },
])(
  'refuses demo execution outside the opted-in local database: %j',
  async (patch) => {
    const f = fixture();
    process.env = { ...process.env, ...patch };
    await expect(f.adapter.ready('owner', 'demo')).rejects.toThrow();
    expect(f.connector.getConnectionStatus).not.toHaveBeenCalled();
    expect(f.sync.sendMessage).not.toHaveBeenCalled();
  },
);
it('rejects forged demo sessions and a different sender owner', async () => {
  const f = fixture();
  await expect(
    f.adapter.lookup('local-zalo-bulk-demo:unknown', '+84900000001'),
  ).rejects.toThrow();
  await f.adapter.ready('owner', 'demo');
  await expect(
    f.adapter.send('another-owner', 'demo', 'target', 'text'),
  ).rejects.toThrow();
  expect(f.sync.sendMessage).not.toHaveBeenCalled();
});
it('does not fall through to real sends when the demo flag is disabled mid-campaign', async () => {
  const f = fixture();
  await f.adapter.ready('owner', 'demo');
  process.env.ZALO_BULK_LOCAL_DEMO = 'false';
  await expect(
    f.adapter.send('owner', 'demo', 'target', 'text'),
  ).rejects.toThrow();
  expect(f.sync.sendMessage).not.toHaveBeenCalled();
});

it('blocks every real bulk connector path while local demo mode is active', async () => {
  const f = fixture();
  f.prisma.zaloPersonalConnection.findFirst.mockResolvedValue({
    externalUserId: 'real-zalo-user',
    connectionId: 'real-session',
    status: 'CONNECTED',
  });
  await expect(f.adapter.ready('owner', 'real')).rejects.toThrow();
  await expect(
    f.adapter.lookup('real-session', '+84900000001'),
  ).rejects.toThrow();
  await expect(f.adapter.prepare('real', 'target', 'Name')).rejects.toThrow();
  await expect(
    f.adapter.send('owner', 'real', 'target', 'text'),
  ).rejects.toThrow();
  expect(f.connector.getConnectionStatus).not.toHaveBeenCalled();
  expect(f.connector.findContactByPhone).not.toHaveBeenCalled();
  expect(f.sync.sendMessage).not.toHaveBeenCalled();
});
