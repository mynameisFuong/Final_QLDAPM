import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { YouTubeChannelConnectedWebhookEvent } from '../webhook-apps/events/youtube-channel-connected.webhook-event';
import { YouTubeChannelDisconnectedWebhookEvent } from '../webhook-apps/events/youtube-channel-disconnected.webhook-event';

describe('YouTube connection management', () => {
  const findMany = jest.fn();
  const count = jest.fn();
  const deleteMany = jest.fn();
  const findFirst = jest.fn();
  const deleteChannel = jest.fn();
  const transactionClient = {
    youTubeConnection: { findMany, count, deleteMany, findFirst },
    youTubeChannel: { delete: deleteChannel },
  };
  const prisma = {
    ...transactionClient,
    $transaction: jest.fn((callback: (client: typeof transactionClient) => unknown) => callback(transactionClient)),
  };
  const connectedEmit = jest.fn().mockResolvedValue(undefined);
  const disconnectedEmit = jest.fn().mockResolvedValue(undefined);
  const service = new YouTubeOAuthService(
    prisma as unknown as PrismaService,
    {} as TokenEncryptionService,
    { emit: connectedEmit } as unknown as YouTubeChannelConnectedWebhookEvent,
    { emit: disconnectedEmit } as unknown as YouTubeChannelDisconnectedWebhookEvent,
  );

  afterEach(() => jest.clearAllMocks());

  it('lists only the current user connections without exposing tokens', async () => {
    findMany.mockResolvedValue([{
      channelId: 'channel', createdAt: new Date('2026-10-07T00:00:00.000Z'),
      channel: { title: 'Test', thumbnailUrl: null, handle: '@test', subscriberCount: BigInt(1234) },
    }]);
    count.mockResolvedValue(21);
    const result = await service.listConnections('user', '1');
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user', revokedAt: null }, skip: 0, take: 20,
      select: expect.not.objectContaining({ refreshTokenEncrypted: true }),
    }));
    expect(result).toEqual({
      connections: [{ channelId: 'channel', title: 'Test', thumbnail: null, handle: '@test', subscribers: '1234', connectedAt: '2026-10-07T00:00:00.000Z' }],
      page: 1, total: 21, hasMore: true,
    });
  });

  it('deletes only the signed-in user connection, leaving channel data untouched', async () => {
    deleteMany.mockResolvedValue({ count: 1 });
    await expect(service.disconnectChannel('user', 'channel')).resolves.toEqual({ disconnected: true, channelId: 'channel' });
    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'user', channelId: 'channel', revokedAt: null } });
    expect(disconnectedEmit).toHaveBeenCalledWith('user', { channelId: 'channel' });
    deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.disconnectChannel('other', 'channel')).rejects.toBeInstanceOf(NotFoundException);
    expect(disconnectedEmit).toHaveBeenCalledTimes(1);
  });

  it('does not turn a successful disconnect into an error when webhook delivery fails', async () => {
    deleteMany.mockResolvedValue({ count: 1 });
    disconnectedEmit.mockRejectedValueOnce(new Error('receiver offline'));
    await expect(service.disconnectChannel('user', 'channel')).resolves.toEqual({ disconnected: true, channelId: 'channel' });
  });

  it('emits a connected event after storing the OAuth grant', async () => {
    const previous = {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      redirectUri: process.env.GOOGLE_REDIRECT_URI,
    };
    process.env.GOOGLE_CLIENT_ID = 'test-client';
    process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    process.env.GOOGLE_REDIRECT_URI = 'http://localhost:4000/api/v1/youtube/oauth/callback';
    const upsertChannel = jest.fn().mockResolvedValue({});
    const upsertConnection = jest.fn().mockResolvedValue({});
    const callbackPrisma = {
      youTubeOAuthState: {
        findUnique: jest.fn().mockResolvedValue({ id: 'state', userId: 'user', codeVerifierEncrypted: 'encrypted', expiresAt: new Date(Date.now() + 60_000) }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      $transaction: (callback: (tx: unknown) => Promise<unknown>) => callback({
        youTubeChannel: { upsert: upsertChannel },
        youTubeConnection: { upsert: upsertConnection },
      }),
    };
    const callbackService = new YouTubeOAuthService(
      callbackPrisma as unknown as PrismaService,
      { decrypt: jest.fn().mockReturnValue('verifier'), encrypt: jest.fn().mockReturnValue('encrypted-token') } as unknown as TokenEncryptionService,
      { emit: connectedEmit } as unknown as YouTubeChannelConnectedWebhookEvent,
      { emit: disconnectedEmit } as unknown as YouTubeChannelDisconnectedWebhookEvent,
    );
    const fetchSpy = jest.spyOn(global, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        access_token: 'token', refresh_token: 'refresh',
        scope: [
          'https://www.googleapis.com/auth/youtube.force-ssl',
          'https://www.googleapis.com/auth/youtube.upload',
          'https://www.googleapis.com/auth/youtube.readonly',
          'https://www.googleapis.com/auth/yt-analytics.readonly',
        ].join(' '),
      }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: 'channel', snippet: { title: 'Demo' } }] }), { status: 200 }));
    try {
      await expect(callbackService.handleCallback('code', 'state')).resolves.toEqual(['channel']);
      expect(upsertChannel).toHaveBeenCalledTimes(1);
      expect(upsertConnection).toHaveBeenCalledTimes(1);
      expect(connectedEmit).toHaveBeenCalledWith('user', { channelId: 'channel', title: 'Demo' });
    } finally {
      fetchSpy.mockRestore();
      for (const [key, value] of Object.entries({
        GOOGLE_CLIENT_ID: previous.clientId,
        GOOGLE_CLIENT_SECRET: previous.clientSecret,
        GOOGLE_REDIRECT_URI: previous.redirectUri,
      })) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('deletes channel data only for its connected user and when no other account is connected', async () => {
    findFirst.mockResolvedValue({ id: 'connection' });
    count.mockResolvedValue(0);
    deleteChannel.mockResolvedValue({ id: 'channel' });
    await expect(service.deleteChannelData('user', 'channel')).resolves.toEqual({ deleted: true, channelId: 'channel' });
    expect(findFirst).toHaveBeenCalledWith({ where: { userId: 'user', channelId: 'channel', revokedAt: null }, select: { id: true } });
    expect(count).toHaveBeenCalledWith({ where: { channelId: 'channel', userId: { not: 'user' } } });
    expect(deleteChannel).toHaveBeenCalledWith({ where: { id: 'channel' } });
  });

  it('refuses to delete data without ownership or when another account has a connection', async () => {
    findFirst.mockResolvedValue(null);
    await expect(service.deleteChannelData('user', 'channel')).rejects.toBeInstanceOf(NotFoundException);
    expect(deleteChannel).not.toHaveBeenCalled();
    findFirst.mockResolvedValue({ id: 'connection' });
    count.mockResolvedValue(1);
    await expect(service.deleteChannelData('user', 'channel')).rejects.toBeInstanceOf(ConflictException);
    expect(deleteChannel).not.toHaveBeenCalled();
  });
});
