// Local-only fixtures for manually testing notification navigation and tag filters.
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const { createHash } = require('node:crypto');
const marker = 'local-notification-demo-v1';
const tagDefinitions = [['MCI', '#F97316'], ['GV', '#2563EB'], ['class', '#2563EB'], ['Solution', '#2563EB'], ['Tiềm năng', '#16A34A'], ['WORKSHOP', '#2563EB']];
const username = process.argv.find(arg => arg.startsWith('--user='))?.slice(7) || 'admin';
const database = new URL(process.env.DATABASE_URL);
if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)) {
  throw new Error('Demo data may only be created in a local development database.');
}
const prisma = new PrismaClient();
function id(key) {
  const hash = createHash('sha256').update(`${marker}:${username}:${key}`).digest('hex');
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
async function main() {
  const user = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
  const accountId = id('account');
  const noticeIds = [1, 2, 35].map(n => id(`notice-${n}`));
  if (process.argv.includes('--cleanup')) {
    await prisma.$transaction(async tx => {
      await tx.notification.deleteMany({ where: { userId: user.id, id: { in: noticeIds } } });
      await tx.zaloPersonalConnection.deleteMany({ where: { id: accountId, userId: user.id, externalUserId: `${marker}:${user.id}` } });
      for (const [name] of tagDefinitions) {
        await tx.zaloTag.deleteMany({ where: { id: id(`tag-${name}`), userId: user.id, conversations: { none: {} }, friends: { none: {} } } });
      }
    });
    console.log('Removed demo notifications and the demo account/conversations.');
    return;
  }
  const now = new Date();
  await prisma.$transaction(async tx => {
    await tx.zaloPersonalConnection.upsert({ where: { id: accountId }, update: {}, create: {
      id: accountId, userId: user.id, externalUserId: `${marker}:${user.id}`,
      displayName: '[DEMO] Hộp thư kiểm thử', status: 'EXPIRED',
    } });
    const tags = {};
    for (const [name, color] of tagDefinitions) {
      tags[name] = await tx.zaloTag.upsert({ where: { userId_name: { userId: user.id, name } }, update: {},
        create: { id: id(`tag-${name}`), userId: user.id, name, color } });
    }
    for (let n = 1; n <= 35; n++) {
      const conversationId = id(`conversation-${n}`);
      const sentAt = new Date(now.getTime() - (n > 30 ? 35 : n > 20 ? 10 : n > 10 ? 3 : 0) * 86400000 - n * 60000);
      const body = `[DEMO] Nội dung hội thoại ${n}. Đây là dữ liệu local để kiểm tra mở thông báo và lọc tag.`;
      await tx.zaloConversation.upsert({ where: { id: conversationId }, update: { lastMessageAt: sentAt, unreadCount: n % 5 === 0 ? 2 : 0 }, create: {
        id: conversationId, accountId, threadId: `${marker}-peer-${n}`, displayName: `[DEMO] Hội thoại ${String(n).padStart(2,'0')}`,
        lastMessage: body, lastMessageAt: sentAt, unreadCount: n % 5 === 0 ? 2 : 0,
      } });
      await tx.zaloMessage.upsert({ where: { id: id(`message-${n}`) }, update: {}, create: {
        id: id(`message-${n}`), conversationId, zaloMessageId: `${marker}-message-${n}`,
        senderId: `${marker}-peer-${n}`, senderName: `[DEMO] Người gửi ${n}`, body, sentAt,
      } });
      const assignedTags = { 1: ['Tiềm năng'], 2: ['MCI'], 5: ['Tiềm năng', 'WORKSHOP'], 10: ['GV'], 15: ['Solution'], 20: ['class'], 31: ['class'], 32: ['Solution'], 33: ['Tiềm năng', 'WORKSHOP'], 34: ['MCI'], 35: ['GV'] }[n] ?? [];
      for (const name of assignedTags) {
        const tagId = tags[name].id;
        await tx.zaloConversationTag.upsert({ where: { conversationId_tagId: { conversationId, tagId } }, update: {}, create: { conversationId, tagId } });
      }
    }
    for (const [index,n] of [1,2,35].entries()) {
      const data = { source: 'ZALO', conversationId: id(`conversation-${n}`), demo: marker };
      const row = { title: `[DEMO] Mở hội thoại ${String(n).padStart(2,'0')}`, body: n === 35 ? 'Hội thoại ngoài trang đầu, có tag GV.' : 'Bấm để mở hội thoại mẫu trong inbox Zalo.',
        link: `/workspace/zalo?conversation=${id(`conversation-${n}`)}`, data, readAt: null, createdAt: new Date(now.getTime()-index*1000) };
      await tx.notification.upsert({ where: { id: id(`notice-${n}`) }, update: row, create: { id: id(`notice-${n}`), userId: user.id, type: 'INBOX_MESSAGE', ...row } });
    }
  });
  const leadTag = await prisma.zaloTag.findUnique({ where: { userId_name: { userId: user.id, name: 'Tiềm năng' } } });
  console.log(JSON.stringify({ username, notifications: 3, conversations: 35, tags: tagDefinitions.map(([name]) => name), inboxUrl: 'http://localhost:3000/workspace/zalo', filteredUrl: `http://localhost:3000/workspace/zalo?account=${accountId}&tag=${leadTag.id}&date=7d`, olderConversationUrl: `http://localhost:3000/workspace/zalo?conversation=${id('conversation-35')}` }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
