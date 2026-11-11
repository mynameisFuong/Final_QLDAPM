import {
  BadRequestException,
  HttpException,
  Injectable,
  OnModuleDestroy,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Worker } from 'worker_threads';
import { join } from 'path';
import { Workbook, CellValue, CellRichTextValue } from 'exceljs';
import { Entry, fromBuffer } from 'yauzl';
import { createHash } from 'crypto';
import { normalizeVietnameseMobile } from '../zalo-personal/vietnamese-phone';
import {
  BulkSkippedRow,
  BulkImageRejection,
  BulkImageWarning,
  BulkImportMessage,
  BulkImportRow,
  BulkParsedImage,
  BulkParsedWorkbook,
  BULK_INLINE_PARSE_BYTES,
  BULK_MAX_IMAGES,
  BULK_MAX_ROWS,
  BULK_MAX_UPLOAD,
} from './zalo-bulk.types';
import { cellAddress, cellKey, readSheetImages } from './zalo-bulk-images';

export interface BulkWorkbookUpload {
  originalname: string;
  buffer: Buffer;
  size: number;
}

const headerKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s/g, '');

const isRichText = (value: CellValue): value is CellRichTextValue =>
  typeof value === 'object' &&
  value !== null &&
  !(value instanceof Date) &&
  'richText' in value &&
  Array.isArray(value.richText);

const isPlaceholder = (value: CellValue) =>
  typeof value === 'object' &&
  value !== null &&
  !(value instanceof Date) &&
  !isRichText(value) &&
  ('error' in value || 'formula' in value || 'sharedFormula' in value);

type PendingMessage = BulkImportMessage & { path?: string; column?: number };

function text(
  value: CellValue,
  row: number,
  column: number,
  phone = false,
): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (isRichText(value)) return value.richText.map((run) => run.text).join('');
  if (typeof value === 'number' && phone && Number.isSafeInteger(value)) {
    const digits = String(value);
    return /^[35789]\d{8}$/.test(digits) ? `0${digits}` : digits;
  }
  throw new BadRequestException({
    error: 'BULK_INVALID_CELL',
    message: `Ô dòng ${row}, cột ${column} phải là văn bản thuần; không nhận công thức, hyperlink hoặc ngày tháng.`,
  });
}

export function bulkPhone(value: string): string {
  return normalizeVietnameseMobile(value).e164;
}

export function validateBulkArchive(buffer: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    fromBuffer(
      buffer,
      { lazyEntries: true, validateEntrySizes: true },
      (error, zip) => {
        if (error || !zip)
          return reject(new BadRequestException('Tệp XLSX không hợp lệ.'));
        let bytes = 0,
          entries = 0;
        const names = new Set<string>();
        let settled = false;
        const fail = () => {
          if (settled) return;
          settled = true;
          zip.close();
          reject(
            new BadRequestException(
              'Tệp XLSX hỏng, vượt giới hạn giải nén hoặc chứa nội dung không được hỗ trợ.',
            ),
          );
        };
        zip.on('error', fail);
        zip.on('end', () => {
          if (settled) return;
          settled = true;
          if (
            !names.has('[Content_Types].xml') ||
            !names.has('xl/workbook.xml')
          )
            return reject(
              new BadRequestException('Chỉ hỗ trợ tệp Excel .xlsx.'),
            );
          resolve();
        });
        zip.on('entry', (entry) => {
          if (
            ++entries > 6_000 ||
            names.has(entry.fileName) ||
            entry.uncompressedSize > 20 * 1024 * 1024 ||
            /vbaProject|externalLinks|embeddings/i.test(entry.fileName) ||
            entry.generalPurposeBitFlag & 1
          )
            return fail();
          names.add(entry.fileName);
          if (entry.fileName.endsWith('/')) return zip.readEntry();
          zip.openReadStream(entry, (streamError, stream) => {
            if (streamError || !stream) return fail();
            stream.on('error', fail);
            stream.on('data', (chunk: Buffer) => {
              bytes += chunk.length;
              if (bytes > 20 * 1024 * 1024) {
                stream.destroy();
                fail();
              }
            });
            stream.on('end', () => {
              if (!settled) zip.readEntry();
            });
          });
        });
        zip.readEntry();
      },
    );
  });
}

