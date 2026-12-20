import { Prisma, PrismaClient } from '@prisma/client';
import { Workbook } from 'exceljs';

export async function exportBulkWorkbook(
  prisma: PrismaClient,
  userId: string,
  id: string,
): Promise<Buffer> {
  const rows = await prisma.$transaction(
    (tx) =>
      tx.zaloBulkRecipient.findMany({
        where: { campaignId: id, campaign: { userId } },
        orderBy: { rowNumber: 'asc' },
        include: {
          messages: { orderBy: { position: 'asc' } },
          lane: { select: { accountId: true } },
        },
      }),
    {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 60_000,
    },
  );
  const accounts = await prisma.zaloPersonalConnection.findMany({
    where: { id: { in: [...new Set(rows.map((row) => row.lane.accountId))] } },
    select: { id: true, displayName: true },
  });
  const nicks = new Map(
    accounts.map((account) => [account.id, account.displayName]),
  );
  const nickOf = (accountId: string) => nicks.get(accountId) ?? accountId;
  const book = new Workbook();
  const sheet = book.addWorksheet('Kết quả');
  const headings = [
    'Dòng Excel',
    'SĐT',
    'Zalo UID',
    'Tên Zalo',
    'Kết quả',
    'Mã lỗi',
    'Mã Zalo',
    'Thời điểm hoàn tất',
  ];
  const messageSlots = rows.reduce(
    (maximum, row) => Math.max(maximum, row.messages.length),
    0,
  );
  const wideColumns = headings.length + messageSlots * 5 + 2;
  const wide =
    wideColumns <= 16_384 && (rows.length + 1) * wideColumns <= 1_000_000;
  for (let step = 1; wide && step <= messageSlots; step++)
    headings.push(
      `Tin ${step} - Cột nguồn`,
      `Tin ${step} - Nội dung`,
      `Tin ${step} - Trạng thái`,
      `Tin ${step} - Mã tin Zalo`,
      `Tin ${step} - Mã lỗi`,
    );
  headings.push('Chi tiết lỗi', 'Nick gửi');
  sheet.addRow(headings);
  let messageSheet: ReturnType<Workbook['addWorksheet']> | undefined;
  let messageSheetNumber = 0;
  const messageHeaders = [
    'Dòng Excel',
    'SĐT',
    'Thứ tự gửi',
    'Cột nguồn',
    'Nội dung',
    'Trạng thái',
    'Mã tin Zalo',
    'Mã lỗi',
    'Chi tiết lỗi',
    'Nick gửi',
  ];
  const appendMessage = (values: (string | number)[]) => {
    if (!messageSheet || messageSheet.rowCount >= 1_048_576) {
      messageSheet = book.addWorksheet(`Tin nhắn ${++messageSheetNumber}`);
      messageSheet.addRow(messageHeaders);
    }
    messageSheet.addRow(values);
  };
  const labels: Record<string, string> = {
    SUCCESS: 'Thành công',
    NOT_FOUND: 'Không tìm thấy Zalo',
    SEARCH_RESTRICTED: 'Bị hạn chế tìm kiếm',
    CANNOT_MESSAGE: 'Chặn tin nhắn người lạ',
    SELF_SEND: 'Trùng tài khoản đang gửi',
    UNVERIFIED: 'Chưa xác minh được',
    CONNECTION_ERROR: 'Lỗi kết nối',
    UNKNOWN_ERROR: 'Lỗi chưa xác định',
    PENDING: 'Chờ xử lý',
    PROCESSING: 'Đang xử lý',
    CANCELLED: 'Đã hủy',
    SKIPPED: 'Bỏ qua (không có nội dung)',
  };
  for (const row of rows) {
    const skippedLabel =
      row.errorCode === 'DUPLICATE_ZALO_USER'
        ? 'Bỏ qua (trùng tài khoản Zalo)'
        : row.errorCode === 'IMAGE_ASSET_MISSING'
          ? 'Bỏ qua (thiếu ảnh)'
          : 'Bỏ qua (không có nội dung)';
    const values: (string | number)[] = [
      row.rowNumber,
      row.phone,
      row.targetUserId ?? '',
      row.displayName ?? '',
      row.status === 'SKIPPED' ? skippedLabel : (labels[row.status] ?? row.status),
      row.errorCode ?? '',
      row.providerCode ?? '',
      row.completedAt?.toISOString() ?? '',
    ];
    for (let index = 0; wide && index < messageSlots; index++) {
      const message = row.messages[index];
      values.push(
        message?.sourceColumn ?? '',
        message?.content ?? '',
        message?.status ?? '',
        message?.providerMessageId ?? '',
        message?.errorCode ?? '',
      );
    }
    values.push(row.errorDetail ?? '', nickOf(row.lane.accountId));
    sheet.addRow(values);
    if (!wide) {
      for (const message of row.messages)
        appendMessage([
          row.rowNumber,
          row.phone,
          message.position + 1,
          message.sourceColumn,
          message.content,
          message.status,
          message.providerMessageId ?? '',
          message.errorCode ?? '',
          message.errorDetail ?? '',
          nickOf(row.lane.accountId),
        ]);
    }
  }
  book.worksheets.forEach((worksheet) => {
    worksheet.getRow(1).font = { bold: true };
    worksheet.views = [{ state: 'frozen', ySplit: 1 }];
    worksheet.columns.forEach((col, index) => {
      col.width = index === 0 ? 12 : 25;
      col.numFmt = '@';
    });
  });
  return Buffer.from(await book.xlsx.writeBuffer());
}
