import { createCipheriv, createHash } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { decryptLegacyToken } from './import-tiktok-local';

describe('Legacy TikTok credential migration', () => {
  function legacy(secret: string) {
    const iv = Buffer.alloc(12, 1);
    const cipher = createCipheriv(
      'aes-256-gcm',
      createHash('sha256').update(secret).digest(),
      iv,
    );
    const encrypted = Buffer.concat([
      cipher.update('test-only-token'),
      cipher.final(),
    ]);
    return [
      'v1',
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      encrypted.toString('base64url'),
    ].join('.');
  }
  it('decrypts the existing frontend format and re-encrypts with the backend key', () => {
    const plaintext = decryptLegacyToken(
      legacy('legacy-test-secret'),
      'legacy-test-secret',
    );
    const crypto = new TokenEncryptionService({
      get: () => '11'.repeat(32),
    } as unknown as ConfigService);
    const persisted = crypto.encrypt(plaintext);
    expect(persisted).not.toContain(plaintext);
    expect(persisted.startsWith('v1:')).toBe(true);
    expect(crypto.decrypt(persisted)).toBe('test-only-token');
  });
  it('rejects the wrong encryption key instead of silently importing broken credentials', () => {
    expect(() =>
      decryptLegacyToken(legacy('legacy-test-secret'), 'wrong-key'),
    ).toThrow();
  });
});