function isLightweight(buffer: Buffer): Promise<boolean> {
  return new Promise((resolve) => {
    if (buffer.length > BULK_INLINE_PARSE_BYTES) return resolve(false);
    fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error || !zip) return resolve(false);
      let bytes = 0;
      zip.on('error', () => resolve(false));
      zip.on('end', () => resolve(true));
      zip.on('entry', (entry: Entry) => {
        if (!entry.fileName.startsWith('xl/media/'))
          bytes += entry.uncompressedSize;
        if (bytes > BULK_INLINE_PARSE_BYTES) {
          zip.close();
          return resolve(false);
        }
        zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

@Injectable()
export class ZaloBulkWorkbookService implements OnModuleDestroy {
  private readonly workers = new Set<Worker>();

  constructor(
    @Optional()
    private readonly databaseUrl: string | undefined = process.env.DATABASE_URL,
  ) {}

  async onModuleDestroy() {
    await Promise.allSettled(
      [...this.workers].map((worker) => worker.terminate()),
    );
  }

  private run<T>(
    data: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<T> {
    if (signal?.aborted)
      return Promise.reject(new BadRequestException('Yêu cầu đã bị hủy.'));
    if (this.workers.size >= 4)
      return Promise.reject(
        new ServiceUnavailableException(
          'Đang xử lý nhiều tệp Excel. Vui lòng thử lại sau.',
        ),
      );
    return new Promise<T>((resolve, reject) => {
      const source = __filename.endsWith('.ts');
      const worker = new Worker(
        join(__dirname, `zalo-bulk-workbook.worker.${source ? 'ts' : 'js'}`),
        {
          workerData: { ...data, databaseUrl: this.databaseUrl },
          resourceLimits: { maxOldGenerationSizeMb: 512 },
          ...(source
            ? {
                execArgv: [
                  '-r',
                  require.resolve('ts-node/register/transpile-only'),
                ],
              }
            : {}),
        },
      );
      this.workers.add(worker);
      let settled = false;
      const finish = (error?: Error, value?: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
        this.workers.delete(worker);
        void worker.terminate();
        if (error) reject(error);
        else resolve(value!);
      };
      const abort = () => finish(new BadRequestException('Yêu cầu đã bị hủy.'));
      const timeout = setTimeout(
        () =>
          finish(
            new ServiceUnavailableException(
              'Xử lý Excel quá thời gian cho phép.',
            ),
          ),
        180_000,
      );
      worker.once(
        'message',
        (result: {
          ok: boolean;
          value?: T;
          status?: number;
          body?: string | object;
        }) => {
          if (result.ok) finish(undefined, result.value);
          else
            finish(
              new HttpException(
                result.body ?? 'Không thể xử lý tệp Excel.',
                result.status ?? 500,
              ),
            );
        },
      );
      worker.once('error', () =>
        finish(new ServiceUnavailableException('Không thể xử lý tệp Excel.')),
      );
      worker.once('exit', () =>
        finish(new ServiceUnavailableException('Tiến trình Excel đã dừng.')),
      );
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  }

  async exportWorkbook(
    userId: string,
    campaignId: string,
    signal?: AbortSignal,
  ): Promise<Buffer> {
    const bytes = await this.run<Uint8Array>(
      { kind: 'export', userId, campaignId },
      signal,
    );
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  async parse(
    file: BulkWorkbookUpload | undefined,
    order?: number[],
  ): Promise<BulkImportRow[]> {
    return (await this.parseWorkbook(file, order)).rows;
  }

  async parseWorkbook(
    file: BulkWorkbookUpload | undefined,
    requestedOrder?: number[],
    signal?: AbortSignal,
  ): Promise<BulkParsedWorkbook> {
    if (signal?.aborted) throw new BadRequestException('Yêu cầu đã bị hủy.');
    if (file?.buffer?.length && (await isLightweight(file.buffer)))
      return this.parseWorkbookInline(file, requestedOrder);
    const parsed = await this.run<BulkParsedWorkbook>(
      { kind: 'parse', file, requestedOrder },
      signal,
    );
    return {
      ...parsed,
      images: parsed.images.map((image) => ({
        ...image,
        data: Buffer.from(
          image.data.buffer,
          image.data.byteOffset,
          image.data.byteLength,
        ),
      })),
    };
  }

  async parseWorkbookInline(
    file: BulkWorkbookUpload | undefined,
    requestedOrder?: number[],
  ): Promise<BulkParsedWorkbook> {
    if (
      !file ||
      !/\.xlsx$/i.test(file.originalname) ||
      !file.buffer?.length ||
      file.buffer.length > BULK_MAX_UPLOAD ||
      file.size !== file.buffer.length
    )
      throw new BadRequestException('Cần upload một tệp .xlsx, tối đa 5 MB.');
    await validateBulkArchive(file.buffer);
    const workbook = new Workbook();
    const [pictures] = await Promise.all([
      readSheetImages(file.buffer),
      workbook.xlsx.load(file.buffer as never).catch(() => {
        throw new BadRequestException('Không đọc được tệp XLSX.');
      }),
    ]);
    if (workbook.worksheets.length !== 1)
      throw new BadRequestException('Tệp phải có đúng một worksheet.');
    const sheet = workbook.worksheets[0];
    let phoneColumn: number | undefined;
    const messageColumns = new Map<number, number>();
    sheet.getRow(1).eachCell((cell, column) => {
      if (typeof cell.value !== 'string') return;
      const header = headerKey(cell.value);
      if (header === 'sdt') {
        if (phoneColumn !== undefined)
          throw new BadRequestException(
            'Tệp có nhiều cột SĐT, không xác định được cột khách hàng.',
          );
        phoneColumn = column;
        return;
      }
      const match = /^tinnhan(\d+)$/.exec(header);
      if (!match) return;
      const number = Number(match[1]);
      if (!Number.isInteger(number) || number < 1 || number > 2_147_483_647)
        throw new BadRequestException(
          `Số thứ tự tin nhắn không hợp lệ ở cột ${column}.`,
        );
      if (messageColumns.has(number))
        throw new BadRequestException(`Tệp có nhiều cột Tin nhắn ${number}.`);
      messageColumns.set(number, column);
    });
    if (phoneColumn === undefined)
      throw new BadRequestException('Tệp cần có cột SĐT ở hàng tiêu đề.');
    const messageOrder =
      requestedOrder ?? [...messageColumns.keys()].sort((a, b) => a - b);
    if (
      requestedOrder &&
      (new Set(requestedOrder).size !== requestedOrder.length ||
        requestedOrder.some((number) => !messageColumns.has(number)))
    )
      throw new BadRequestException(
        'Thứ tự gửi chứa cột tin nhắn không có trong Excel hoặc bị trùng.',
      );
    const rows: {
        rowNumber: number;
        phone: string;
        messages: PendingMessage[];
      }[] = [],
      skipped: BulkSkippedRow[] = [],
      seen = new Map<string, number>();
    const phoneColumnIndex = phoneColumn;
    const numberByColumn = new Map(
      [...messageColumns].map(([number, column]) => [column, number]),
    );
    const positionByNumber = new Map(
      messageOrder.map((number, position) => [number, position]),
    );
    const picturesByRow = new Map<number, Map<number, string[]>>();
    let ignoredPictures = 0;
    for (const [key, paths] of pictures.cells) {
      const [row, column] = key.split(':').map(Number);
      const number = numberByColumn.get(column);
      if (row <= 1 || number === undefined || !positionByNumber.has(number)) {
        ignoredPictures += paths.length;
        continue;
      }
      const columns = picturesByRow.get(row) ?? new Map<number, string[]>();
      columns.set(column, paths);
      picturesByRow.set(row, columns);
    }
    sheet.eachRow((row, index) => {
      if (index === 1) return;
      const phoneValue = text(
        row.getCell(phoneColumnIndex).value,
        index,
        phoneColumnIndex,
        true,
      );
      const values = new Map<number, string>();
      const rowPictures = picturesByRow.get(index);
      row.eachCell((cell, column) => {
        const number = numberByColumn.get(column);
        if (number === undefined) return;
        const picture = pictures.cells.has(cellKey(index, column));
        const value = text(
          picture && isPlaceholder(cell.value) ? null : cell.value,
          index,
          column,
        );
        if (value.length > 4_000 || value.includes('\0'))
          throw new BadRequestException(
            `Tin nhắn ${number} dòng ${index} vượt 4.000 ký tự hoặc chứa NUL.`,
          );
        if (value.trim()) values.set(number, value);
      });
      if (!phoneValue.trim() && !values.size && !rowPictures) return;
      let phone: string;
      try {
        phone = bulkPhone(phoneValue);
      } catch {
        skipped.push({
          rowNumber: index,
          phone: phoneValue.trim().slice(0, 40),
          reason: 'INVALID_PHONE',
        });
        return;
      }
      const kept = seen.get(phone);
      if (kept !== undefined) {
        skipped.push({
          rowNumber: index,
          phone,
          reason: 'DUPLICATE_PHONE',
          keptRowNumber: kept,
        });
        return;
      }
      seen.set(phone, index);
      const imagePaths = new Map<number, { column: number; paths: string[] }>();
      for (const [column, paths] of rowPictures ?? [])
        imagePaths.set(numberByColumn.get(column)!, { column, paths });
      const messages: PendingMessage[] = [];
      const numbers = new Set([...values.keys(), ...imagePaths.keys()]);
      for (const number of [...numbers]
        .filter((candidate) => positionByNumber.has(candidate))
        .sort((a, b) => positionByNumber.get(a)! - positionByNumber.get(b)!)) {
        if (values.has(number))
          messages.push({
            sourceColumn: number,
            position: messages.length,
            content: values.get(number)!,
          });
        const pictures = imagePaths.get(number);
        for (const path of pictures?.paths ?? [])
          messages.push({
            sourceColumn: number,
            position: messages.length,
            content: '',
            kind: 'IMAGE',
            path,
            column: pictures!.column,
          });
      }
      rows.push({ rowNumber: index, phone, messages });
      if (rows.length > BULK_MAX_ROWS)
        throw new BadRequestException(`Tối đa ${BULK_MAX_ROWS} dòng khách.`);
    });
    if (!rows.length)
      throw new BadRequestException('Tệp không có dòng khách hợp lệ.');
    const bySha = new Map<string, BulkParsedImage>();
    const byPath = new Map<string, BulkParsedImage>();
    const rejected = new Map<string, BulkImageWarning['reason']>();
    for (const row of rows)
      for (const message of row.messages) {
        const path = message.path;
        if (!path || byPath.has(path) || rejected.has(path)) continue;
        try {
          const image = await pictures.load(path);
          if (!bySha.has(image.sha256) && bySha.size >= BULK_MAX_IMAGES)
            throw new BulkImageRejection('TOO_MANY_IMAGES');
          bySha.set(image.sha256, image);
          byPath.set(path, image);
        } catch (error) {
          if (!(error instanceof BulkImageRejection)) throw error;
          rejected.set(path, error.reason);
        }
      }
    let references = 0;
    const imageWarnings: BulkImageWarning[] = [];
    const finalRows: BulkImportRow[] = rows.map((row) => {
      const messages: BulkImportMessage[] = [];
      for (const message of row.messages) {
        const { sourceColumn } = message;
        if (!message.path) {
          messages.push({
            sourceColumn,
            position: messages.length,
            content: message.content,
          });
          continue;
        }
        const image = byPath.get(message.path);
        if (!image) {
          imageWarnings.push({
            rowNumber: row.rowNumber,
            cell: cellAddress(row.rowNumber, message.column!),
            sourceColumn,
            reason: rejected.get(message.path)!,
          });
          continue;
        }
        references++;
        messages.push({
          sourceColumn,
          position: messages.length,
          content: `[Ảnh] ${image.filename}`,
          kind: 'IMAGE',
          sha256: image.sha256,
        });
      }
      return { rowNumber: row.rowNumber, phone: row.phone, messages };
    });
    const used = new Set(
      finalRows.flatMap((row) =>
        row.messages.flatMap((message) =>
          message.sha256 ? [message.sha256] : [],
        ),
      ),
    );
    return {
      rows: finalRows,
      messageOrder,
      skipped,
      images: [...bySha.values()].filter((image) => used.has(image.sha256)),
      imageReport: {
        unique: used.size,
        references,
        ignored: ignoredPictures,
        failed: imageWarnings.length,
      },
      imageWarnings,
    };
  }

  fingerprint(rows: BulkImportRow[], order: number[]): string {
    const canonical = rows
      .map(({ phone, messages }) => ({ phone, messages }))
      .sort((a, b) => a.phone.localeCompare(b.phone));
    return createHash('sha256')
      .update(JSON.stringify({ order, rows: canonical }))
      .digest('hex');
  }

  async template(): Promise<Buffer> {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Khách hàng');
    sheet.columns = [
      { header: 'SĐT', key: 'phone', width: 20 },
      { header: 'Tin nhắn 1', key: 'message1', width: 50 },
    ];
    sheet.getColumn(1).numFmt = '@';
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
}
