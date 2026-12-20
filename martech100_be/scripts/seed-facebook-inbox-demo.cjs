// Local-only Facebook fixtures. Run again safely, or pass --cleanup to remove them.
require('dotenv').config({ quiet: true });
const { PrismaClient } = require('@prisma/client');
const { createHash } = require('node:crypto');
const marker = 'local-facebook-inbox-demo-v1';
const username = process.argv.find(arg => arg.startsWith('--user='))?.slice(7) || 'admin';
const database = new URL(process.env.DATABASE_URL);
const canReplyMessage = process.argv.includes('--allow-demo-reply') &&
  /^\/martech100_compare_\d+$/.test(database.pathname);
if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)) {
  throw new Error('Demo data may only be created in a local development database.');
}
const prisma = new PrismaClient();
function id(key) {
  const hash = createHash('sha256').update(`${marker}:${username}:${key}`).digest('hex');
  return `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-8${hash.slice(17,20)}-${hash.slice(20,32)}`;
}
const names = ['Nguyễn Minh Anh', 'Trần Hoàng Nam', 'Lê Thu Hà', 'Phạm Đức Huy', 'Võ Ngọc Linh', 'Đặng Quang Minh', 'Bùi Thanh Mai', 'Đỗ Gia Bảo', 'Ngô Phương Thảo', 'Dương Tuấn Kiệt', 'Hồ Bảo Ngân', 'Đinh Hải Đăng', 'Mai Khánh Vy', 'Lý Anh Khoa', 'Trương Diệu Anh', 'Vũ Minh Châu'];
const topics = [
  ['Khóa học Data Analyst', 'Em muốn tìm hiểu khóa Data Analyst, bên mình có lớp buổi tối không ạ?', 'Dạ có ạ, lớp học vào tối thứ 3 và thứ 5. Bạn đã học Excel hoặc SQL chưa?', 'Em dùng Excel cơ bản rồi ạ.', 'Vậy bạn có thể bắt đầu từ lộ trình nền tảng. Bạn muốn nhận lịch học và học phí không?', 'Có ạ, gửi giúp em thông tin nhé.', 'Em đang đợi lịch học để sắp xếp công việc ạ.'],
  ['Tư vấn Marketing', 'Cho mình hỏi chương trình Marketing Automation phù hợp với người mới không?', 'Chương trình có phần nhập môn và bài thực hành theo từng bước bạn nhé.', 'Mình muốn học để áp dụng cho team kinh doanh 5 người.', 'Bên mình có buổi tư vấn lộ trình cho doanh nghiệp. Bạn tiện khung giờ nào?', 'Chiều mai khoảng 14h nhé.', 'Dạ mình đã ghi nhận, cảm ơn bạn.'],
  ['Đăng ký workshop', 'Workshop cuối tuần này còn chỗ không ạ?', 'Dạ còn bạn nhé. Bạn muốn đăng ký mấy người?', 'Em đăng ký 2 người, có cần chuẩn bị laptop không?', 'Bạn mang laptop để thực hành nhé. Tài liệu được gửi sau buổi học.', 'Cho em xin đường dẫn đăng ký với ạ.', 'Em chưa thấy link, nhờ anh chị kiểm tra giúp em nhé.'],
  ['Hỗ trợ học viên', 'Mình chưa truy cập được tài liệu bài SQL hôm qua.', 'Bạn kiểm tra giúp mình mục tài liệu trong lớp học nhé.', 'Mình thấy rồi, nhưng file bài tập chưa mở được.', 'Bạn thử tải lại trang, bên mình vừa cập nhật quyền truy cập.', 'Mình mở được rồi, cảm ơn bạn!', 'Dạ có gì cần hỗ trợ bạn cứ nhắn nhé.'],
];
async function main() {
  const user = await prisma.user.findUniqueOrThrow({ where: { username }, select: { id: true } });
  const pageIds = [0, 1].map(n => id(`page-${n}`));
  const resourceIds = [0, 1].map(n => id(`resource-${n}`));
  if (process.argv.includes('--cleanup')) {
    await prisma.$transaction(async tx => {
      await tx.facebookPage.deleteMany({ where: { id: { in: pageIds }, pageId: { startsWith: marker } } });
      await tx.facebookPageResource.deleteMany({ where: { id: { in: resourceIds }, facebookPageId: { startsWith: marker } } });
    });
    console.log('Removed only Facebook inbox demo pages, permissions, and conversations.');
    return;
  }
  const now = new Date();
  await prisma.$transaction(async tx => {
    for (let n = 0; n < 2; n++) {
      const facebookPageId = `${marker}:${username}:page-${n}`;
      const name = n === 0 ? '[DEMO] MCI Academy' : '[DEMO] MCI Solutions';
      await tx.facebookPage.upsert({ where: { id: pageIds[n] }, update: {}, create: {
        id: pageIds[n], pageId: facebookPageId, pageName: name, isActive: true,
        pageAccessToken: null, initialSyncedAt: now,
      } });
      await tx.facebookPageResource.upsert({ where: { id: resourceIds[n] }, update: {}, create: {
        id: resourceIds[n], facebookPageId, name,
      } });
      await tx.userPagePermission.upsert({ where: { userId_pageId: { userId: user.id, pageId: resourceIds[n] } }, update: canReplyMessage ? { canReplyMessage } : {}, create: {
        id: id(`permission-${n}`), userId: user.id, pageId: resourceIds[n], canView: true, canReplyMessage,
      } });
      for (const [label, color] of [['Tiềm năng', '#16A34A'], ['Cần tư vấn', '#F97316'], ['Học viên', '#2563EB']]) {
        await tx.tag.upsert({ where: { id: id(`tag-${n}-${label}`) }, update: {}, create: { id: id(`tag-${n}-${label}`), pageId: pageIds[n], name: label, color } });
      }
    }
    for (let n = 0; n < names.length; n++) {
      const page = n % 2;
      const conversationId = id(`conversation-${n}`);
      const customerId = id(`customer-${n}`);
      const peer = `${marker}:${username}:peer-${n}`;
      const topic = topics[n % topics.length];
      const lastAt = new Date(now.getTime() - (n === 15 ? 30 * 60 : (n + 1) * 25) * 60000);
      const manual = n === 15;
      const unreadCount = n % 3 === 0 ? 2 : 0;
      const label = n % 3 === 0 ? 'Cần tư vấn' : n % 3 === 1 ? 'Tiềm năng' : 'Học viên';
      await tx.customer.upsert({ where: { id: customerId }, update: {}, create: {
        id: customerId, pageId: pageIds[page], fbUserId: peer, name: `[DEMO] ${names[n]}`,
      } });
      await tx.conversation.upsert({ where: { id: conversationId }, update: {}, create: {
        id: conversationId, customerId, pageId: pageIds[page], fbConversationId: null,
        lastMessage: topic[6], lastMessageFromPage: n % 2 === 1, unreadCount,
        markedUnreadAt: manual ? now : null,
        pinnedAt: n === 2 ? new Date(now.getTime() - 60000) : null,
        updatedAt: lastAt,
      } });
      for (let m = 0; m < 6; m++) {
        const isFromPage = m === 1 || m === 3 || (m === 5 && n % 2 === 1);
        await tx.message.upsert({ where: { id: id(`message-${n}-${m}`) }, update: {}, create: {
          id: id(`message-${n}-${m}`), conversationId, fbMessageId: `${marker}:${username}:${n}:${m}`,
          senderFbId: isFromPage ? `${marker}:${username}:page-${page}` : peer,
          senderName: isFromPage ? '[DEMO] Nhân viên tư vấn' : `[DEMO] ${names[n]}`,
          isFromPage, body: m === 0 ? `[${topic[0]}] ${topic[m + 1]}` : topic[m + 1],
          sentAt: new Date(lastAt.getTime() - (5 - m) * 120000),
        } });
      }
      const tagId = id(`tag-${page}-${label}`);
      await tx.customerTag.upsert({ where: { customerId_tagId: { customerId, tagId } }, update: {}, create: { customerId, tagId } });
    }
  }, { timeout: 20000 });
  console.log(JSON.stringify({ username, pages: 2, conversations: names.length, messages: names.length * 6, manualUnreadExample: `[DEMO] ${names[15]}`, inboxUrl: 'http://localhost:3030/workspace/facebook/inbox' }));
}
main().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => prisma.$disconnect());
