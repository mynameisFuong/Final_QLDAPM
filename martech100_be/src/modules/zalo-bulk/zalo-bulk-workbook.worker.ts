import { HttpException } from '@nestjs/common';
import { parentPort, workerData } from 'worker_threads';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

async function run() {
  if (workerData.kind === 'parse') {
    const file = workerData.file;
    const value = await new ZaloBulkWorkbookService().parseWorkbookInline(
      file ? { ...file, buffer: Buffer.from(file.buffer) } : undefined,
      workerData.requestedOrder,
    );
    parentPort!.postMessage({ ok: true, value });
    return;
  }
  if (workerData.kind !== 'export')
    throw new Error('Invalid workbook operation');
  const [{ PrismaClient }, { exportBulkWorkbook }] = await Promise.all([
    import('@prisma/client'),
    import('./zalo-bulk-export'),
  ]);
  const url = new URL(workerData.databaseUrl);
  url.searchParams.set('connection_limit', '1');
  const prisma = new PrismaClient({
    datasources: { db: { url: url.toString() } },
  });
  let buffer: Buffer;
  try {
    buffer = await exportBulkWorkbook(
      prisma,
      workerData.userId,
      workerData.campaignId,
    );
  } finally {
    await prisma.$disconnect();
  }
  const value = Uint8Array.from(buffer);
  parentPort!.postMessage({ ok: true, value }, [value.buffer]);
}

void run().catch((error: unknown) => {
  parentPort!.postMessage({
    ok: false,
    status: error instanceof HttpException ? error.getStatus() : 500,
    body:
      error instanceof HttpException
        ? error.getResponse()
        : 'Không thể xử lý tệp Excel.',
  });
});
