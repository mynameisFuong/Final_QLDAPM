import { BadRequestException } from '@nestjs/common';
import {
  TikTokPublicChannelService,
  usernameFromTikTokChannelUrl,
} from './tiktok-public-channel.service';

describe('TikTok public channel URL', () => {
  it.each([
    ['https://www.tiktok.com/@therock', 'therock'],
    ['https://tiktok.com/@mci.solutions/', 'mci.solutions'],
    ['https://m.tiktok.com/@channel_01', 'channel_01'],
    ['@therock', 'therock'],
    ['mci.solutions', 'mci.solutions'],
  ])('extracts a username from %s', (url, expected) => {
    expect(usernameFromTikTokChannelUrl(url)).toBe(expected);
  });

  it.each([
    '',
    '@bad!name',
    'http://www.tiktok.com/@therock',
    'https://tiktok.com.evil.example/@therock',
    'https://www.tiktok.com/@therock/video/123',
    'https://www.tiktok.com/',
  ])('rejects unsafe or non-channel URL %s', (url) => {
    expect(() => usernameFromTikTokChannelUrl(url)).toThrow(
      BadRequestException,
    );
  });
});

it('adds a public channel alongside an existing OAuth account for the same member', async () => {
  const oauth = {
    openId: 'oauth-id',
    connectionType: 'OAUTH',
    connectedById: 'member',
    orgId: 'org',
    displayName: 'Creator',
  };
  const rows = new Map<string, object>([[oauth.openId, { ...oauth }]]);
  const tx = {
    tikTokAccount: {
      upsert: jest.fn(({ where, create, update }) => {
        const existing = rows.get(where.openId);
        const saved = existing
          ? { ...existing, ...update }
          : { ...create, connectedAt: new Date(), updatedAt: new Date() };
        rows.set(where.openId, saved);
        return saved;
      }),
    },
  };
  const runner = {
    channel: jest.fn().mockResolvedValue({
      profile: {
        username: 'creator',
        displayName: 'Creator',
        followerCount: null,
        followingCount: null,
        likesCount: null,
        videoCount: 0,
      },
      videos: [],
      storySyncComplete: false,
      truncated: false,
    }),
  };
  type Args = ConstructorParameters<typeof TikTokPublicChannelService>;
  const service = new TikTokPublicChannelService(
    {
      $transaction: (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as Args[0],
    runner as unknown as Args[1],
    { account: (id: string) => rows.get(id) } as unknown as Args[2],
  );
  for (const input of ['@creator', 'https://www.tiktok.com/@creator']) {
    const result = await service.connect(
      input,
      { id: 'member' } as Parameters<typeof service.connect>[1],
      'org',
    );
    expect(result.connectionType).toBe('PUBLIC_CRAWL');
    expect(rows.get(result.openId)).toMatchObject({
      orgId: 'org',
      connectedById: 'member',
    });
    expect(rows.get(oauth.openId)).toEqual(oauth);
    expect(rows.size).toBe(2);
  }
});
