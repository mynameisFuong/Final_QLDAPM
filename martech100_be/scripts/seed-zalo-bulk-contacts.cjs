// Persist synthetic contacts in the opted-in local demo database only.
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const fs = require('node:fs/promises');
const { resolve } = require('node:path');
const database = new URL(process.env.DATABASE_URL ?? 'mysql://disabled');
if (
  process.env.NODE_ENV !== 'development' ||
  process.env.ZALO_BULK_LOCAL_DEMO !== 'true' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
  !/^\/martech100_compare_\d+$/.test(database.pathname)
)
  throw new Error('Requires an opted-in, isolated local comparison DB.');
const db = new PrismaClient();
const marker = 'local-zalo-bulk-contacts-v1';
async function main() {
  const user = await db.user.findUniqueOrThrow({
    where: { username: 'test' },
    select: { id: true },
  });
  const accounts = await db.zaloPersonalConnection.findMany({
    where: {
      userId: user.id,
      externalUserId: { startsWith: `local-zalo-bulk-demo-v1:${user.id}:` },
    },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  if (accounts.length !== 2)
    throw new Error('Seed the two local bulk demo accounts first.');
  const now = new Date();
  const contacts = Array.from({ length: 5001 }, (_, i) => {
    const phone = `0901${String(i + 1).padStart(6, '0')}`;
    const phoneNumber = `+84${phone.slice(1)}`;
    return {
      phone,
      phoneNumber,
      zaloUserId: `999${phoneNumber.slice(1)}`,
      name: `[DEMO] Khách kiểm thử ${String(i + 1).padStart(5, '0')}`,
    };
  });
  for (const account of accounts) {
    for (let start = 0; start < contacts.length; start += 250) {
      await db.zaloFriend.createMany({
        data: contacts.slice(start, start + 250).map((c) => ({
          accountId: account.id,
          zaloUserId: c.zaloUserId,
          name: c.name,
          profile: {
            phoneNumber: c.phoneNumber,
            displayName: c.name,
            demoMarker: marker,
          },
          lastSeenAt: now,
          syncedAt: now,
        })),
        skipDuplicates: true,
      });
    }
  }
  // Export only persisted rows, rather than regenerating workbook inputs.
  const rows = await db.zaloFriend.findMany({
    where: {
      accountId: accounts[0].id,
      profile: { path: '$.demoMarker', equals: marker },
    },
    select: {
      id: true,
      accountId: true,
      zaloUserId: true,
      name: true,
      profile: true,
    },
    orderBy: { zaloUserId: 'asc' },
  });
  if (rows.length !== 5001)
    throw new Error(`Expected 5001 saved contacts, got ${rows.length}.`);
  for (const account of accounts) {
    const count = await db.zaloFriend.count({
      where: {
        accountId: account.id,
        profile: { path: '$.demoMarker', equals: marker },
      },
    });
    if (count !== 5001) throw new Error(`Contact count mismatch: ${count}`);
  }
  const output = resolve('../outputs/zalo-bulk-persisted-20261201');
  await fs.mkdir(output, { recursive: true });
  await fs.writeFile(
    resolve(output, 'persisted-contacts.json'),
    JSON.stringify(
      rows.map((r) => ({
        id: r.id,
        accountId: r.accountId,
        zaloUserId: r.zaloUserId,
        name: r.name,
        phone: `0${r.profile.phoneNumber.slice(3)}`,
      })),
      null,
      2,
    ),
  );
  console.log(
    JSON.stringify({
      uniqueCustomers: rows.length,
      demoAccounts: accounts.length,
      savedFriendRows: rows.length * accounts.length,
    }),
  );
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
