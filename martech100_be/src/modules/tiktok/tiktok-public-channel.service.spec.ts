import { BadRequestException } from '@nestjs/common';
import { usernameFromTikTokChannelUrl } from './tiktok-public-channel.service';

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
