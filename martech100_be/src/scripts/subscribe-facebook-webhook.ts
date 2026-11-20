/**
 * Debug utility: forces the `/{page-id}/subscribed_apps` call that
 * `InboxSyncService.syncPage()` already does best-effort (and silently
 * swallows failures for) on every full sync, and prints Facebook's raw
 * response or error.
 *
 * Use this when Meta's own "Recent deliveries" log for the webhook shows no
 * attempts at all: that means the App Dashboard callback URL itself is
 * fine, but no Page is actually subscribed to push events to it yet — this
 * surfaces exactly why (missing `pages_messaging` permission, an expired
 * Page token, the "messages" field not enabled on the Webhooks product at
 * the App level, etc.) instead of only a swallowed warning in the logs.
 *
 *   npm run facebook:subscribe-webhook -- <facebookPageId>
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { FbGraphService } from '../modules/fb-graph/fb-graph.service';
import { TokenEncryptionService } from '../common/crypto/token-encryption.service';

async function main(): Promise<number> {
  const facebookPageId = process.argv[2];
  if (!facebookPageId) {
    console.error(
      'Usage: npm run facebook:subscribe-webhook -- <facebookPageId>',
    );
    return 1;
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const prisma = app.get(PrismaService);
    const fbGraph = app.get(FbGraphService);
    const tokenEncryption = app.get(TokenEncryptionService);

    const page = await prisma.facebookPage.findFirst({
      where: { pageId: facebookPageId },
    });
    if (!page) {
      console.error(`No facebook_pages row with pageId "${facebookPageId}"`);
      return 1;
    }
    if (!page.pageAccessToken) {
      console.error(
        `Page "${page.pageName}" (${page.id}) has no stored page access token.`,
      );
      return 1;
    }

    console.log(
      `Page: ${page.pageName} (${page.pageId}), link status: ${page.linkStatus}`,
    );
    const accessToken = tokenEncryption.decrypt(page.pageAccessToken);

    try {
      await fbGraph.subscribePageWebhook(facebookPageId, accessToken, page.id);
      console.log(
        'subscribed_apps: OK — this Page is now subscribed to the "messages" webhook field.',
      );
      return 0;
    } catch (error) {
      console.error('subscribed_apps: FAILED');
      console.error(error instanceof Error ? error.message : error);
      return 1;
    }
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
