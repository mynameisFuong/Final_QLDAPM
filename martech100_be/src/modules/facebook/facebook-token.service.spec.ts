import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookTokenService } from './facebook-token.service';
import { PageAction, PagePermissionService } from './page-permission.service';

describe('FacebookTokenService', () => {
  const key = Buffer.alloc(32, 7).toString('hex');
  const prisma = {
    facebookConnection: { findFirst: jest.fn() },
    facebookPageAccessConnection: { findFirst: jest.fn() },
    facebookPageResource: { findUnique: jest.fn() },
    facebookPage: { findUnique: jest.fn() },
  };
  const config = {
    getOrThrow: jest.fn(() => key),
    get: jest.fn((name: string) => {
      if (name === 'encryption.tokenKey') return key;
      if (name === 'facebook.legacyTokenFallbackEnabled') return true;
      if (name === 'facebook.legacyGraphApiToken') return 'legacy-token';
      return undefined;
    }),
  };
  const permissions = { assertAllowed: jest.fn() };
  let service: FacebookTokenService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new FacebookTokenService(
      prisma as unknown as PrismaService,
      config as unknown as ConfigService,
      permissions as unknown as PagePermissionService,
      new TokenEncryptionService(config as unknown as ConfigService),
    );
  });

  it('encrypts with authenticated randomized ciphertext and decrypts', () => {
    const first = service.encrypt('secret-token');
    const second = service.encrypt('secret-token');
    expect(first).not.toBe(second);
    expect(first).not.toContain('secret-token');
    expect(service.decrypt(first)).toBe('secret-token');
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = service.encrypt('secret-token');
    expect(() => service.decrypt(`${encrypted}tampered`)).toThrow();
  });

  it('fails closed for plaintext and malformed versioned ciphertext', () => {
    expect(() => service.decrypt('plaintext-token')).toThrow(
      'Stored Facebook credential cannot be decrypted',
    );
    expect(() => service.decrypt('v2:a:b:c')).toThrow(
      'Stored Facebook credential cannot be decrypted',
    );
    expect(() => service.decrypt('v1:malformed')).toThrow(
      'Stored Facebook credential cannot be decrypted',
    );
  });

  it('checks MARTECH permission before token lookup or legacy fallback', async () => {
    permissions.assertAllowed.mockRejectedValueOnce(new ForbiddenException());
    await expect(
      service.resolveCompatiblePageTokenForAction(
        'user-a',
        'page-a',
        PageAction.CREATE_POST,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.facebookPageAccessConnection.findFirst).not.toHaveBeenCalled();
    expect(config.get).not.toHaveBeenCalledWith('facebook.legacyGraphApiToken');
  });

  it('uses the configured legacy fallback only after authorization', async () => {
    permissions.assertAllowed.mockResolvedValueOnce(undefined);
    prisma.facebookPageAccessConnection.findFirst.mockResolvedValueOnce(null);
    prisma.facebookPageResource.findUnique.mockResolvedValueOnce(null);
    await expect(
      service.resolveCompatiblePageTokenForAction(
        'user-a',
        'page-a',
        PageAction.VIEW_PAGE,
      ),
    ).resolves.toBe('legacy-token');
    expect(permissions.assertAllowed).toHaveBeenCalledWith(
      'user-a',
      'page-a',
      PageAction.VIEW_PAGE,
    );
  });
});
