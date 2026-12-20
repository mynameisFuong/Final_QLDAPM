const { createHash } = require('node:crypto');

const database = new URL(process.env.DATABASE_URL ?? 'mysql://disabled');
if (
  process.env.NODE_ENV !== 'development' ||
  database.protocol !== 'mysql:' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname) ||
  !/^\/martech100_compare_\d+$/.test(database.pathname)
) {
  throw new Error('Zalo demo requires a local comparison database in development.');
}

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const username = process.argv.find((arg) => arg.startsWith('--user='))?.slice(7) || 'mcp_admin_demo';
const marker = `local-zalo-inbox-demo-v1:${username}`;
const accountName = '[DEMO] Zalo CSKH';

const tags = [
  { name: '[DEMO] Cần tư vấn', color: '#F97316' },
  { name: '[DEMO] Đã xử lý', color: '#16A34A' },
  { name: '[DEMO] Lớp học', color: '#2563EB' },
];
const threads = [
  {
    name: 'Nguyễn Thảo Vy', tag: 0, unread: true,
    messages: ['Em muốn hỏi về khóa Data Analyst buổi tối.', 'Dạ chị muốn học vào ngày thường hay cuối tuần ạ?', 'Cuối tuần ạ. Cho em xin lịch khai giảng và học phí nhé.'],
  },
  {
    name: 'Phạm Minh Khang', tag: 1, replied: true,
    messages: ['Mình cần xác nhận đã nhận học phí.', 'Bạn gửi giúp mình mã đăng ký nhé.', 'Bên mình đã xác nhận đăng ký thành công và gửi lịch học.'],
  },
  {
    name: 'Trần Gia Hân', tag: 0, unread: true, pinned: true,
    messages: ['Cho em xin lịch workshop SQL.', 'Workshop tổ chức sáng thứ Bảy ạ.', 'Em đăng ký hai chỗ được không ạ?'],
  },
  {
    name: 'Lê Hoàng Anh', tag: 0,
    messages: ['Mình có thể chuyển sang lớp tháng sau không?', 'Dạ được, bạn cho mình biết ngày phù hợp nhé.', 'Ngày 12 là phù hợp nhất với mình.'],
  },
  {
    name: 'Nhóm Workshop SQL', tag: 2, group: true, unread: true,
    messages: ['Nhóm mình nhận tài liệu thực hành ở đâu ạ?', 'Mình sẽ phát tài liệu ở đầu buổi nhé.', 'Mọi người có cần cài SQL trước ở nhà không?'],
  },
  {
    name: 'Nhóm Hỗ trợ học viên', tag: 2, group: true, replied: true,
    messages: ['Hôm qua em chưa tải được bài tập.', 'Bạn cho mình biết tên bài tập nhé.', 'Mình đã cập nhật quyền xem bài tập. Bạn kiểm tra lại giúp mình nhé.'],
  },
];

function fixtureId(key) {
  const hash = createHash('sha256').update(`${marker}:${key}`).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

async function seed() {
  const user = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
  const accountId = fixtureId('account');
  const externalUserId = `${marker}:account`;
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.zaloPersonalConnection.upsert({
      where: { id: accountId },
      create: { id: accountId, userId: user.id, externalUserId, displayName: accountName, status: 'EXPIRED' },
      update: {},
    });
    const labels = [];
    for (const { name, color } of tags) {
      const tag = await tx.zaloTag.upsert({
        where: { userId_name: { userId: user.id, name } },
        create: { userId: user.id, name, color },
        update: {},
      });
      labels.push(tag.id);
    }

    for (const [i, thread] of threads.entries()) {
      const conversationId = fixtureId(`thread-${i}`);
      const threadId = `${marker}:thread-${i}`;
      const displayName = `[DEMO] ${thread.name}`;
      const lastAt = new Date(now.getTime() - (i + 1) * 7 * 60_000);
      const pinnedAt = thread.pinned ? now : null;
      await tx.zaloConversation.upsert({
        where: { accountId_threadId: { accountId, threadId } },
        create: {
          id: conversationId, accountId, threadId, displayName, pinnedAt,
          threadType: thread.group ? 'GROUP' : 'USER',
          groupMemberCount: thread.group ? 3 : null,
          lastMessage: thread.messages.at(-1), lastMessageAt: lastAt,
          lastMessageFromSelf: Boolean(thread.replied),
          unreadCount: thread.unread ? 1 : 0,
        },
        update: {},
      });
      if (pinnedAt) {
        await tx.zaloConversationPreference.upsert({
          where: { userId_conversationId: { userId: user.id, conversationId } },
          create: { userId: user.id, conversationId, pinnedAt },
          update: {},
        });
      }
      const tagId = labels[thread.tag];
      await tx.zaloConversationTag.upsert({
        where: { conversationId_tagId: { conversationId, tagId } },
        create: { conversationId, tagId },
        update: {},
      });
      if (!thread.group) {
        await tx.zaloFriend.upsert({
          where: { accountId_zaloUserId: { accountId, zaloUserId: threadId } },
          create: { accountId, zaloUserId: threadId, name: displayName, profile: {}, lastSeenAt: now, syncedAt: now },
          update: {},
        });
      }
      for (const [j, body] of thread.messages.entries()) {
        const isLast = j === thread.messages.length - 1;
        const isFromSelf = j === 1 || (isLast && Boolean(thread.replied));
        const sentAt = new Date(lastAt.getTime() - (thread.messages.length - 1 - j) * 120_000);
        const zaloMessageId = `${marker}:message-${i}-${j}`;
        await tx.zaloMessage.upsert({
          where: { conversationId_zaloMessageId: { conversationId, zaloMessageId } },
          create: {
            conversationId, zaloMessageId, body, sentAt, isFromSelf, messageType: 'webchat',
            senderId: isFromSelf ? externalUserId : thread.group ? `${threadId}:member-${j}` : threadId,
            senderName: isFromSelf ? accountName : thread.group ? `[DEMO] Học viên ${j + 1}` : displayName,
            inboxReceivedAt: isLast && thread.unread ? sentAt : null,
          },
          update: {},
        });
      }
    }
  });
  console.log(JSON.stringify({ username, accountId, account: accountName, conversations: threads.length }));
}

seed()
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
