// Creates only synthetic, unusable-as-real-Zalo nicks in an isolated local DB.
require('dotenv').config({ quiet: true });
const { createHash } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const database = new URL(process.env.DATABASE_URL ?? 'mysql://disabled');
if (
  process.env.NODE_ENV !== 'development' ||
  process.env.ZALO_BULK_LOCAL_DEMO !== 'true' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
  !/^\/martech100_compare_\d+$/.test(database.pathname)
)
  throw new Error('Requires an opted-in, isolated local comparison DB.');
const db = new PrismaClient();
const username =
  process.argv.find((arg) => arg.startsWith('--user='))?.slice(7) || 'test';
async function main() {
  const user = await db.user.findUniqueOrThrow({
    where: { username },
    select: { id: true },
  });
  const accounts = [];
  for (let i = 1; i <= 2; i++) {
    const marker = `local-zalo-bulk-demo-v1:${user.id}:${i}`;
    const hash = createHash('sha256').update(marker).digest('hex');
    const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
    const data = {
      userId: user.id,
      externalUserId: marker,
      displayName: `[DEMO] Gửi hàng loạt ${i} (mô phỏng)`,
      status: 'EXPIRED',
      connectionId: null,
      encryptedCredential: null,
    };
    await db.zaloPersonalConnection.upsert({
      where: { id },
      create: { id, ...data },
      update: data,
    });
    accounts.push({ id, name: data.displayName });
  }
  console.log(
    JSON.stringify(
      { username, accounts, mode: 'simulated, no Zalo calls' },
      null,
      2,
    ),
  );
}
main()
  .finally(() => db.$disconnect())
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
