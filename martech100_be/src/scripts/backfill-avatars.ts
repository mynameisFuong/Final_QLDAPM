/**
 * Re-fetches avatar URLs that were previously dropped or cut off because
 * `facebook_tokens.fb_avatar_url` / `facebook_pages.avatar_url` were
 * VARCHAR(191) and Facebook's CDN URLs (with signed query params) routinely
 * run longer than that. Both columns are now TEXT (see migration
 * 20261003070000_widen_avatar_url_columns) — this re-reads the avatar for
 * every row that is either missing one or still holds a truncated URL from
 * before the fix (a genuine Facebook CDN URL always carries a trailing
 * `oe=` expiry param as part of its signature; a URL cut off mid-query-string
 * at the old 191-char limit won't).
 *
 *   npm run avatars:backfill
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { FbGraphService } from '../modules/fb-graph/fb-graph.service';
import { FbTokenService } from '../modules/fb-token/fb-token.service';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';

async function main(): Promise<number> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  let failures = 0;

  try {
    const prisma = app.get(PrismaService);
    const fbGraph = app.get(FbGraphService);
    const fbToken = app.get(FbTokenService);
    const tokenEncryption = app.get(TokenEncryptionService);

    // 1. User profile avatars (facebook_tokens.fb_avatar_url).
    const tokens = await prisma.facebookToken.findMany({
      where: {
        isValid: true,
        OR: [
          { fbAvatarUrl: null },
          { NOT: { fbAvatarUrl: { contains: 'oe=' } } },
        ],
      },
    });
    console.log(`Backfilling ${tokens.length} user profile avatar(s)...`);
    for (const token of tokens) {
      try {
        const accessToken = tokenEncryption.decrypt(token.userAccessToken);
        const profile = await fbGraph.getProfile(accessToken, token.userId);
        const avatarUrl = profile.picture?.data?.url;
        if (avatarUrl) {
          await prisma.facebookToken.update({
            where: { userId: token.userId },
            data: { fbAvatarUrl: avatarUrl },
          });
          console.log(`  user ${token.userId}: OK`);
        } else {
          console.log(`  user ${token.userId}: Facebook returned no avatar`);
        }
      } catch (error) {
        failures += 1;
        console.error(
          `  user ${token.userId}: FAILED - ${(error as Error).message}`,
        );
      }
    }

    // 2. Page avatars (facebook_pages.avatar_url) — reuses refreshPageToken,
    // which re-reads the page from Facebook (incl. picture) using any one
    // user who has linked it.
    const pages = await prisma.facebookPage.findMany({
      where: {
        linkStatus: 'LINKED',
        OR: [
          { avatarUrl: null },
          { NOT: { avatarUrl: { contains: 'oe=' } } },
        ],
      },
      include: { connections: { take: 1, orderBy: { updatedAt: 'desc' } } },
    });
    console.log(`Backfilling ${pages.length} page avatar(s)...`);
    for (const page of pages) {
      const connection = page.connections[0];
      if (!connection) {
        console.log(`  page ${page.pageName} (${page.pageId}): no linked user, skipped`);
        continue;
      }
      try {
        await fbToken.refreshPageToken(connection.userId, page.id);
        console.log(`  page ${page.pageName} (${page.pageId}): OK`);
      } catch (error) {
        failures += 1;
        console.error(
          `  page ${page.pageName} (${page.pageId}): FAILED - ${(error as Error).message}`,
        );
      }
    }

    console.log(failures > 0 ? `Done with ${failures} failure(s).` : 'Done.');
    return failures > 0 ? 1 : 0;
  } finally {
    await app.close();
  }
}

main()
  .then((code) => process.exit(code))
  .catch((error: Error) => {
    console.error(`Failed: ${error.message}`);
    process.exit(1);
  });
