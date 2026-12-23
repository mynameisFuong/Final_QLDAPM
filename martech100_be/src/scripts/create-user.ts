import { PrismaClient, UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

function parseArgs() {
  const args: Record<string, string> = {};
  for (const arg of process.argv.slice(2)) {
    const match = /^--([^=]+)=(.*)$/.exec(arg);
    if (match) {
      args[match[1]] = match[2];
    }
  }
  return args;
}

async function main() {
  const args = parseArgs();
  const username = args.username ?? process.env.USER_USERNAME;
  const email = args.email ?? process.env.USER_EMAIL;
  const password = args.password ?? process.env.USER_PASSWORD;
  const role = (args.role ?? process.env.USER_ROLE ?? 'member') as UserRole;

  if (!username || !email || !password) {
    console.error(
      'Thiếu thông tin. Dùng: ts-node src/scripts/create-user.ts --username=foo --email=foo@example.com --password=secret [--role=admin|member]',
    );
    process.exitCode = 1;
    return;
  }

  if (role !== 'admin' && role !== 'member') {
    console.error(`Role không hợp lệ: "${role}". Chỉ chấp nhận "admin" hoặc "member".`);
    process.exitCode = 1;
    return;
  }

  if (role === 'admin' && await prisma.user.findFirst({where:{role:'admin'}})) {
    throw new Error('Đã có quản trị viên hệ thống.');
  }

  const passwordHash = await bcrypt.hash(password, 10);

  const existing = await prisma.user.findFirst({
    where: { OR: [{ username }, { email }] },
  });
  if (existing) {
    console.error(
      `Đã tồn tại người dùng với username "${existing.username}" hoặc email "${existing.email}".`,
    );
    process.exitCode = 1;
    return;
  }

  const user = await prisma.user.create({
    data: { username, email, passwordHash, role },
  });

  console.log('Đã tạo người dùng:');
  console.table([
    { id: user.id, username: user.username, email: user.email, role: user.role },
  ]);
}

void main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
