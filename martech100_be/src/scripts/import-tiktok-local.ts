import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { createDecipheriv, createHash } from 'crypto';
import { readFile } from 'fs/promises';
import path from 'path';
import { parse } from 'dotenv';
import configuration from '../config/configuration';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';

// Do not load AppModule: importing old data must not start any provider sync cron.
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      expandVariables: true,
    }),
    PrismaModule,
  ],
  providers: [TokenEncryptionService],
})
class ImportModule {}

type LegacyAccount = {
  openId: string;
  unionId?: string;
  displayName: string;
  avatarUrl?: string;
  scopes: string[];
  encryptedAccessToken: string;
  encryptedRefreshToken: string;
  accessExpiresAt: string;
  refreshExpiresAt: string;
  connectedAt: string;
  updatedAt: string;
};
type LegacySnapshot = {
  openId: string;
  followerCount: number;
  capturedAt: string;
};

export function decryptLegacyToken(payload: string, secret: string) {
  const [version, iv, tag, encrypted] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !encrypted)
    throw new Error('Invalid legacy credential');
  const decipher = createDecipheriv(
    'aes-256-gcm',
    createHash('sha256').update(secret.trim()).digest(),
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}

async function main() {
  const option = process.argv.find((value) => value.startsWith('--frontend='));
  const frontend = path.resolve(
    option?.slice('--frontend='.length) || '../martech100_fe',
  );
  const env = parse(await readFile(path.join(frontend, '.env.local')));
  const secret = env.TIKTOK_TOKEN_ENCRYPTION_KEY || env.AUTH_SECRET;
  if (!secret || secret.trim().length < 16)
    throw new Error('Missing legacy encryption key');
  const accountFile = JSON.parse(
    await readFile(path.join(frontend, '.data/tiktok-accounts.json'), 'utf8'),
  ) as { version: number; accounts: LegacyAccount[] };
  if (accountFile.version !== 1 || !Array.isArray(accountFile.accounts))
    throw new Error('Invalid account store');
  const snapshotFile: { version: number; snapshots: LegacySnapshot[] } =
    await readFile(
      path.join(frontend, '.data/tiktok-follower-snapshots.json'),
      'utf8',
    )
      .then(
        (value) =>
          JSON.parse(value) as { version: number; snapshots: LegacySnapshot[] },
      )
      .catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return { version: 1, snapshots: [] };
        throw error;
      });
  if (snapshotFile.version !== 1 || !Array.isArray(snapshotFile.snapshots))
    throw new Error('Invalid snapshot store');
  const app = await NestFactory.createApplicationContext(ImportModule, {
    logger: false,
  });
  try {
    const prisma = app.get(PrismaService);
    const encryption = app.get(TokenEncryptionService);
    for (const account of accountFile.accounts) {
      const data = {
        openId: account.openId,
        unionId: account.unionId,
        displayName: account.displayName,
        avatarUrl: account.avatarUrl,
        scopes: account.scopes,
        accessToken: encryption.encrypt(
          decryptLegacyToken(account.encryptedAccessToken, secret),
        ),
        refreshToken: encryption.encrypt(
          decryptLegacyToken(account.encryptedRefreshToken, secret),
        ),
        accessExpiresAt: new Date(account.accessExpiresAt),
        refreshExpiresAt: new Date(account.refreshExpiresAt),
        connectedAt: new Date(account.connectedAt),
        updatedAt: new Date(account.updatedAt),
      };
      // Reruns never replace a newer backend credential with an older JSON token.
      const stored = await prisma.tikTokAccount.upsert({
        where: { openId: account.openId },
        create: data,
        update: {},
      });
      for (const snapshot of snapshotFile.snapshots.filter(
        (item) => item.openId === account.openId,
      )) {
        const capturedAt = new Date(snapshot.capturedAt);
        const date = new Date(capturedAt.toISOString().slice(0, 10));
        const previous = await prisma.tikTokFollowerSnapshot.findUnique({
          where: { accountId_date: { accountId: stored.id, date } },
        });
        if (!previous || previous.capturedAt < capturedAt) {
          const snapshotData = {
            followerCount: BigInt(snapshot.followerCount),
            capturedAt,
          };
          await prisma.tikTokFollowerSnapshot.upsert({
            where: { accountId_date: { accountId: stored.id, date } },
            create: { accountId: stored.id, date, ...snapshotData },
            update: snapshotData,
          });
        }
      }
      if (stored.followerCount === null && !stored.lastSyncedAt) {
        const latest = await prisma.tikTokFollowerSnapshot.findFirst({
          where: { accountId: stored.id },
          orderBy: { capturedAt: 'desc' },
        });
        if (latest)
          await prisma.tikTokAccount.update({
            where: { id: stored.id },
            data: { followerCount: latest.followerCount },
          });
      }
    }
    console.log(
      `Imported ${accountFile.accounts.length} TikTok account(s) and follower history. Source files preserved; credentials re-encrypted.`,
    );
  } finally {
    await app.close();
  }
}

if (require.main === module)
  main().catch(() => {
    console.error(
      'Import failed. Check DATABASE_URL, TOKEN_ENCRYPTION_KEY and the local JSON files. No credentials were logged.',
    );
    process.exitCode = 1;
  });
