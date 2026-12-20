import { createHash, randomBytes } from 'crypto';

/** Opaque, high-entropy refresh token — not a JWT, since validity is checked against the DB row, not decoded. */
export function generateRefreshToken(): string {
  return randomBytes(48).toString('hex');
}

/** Only the hash is ever persisted, so a DB leak alone can't be replayed as a live token. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
