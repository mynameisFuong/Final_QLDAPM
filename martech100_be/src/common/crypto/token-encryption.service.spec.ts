import { ConfigService } from '@nestjs/config';
import { TokenEncryptionService } from './token-encryption.service';

describe('TokenEncryptionService compatibility', () => {
  const config = { get: () => '07'.repeat(32) } as unknown as ConfigService;
  const service = new TokenEncryptionService(config);
  it('reads historical hex ciphertext and writes only versioned ciphertext', () => {
    const encoded = service.encrypt('historical-token');
    expect(encoded).toMatch(/^v1:/);
    expect(service.decrypt(encoded.substring(3))).toBe('historical-token');
    expect(service.decrypt(encoded)).toBe('historical-token');
    expect(service.encrypt('historical-token')).not.toBe(encoded);
  });
  it('rejects wrong keys, tampering, extra fields, malformed encodings and plaintext', () => {
    const encoded = service.encrypt('secret');
    const wrongKey = new TokenEncryptionService({
      get: () => '08'.repeat(32),
    } as unknown as ConfigService);
    expect(() => wrongKey.decrypt(encoded)).toThrow('cannot be decrypted');
    for (const value of [
      encoded + ':extra',
      encoded + 'z',
      encoded.replace('v1:', 'v2:'),
      'plaintext',
    ])
      expect(() => service.decrypt(value)).toThrow('cannot be decrypted');
    expect(
      () =>
        new TokenEncryptionService({
          get: () => 'z'.repeat(64),
        } as unknown as ConfigService),
    ).toThrow();
  });
});
