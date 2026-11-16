import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';

const testUrl = process.env.ZALO_TEST_DATABASE_URL;
// Never fall back to DATABASE_URL. No schema commands, truncation or migrations.
const integration = testUrl ? describe : describe.skip;
integration(
  'durable action ledger on a separately provisioned test database',
  () => {
    let prisma: PrismaClient;
    beforeAll(async () => {
      const url = new URL(testUrl!);
      if (
        url.protocol !== 'mysql:' ||
        !/^\/[a-zA-Z0-9_]+_test$/.test(url.pathname) ||
        testUrl === process.env.DATABASE_URL
      )
        throw new Error(
          'ZALO_TEST_DATABASE_URL must identify a separate *_test database',
        );
      prisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
      await prisma.$connect();
    });
    afterAll(async () => {
      await prisma?.$disconnect();
    });
    it('replays once across service instances, isolates owners and rolls back test data', async () => {
      const rollback = new Error('TEST_ROLLBACK');
      const send = jest
        .fn()
        .mockResolvedValue({ sent: true, messageId: 'provider-test' });
      await expect(
        prisma.$transaction(async (tx) => {
          const first = new ZaloInboxActionsService(
            tx as unknown as PrismaService,
            {} as ZaloInboxSyncService,
          );
          const second = new ZaloInboxActionsService(
            tx as unknown as PrismaService,
            {} as ZaloInboxSyncService,
          );
          const owner = randomUUID(),
            requestId = randomUUID();
          await first.execute(
            owner,
            requestId,
            ['test'],
            () => undefined,
            send,
          );
          await expect(
            second.execute(owner, requestId, ['test'], () => undefined, send),
          ).resolves.toMatchObject({ messageId: 'provider-test' });
          await expect(
            second.execute(
              owner,
              requestId,
              ['different'],
              () => undefined,
              send,
            ),
          ).rejects.toMatchObject({ status: 409 });
          await expect(
            second.status(randomUUID(), requestId),
          ).rejects.toMatchObject({ status: 404 });
          expect(send).toHaveBeenCalledTimes(1);
          throw rollback;
        }),
      ).rejects.toBe(rollback);
    });
  },
);
