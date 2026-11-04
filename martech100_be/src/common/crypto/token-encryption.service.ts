import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/** Main's AES-256-GCM and hex key/encoding; new writes add a v1 prefix.
 * Historical three-part encrypted values remain readable without rewriting data.
 */
@Injectable()
export class TokenEncryptionService {
  private readonly key: Buffer;

  constructor(config: ConfigService) {
    const key = config.get<string>('encryption.tokenKey') ?? '';
    if (!/^[a-fA-F0-9]{64}$/.test(key)) {
      throw new Error('TOKEN_ENCRYPTION_KEY must be a 64-character hex string');
    }
    this.key = Buffer.from(key, 'hex');
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);
    return [
      'v1',
      iv.toString('hex'),
      cipher.getAuthTag().toString('hex'),
      ciphertext.toString('hex'),
    ].join(':');
  }

  decrypt(payload: string): string {
    try {
      const parts = payload.split(':');
      if (parts[0] === 'v1') parts.shift();
      if (parts.length !== 3) throw new Error('Invalid format');
      const [iv, tag, data] = parts;
      if (
        !/^[a-fA-F0-9]{24}$/.test(iv) ||
        !/^[a-fA-F0-9]{32}$/.test(tag) ||
        !/^(?:[a-fA-F0-9]{2})+$/.test(data)
      ) {
        throw new Error('Invalid encoding');
      }
      const decipher = createDecipheriv(
        'aes-256-gcm',
        this.key,
        Buffer.from(iv, 'hex'),
      );
      decipher.setAuthTag(Buffer.from(tag, 'hex'));
      return Buffer.concat([
        decipher.update(Buffer.from(data, 'hex')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException(
        'Stored Facebook credential cannot be decrypted',
      );
    }
  }
}
