/**
 * One-off cleanup for a bug that predates `deletedAt` on `ZaloMessage`: a
 * `chat.delete` ("xóa") envelope had no handling at all, so it got stored as
 * an ordinary message (showing up as a stray "Tệp đính kèm" bubble) instead
 * of being applied to its target and discarded. This hides those leftover
 * envelope rows the same way `deletedAt` now hides a real delete — nothing
 * is removed from the database, only excluded from read queries.
 *
 *   npx ts-node -r tsconfig-paths/register src/scripts/hide-legacy-zalo-chat-delete.ts
 */
import { PrismaClient } from '@prisma/client';

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const before = await prisma.zaloMessage.count({
      where: { messageType: 'chat.delete', deletedAt: null },
    });
    console.log(`Legacy chat.delete envelope rows to hide: ${before}`);
    if (before === 0) return;

    const result = await prisma.zaloMessage.updateMany({
      where: { messageType: 'chat.delete', deletedAt: null },
      data: { deletedAt: new Date() },
    });
    console.log(`Hidden: ${result.count}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
