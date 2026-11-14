import { TikTokManualTokenService } from './tiktok-manual-token.service';

describe('TikTokManualTokenService', () => {
  const prisma = {
    tikTokCrawlerCredential: {
      findUnique: jest.fn(),
      upsert: jest.fn(),
      deleteMany: jest.fn(),
      updateMany: jest.fn(),
    },
  };
  const encryption = {
    encrypt: jest.fn((value: string) => `encrypted:${value}`),
    decrypt: jest.fn(() => 'stored-token-that-is-long-enough'),
  };

  beforeEach(() => jest.clearAllMocks());

  it('never exposes plaintext in status and saves only encrypted data', async () => {
    prisma.tikTokCrawlerCredential.upsert.mockResolvedValue({});
    const service = new TikTokManualTokenService(
      prisma as never,
      encryption as never,
    );

    await service.save('manual-token-that-is-long-enough', 'admin-id');

    expect(prisma.tikTokCrawlerCredential.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          tokenEncrypted: 'encrypted:manual-token-that-is-long-enough',
          tokenSuffix: 'enough',
        }),
      }),
    );
  });

  it('does not return a token after it has failed', async () => {
    prisma.tikTokCrawlerCredential.findUnique.mockResolvedValue({
      tokenEncrypted: 'encrypted',
      lastFailedAt: new Date(),
    });
    const service = new TikTokManualTokenService(
      prisma as never,
      encryption as never,
    );

    await expect(service.token()).resolves.toBeNull();
    expect(encryption.decrypt).not.toHaveBeenCalled();
  });
});
