/**
 * Runs an inbox sync (conversations + messages) right now, without waiting
 * for the nightly cron. Useful right after connecting a page, or to verify
 * the sync works at all.
 *
 *   npm run inbox:sync
 *   npm run inbox:sync -- --page=1364602210067585
 *
 * Options:
 *   --page=<id>  Only this page (our row id or the Facebook page id).
 *                Default: every active, linked page.
 */
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { InboxSyncService } from '../modules/inbox/inbox-sync.service';

function arg(name: string): string | undefined {
  const match = process.argv.find((value) => value.startsWith(`--${name}=`));
  return match?.slice(name.length + 3);
}

async function main(): Promise<number> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const prisma = app.get(PrismaService);
    const syncService = app.get(InboxSyncService);

    let pageIds: string[] | undefined;
    const wanted = arg('page');
    if (wanted) {
      const page = await prisma.facebookPage.findFirst({
        where: { OR: [{ id: wanted }, { pageId: wanted }] },
      });
      if (!page) {
        console.error(`No page matches "${wanted}"`);
        return 1;
      }
      pageIds = [page.id];
    }

    console.log(
      pageIds
        ? `Syncing inbox for page ${wanted}...`
        : 'Syncing inbox for every active page...',
    );

    const result = await syncService.syncPages(pageIds);

    console.log(
      `Done: ${result.pagesSynced} page(s), ${result.conversationsSynced} conversation(s), ` +
        `${result.messagesSynced} message(s).`,
    );
    if (result.failures.length > 0) {
      console.log(`${result.failures.length} page(s) failed:`);
      for (const failure of result.failures) {
        console.log(`  - ${failure.pageId}: ${failure.error}`);
      }
      return 1;
    }
    return 0;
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
