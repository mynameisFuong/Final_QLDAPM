const { execFileSync } = require('node:child_process');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcrypt');

const prisma = new PrismaClient();
async function init() {
  const password = process.env.DEMO_PASSWORD;
  if (new URL(process.env.DATABASE_URL).pathname !== '/qldapm_demo' ||
      !password || password.length < 16 || Buffer.byteLength(password) > 72) {
    throw new Error('Expected qldapm_demo and DEMO_PASSWORD of 16–72 bytes');
  }
  const tables = await prisma.$queryRaw`SELECT TABLE_NAME FROM information_schema.tables WHERE table_schema = DATABASE()`;
  if (!tables.length) {
    execFileSync(process.execPath, [require.resolve('prisma'), 'db', 'push', '--skip-generate'], { stdio: 'inherit' });
  }
  if (await prisma.user.count()) {
    console.log('Existing users found. Skipping demo account setup.');
    return;
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.$transaction(async tx => {
    const user = await tx.user.create({ data: {
      username: 'demo', email: 'demo@example.invalid', passwordHash, role: 'member',
    } });
    const org = await tx.organization.create({ data: {
      name: 'QLDAPM Demo', createdBy: user.id,
    } });
    await tx.organizationMember.create({ data: {
      userId: user.id, orgId: org.id, role: 'ADMIN',
    } });
  });
}
init().catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
