/**
 * Debug utility: given a username, prints every Facebook token this user
 * holds, decrypted.
 *
 * Covers both token stores:
 *  - `facebook_tokens` (legacy, one user-level token per user)
 *  - `facebook_connections` + `facebook_page_access_connections` (OAuth
 *    login identity + one page token per connected Page)
 *
 * This prints live secrets to stdout — run it only against a trusted
 * terminal/log, never pipe its output anywhere shared.
 *
 *   npm run facebook:list-tokens -- <username>
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';

async function main(): Promise<number> {
  const username = process.argv[2];
  if (!username) {
    console.error('Usage: npm run facebook:list-tokens -- <username>');
    return 1;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  let exitCode = 0;

  try {
    const prisma = app.get(PrismaService);
    const tokenEncryption = app.get(TokenEncryptionService);

    const user = await prisma.user.findUnique({
      where: { username },
      select: { id: true, username: true, email: true },
    });
    if (!user) {
      console.error(`No user found with username "${username}"`);
      return 1;
    }
    console.log(`User: ${user.username} (${user.id}, ${user.email})`);

    const decryptOrError = (payload: string): string => {
      try {
        return tokenEncryption.decrypt(payload);
      } catch (error) {
        exitCode = 1;
        return `<could not decrypt: ${
          error instanceof Error ? error.message : String(error)
        }>`;
      }
    };

    const legacyToken = await prisma.facebookToken.findUnique({
      where: { userId: user.id },
    });
    console.log('\n-- Legacy user token (facebook_tokens) --');
    if (!legacyToken) {
      console.log('  (none)');
    } else {
      console.log(`  type: ${legacyToken.tokenType}`);
      console.log(`  valid: ${legacyToken.isValid}`);
      console.log(
        `  expiresAt: ${legacyToken.expiresAt?.toISOString() ?? 'never'}`,
      );
      console.log(`  fbUserId: ${legacyToken.fbUserId ?? '(none)'}`);
      console.log(
        `  accessToken: ${decryptOrError(legacyToken.userAccessToken)}`,
      );
    }

    const connections = await prisma.facebookConnection.findMany({
      where: { userId: user.id },
      include: { pageConnections: { include: { page: true } } },
    });
    console.log('\n-- OAuth connections (facebook_connections) --');
    if (connections.length === 0) {
      console.log('  (none)');
    }
    for (const connection of connections) {
      console.log(
        `  connection ${connection.id} — ${connection.facebookName} (fb user ${connection.facebookUserId}), status: ${connection.status}`,
      );
      console.log(
        `    accessToken: ${decryptOrError(connection.accessTokenEncrypted)}`,
      );
      if (connection.pageConnections.length === 0) {
        console.log('    pages: (none)');
        continue;
      }
      for (const pageConnection of connection.pageConnections) {
        console.log(
          `    page ${pageConnection.page.name} (${pageConnection.page.facebookPageId}), status: ${pageConnection.status}`,
        );
        console.log(
          `      pageToken: ${
            pageConnection.pageTokenEncrypted
              ? decryptOrError(pageConnection.pageTokenEncrypted)
              : '(none)'
          }`,
        );
      }
    }

    return exitCode;
  } finally {
    await app.close();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
