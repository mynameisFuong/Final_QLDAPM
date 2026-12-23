import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const password = process.env.SEED_PASSWORD ?? 'Mci@123456';
const organizationName = process.env.SEED_ORGANIZATION_NAME ?? 'MCI';

const accounts = [
  {
    username: 'admin',
    email: 'admin@localhost.local',
    role: 'member' as const,
  },
  {
    username: 'mci_admin_01',
    email: 'mci.admin01@example.com',
    role: 'member' as const,
  },
  {
    username: 'mci_admin_02',
    email: 'mci.admin02@example.com',
    role: 'member' as const,
  },
  {
    username: 'mci_admin_03',
    email: 'mci.admin03@example.com',
    role: 'member' as const,
  },
];

async function main() {
  const passwordHash = await bcrypt.hash(password, 10);
  const seeded = await prisma.$transaction(async (tx) => {
    const users = [];
    const hasAdmin = await tx.user.findFirst({ where: { role: 'admin' } });
    for (const account of accounts) {
      users.push(
        await tx.user.upsert({
          where: { username: account.username },
          create: { ...account, passwordHash, role: !hasAdmin && account === accounts[0] ? 'admin' : 'member' },
          update: {
            email: account.email,
            passwordHash,
          },
        }),
      );
    }

    const owner = users[0];
    const ownerMembership = await tx.organizationMember.findFirst({
      where: { userId: owner.id },
      orderBy: { joinedAt: 'asc' },
    });
    let organization = ownerMembership
      ? await tx.organization.findUnique({
          where: { id: ownerMembership.orgId },
        })
      : null;
    if (!organization) {
      organization = await tx.organization.create({
        data: {
          name: organizationName,
          createdBy: owner.id,
        },
      });
    } else if (organization.name !== organizationName) {
      organization = await tx.organization.update({
        where: { id: organization.id },
        data: { name: organizationName },
      });
    }

    for (const [index, user] of users.entries()) {
      await tx.organizationMember.upsert({
        where: { orgId_userId: { orgId: organization.id, userId: user.id } },
        create: {
          orgId: organization.id,
          userId: user.id,
          role: index === 0 ? 'ADMIN' : 'MEMBER',
        },
        update: {
          role: index === 0 ? 'ADMIN' : 'MEMBER',
        },
      });
    }
    return { organization, users };
  });

  console.log(`Đã seed tổ chức "${seeded.organization.name}".`);
  console.table(
    seeded.users.map((user) => ({
      username: user.username,
      role: user.role,
      password,
    })),
  );
}

void main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
