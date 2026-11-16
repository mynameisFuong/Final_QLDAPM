import { createHash } from 'crypto';
import {
  jpegImage,
  pictureWorkbook,
  pngImage,
} from '../../test-setup/zalo-bulk-xlsx';
import { ZaloBulkWorkbookService } from './zalo-bulk-workbook.service';

jest.setTimeout(120_000);

const service = new ZaloBulkWorkbookService();
const header = ['SĐT', 'Tin nhắn 1', 'Tin nhắn 2', 'Tin nhắn 3'];
const upload = (buffer: Buffer) => ({
  buffer,
  size: buffer.length,
  originalname: 'customers.xlsx',
});
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const summary = (rows: { messages: object[] }[]) =>
  rows.map((row) =>
    row.messages.map((message) => {
      const { kind, sourceColumn, content, sha256 } = message as {
        kind?: string;
        sourceColumn: number;
        content: string;
        sha256?: string;
      };
      return kind
        ? [sourceColumn, kind, sha256]
        : [sourceColumn, 'TEXT', content];
    }),
  );

describe.each([
  ['Picture in Cell (Excel rich value)', 'rich' as const],
  ['cell image formula (WPS DISPIMG)', 'wps' as const],
])('bulk workbook pictures: %s', (_label, style) => {
  const first = pngImage(24, 16, 10);
  const second = jpegImage(640, 480, 7);

  it('maps each picture to its own customer and column, in column order, skipping blank cells', async () => {
    const buffer = await pictureWorkbook({
      style,
      header,
      rows: [
        ['0901234567', 'Xin chào', { picture: first }, 'Kết thúc'],
        ['0901234568', null, { picture: second }, { picture: first }],
        ['0901234569', 'chỉ chữ', null, null],
      ],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(summary(parsed.rows)).toEqual([
      [
        [1, 'TEXT', 'Xin chào'],
        [2, 'IMAGE', sha(first)],
        [3, 'TEXT', 'Kết thúc'],
      ],
      [
        [2, 'IMAGE', sha(second)],
        [3, 'IMAGE', sha(first)],
      ],
      [[1, 'TEXT', 'chỉ chữ']],
    ]);
    expect(parsed.rows[1].messages.map((message) => message.position)).toEqual([
      0, 1,
    ]);
    expect(parsed.imageReport).toEqual({
      unique: 2,
      references: 3,
      ignored: 0,
      failed: 0,
    });
    expect(
      parsed.images.map((image) => [
        image.sha256,
        image.contentType,
        image.width,
        image.height,
        image.size,
      ]),
    ).toEqual([
      [sha(first), 'image/png', 24, 16, first.length],
      [sha(second), 'image/jpeg', 640, 480, second.length],
    ]);
    expect(
      parsed.images.every((image) =>
        /^image-[0-9a-f]{12}\./.test(image.filename),
      ),
    ).toBe(true);
    expect(parsed.rows[0].messages[1].content).toBe(
      `[Ảnh] ${parsed.images[0].filename}`,
    );
  });

  it('honours an explicit message order and counts pictures outside it as ignored', async () => {
    const buffer = await pictureWorkbook({
      style,
      header,
      rows: [['0901234567', 'a', { picture: first }, 'c']],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer), [3, 1]);
    expect(summary(parsed.rows)).toEqual([
      [
        [3, 'TEXT', 'c'],
        [1, 'TEXT', 'a'],
      ],
    ]);
    expect(parsed.images).toEqual([]);
    expect(parsed.imageReport).toEqual({
      unique: 0,
      references: 0,
      ignored: 1,
      failed: 0,
    });
  });

  it('does not store pictures that belong only to skipped duplicate or invalid rows', async () => {
    const buffer = await pictureWorkbook({
      style,
      header,
      rows: [
        ['0901234567', 'keep', { picture: first }],
        ['0901234567', 'duplicate', { picture: second }],
        ['123', 'invalid', { picture: second }],
      ],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.skipped.map((row) => row.reason)).toEqual([
      'DUPLICATE_PHONE',
      'INVALID_PHONE',
    ]);
    expect(parsed.images.map((image) => image.sha256)).toEqual([sha(first)]);
  });
});

describe('bulk workbook anchored pictures', () => {
  const photo = pngImage(30, 30, 20);
  const other = jpegImage(100, 80, 3);

  it('maps floating pictures to the cell holding their top-left corner, after any text in it', async () => {
    const buffer = await pictureWorkbook({
      header,
      rows: [
        ['0901234567', 'hello', null, null],
        ['0901234568', null, 'caption', null],
      ],
      anchored: [
        { row: 2, column: 3, image: photo },
        { row: 3, column: 4, image: other },
        { row: 3, column: 3, image: photo },
      ],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(summary(parsed.rows)).toEqual([
      [
        [1, 'TEXT', 'hello'],
        [2, 'IMAGE', sha(photo)],
      ],
      [
        [2, 'TEXT', 'caption'],
        [2, 'IMAGE', sha(photo)],
        [3, 'IMAGE', sha(other)],
      ],
    ]);
    expect(parsed.imageReport).toEqual({
      unique: 2,
      references: 3,
      ignored: 0,
      failed: 0,
    });
  });

  it('keeps several pictures in one cell in left-to-right, top-to-bottom order', async () => {
    const buffer = await pictureWorkbook({
      header,
      rows: [['0901234567', null, null, null]],
      anchored: [
        { row: 2, column: 2, image: other, colOff: 0.6 },
        { row: 2, column: 2, image: photo, colOff: 0.1 },
      ],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(summary(parsed.rows)).toEqual([
      [
        [1, 'IMAGE', sha(photo)],
        [1, 'IMAGE', sha(other)],
      ],
    ]);
  });

  it('ignores pictures over the phone column, the header row or unrelated columns', async () => {
    const buffer = await pictureWorkbook({
      header: [...header, 'Ghi chú'],
      rows: [['0901234567', 'hello', null, null, null]],
      anchored: [
        { row: 2, column: 1, image: photo },
        { row: 1, column: 2, image: photo },
        { row: 2, column: 5, image: other },
      ],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(summary(parsed.rows)).toEqual([[[1, 'TEXT', 'hello']]]);
    expect(parsed.images).toEqual([]);
    expect(parsed.imageReport).toEqual({
      unique: 0,
      references: 0,
      ignored: 3,
      failed: 0,
    });
  });

  it('warns about an unusable picture, naming the cell, and skips only that message', async () => {
    const forged = Buffer.concat([
      Buffer.from([0x89, 0x01, 0x02, 0x03]),
      Buffer.alloc(32),
    ]);
    const buffer = await pictureWorkbook({
      header,
      rows: [
        ['0901234567', 'before', null, 'after'],
        ['0901234568', null, null, null],
        ['0901234569', 'fine', null, null],
      ],
      anchored: [
        { row: 2, column: 3, image: forged },
        { row: 3, column: 3, image: forged },
        { row: 4, column: 3, image: photo },
      ],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(summary(parsed.rows)).toEqual([
      [
        [1, 'TEXT', 'before'],
        [3, 'TEXT', 'after'],
      ],
      [],
      [
        [1, 'TEXT', 'fine'],
        [2, 'IMAGE', sha(photo)],
      ],
    ]);
    expect(parsed.rows[0].messages.map((message) => message.position)).toEqual([
      0, 1,
    ]);
    expect(parsed.imageWarnings).toEqual([
      {
        rowNumber: 2,
        cell: 'C2',
        sourceColumn: 2,
        reason: 'UNSUPPORTED_IMAGE',
      },
      {
        rowNumber: 3,
        cell: 'C3',
        sourceColumn: 2,
        reason: 'UNSUPPORTED_IMAGE',
      },
    ]);
    expect(parsed.imageReport).toEqual({
      unique: 1,
      references: 1,
      ignored: 0,
      failed: 2,
    });
    expect(parsed.images.map((image) => image.sha256)).toEqual([sha(photo)]);
  });

  it('warns about a picture larger than 5 MB without rejecting the file', async () => {
    const huge = Buffer.concat([photo, Buffer.alloc(5 * 1024 * 1024 + 1)]);
    const buffer = await pictureWorkbook({
      header,
      rows: [['0901234567', 'hello', null, null]],
      anchored: [{ row: 2, column: 3, image: huge }],
    });
    const parsed = await service.parseWorkbookInline(upload(buffer));
    expect(summary(parsed.rows)).toEqual([[[1, 'TEXT', 'hello']]]);
    expect(parsed.imageWarnings).toEqual([
      expect.objectContaining({ cell: 'C2', reason: 'IMAGE_TOO_LARGE' }),
    ]);
  });

  it('parses small workbooks on the calling thread without starting a worker', async () => {
    const run = jest.spyOn(
      service as unknown as { run: () => Promise<unknown> },
      'run',
    );
    const buffer = await pictureWorkbook({
      header,
      rows: [['0901234567', null, { picture: photo }, null]],
    });
    const parsed = await service.parseWorkbook(upload(buffer));
    expect(run).not.toHaveBeenCalled();
    expect(Buffer.isBuffer(parsed.images[0].data)).toBe(true);
    expect(parsed.images[0].data.equals(photo)).toBe(true);
    run.mockRestore();
  });

  it('hands large workbooks to a worker thread and gets pictures back as real Buffers', async () => {
    const run = jest.spyOn(
      service as unknown as { run: () => Promise<unknown> },
      'run',
    );
    const buffer = await pictureWorkbook({
      header,
      rows: Array.from({ length: 5000 }, (_, index) => [
        `09${String(10_000_000 + index)}`,
        `Tin nhắn số ${index}`,
        { picture: photo },
        null,
      ]),
    });
    const parsed = await service.parseWorkbook(upload(buffer));
    expect(run).toHaveBeenCalledTimes(1);
    expect(parsed.rows).toHaveLength(5000);
    expect(Buffer.isBuffer(parsed.images[0].data)).toBe(true);
    expect(parsed.images[0].data.equals(photo)).toBe(true);
    run.mockRestore();
  });

  it('still rejects a hostile or non-xlsx upload on the fast path', async () => {
    await expect(
      service.parseWorkbook({
        buffer: Buffer.from('not a zip'),
        size: 9,
        originalname: 'customers.xlsx',
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

describe('bulk workbook fingerprints with pictures', () => {
  const photo = pngImage(8, 8, 1);
  const edited = pngImage(8, 8, 2);

  it('leaves the fingerprint of text-only workbooks exactly as before pictures existed', async () => {
    const buffer = await pictureWorkbook({
      header,
      rows: [
        ['0901234568', 'b', 'x'],
        ['0901234567', 'a', null, 'z'],
      ],
    });
    const { rows, messageOrder } = await service.parseWorkbookInline(
      upload(buffer),
    );
    const legacy = createHash('sha256')
      .update(
        JSON.stringify({
          order: messageOrder,
          rows: [
            {
              phone: '+84901234567',
              messages: [
                { sourceColumn: 1, position: 0, content: 'a' },
                { sourceColumn: 3, position: 1, content: 'z' },
              ],
            },
            {
              phone: '+84901234568',
              messages: [
                { sourceColumn: 1, position: 0, content: 'b' },
                { sourceColumn: 2, position: 1, content: 'x' },
              ],
            },
          ],
        }),
      )
      .digest('hex');
    expect(service.fingerprint(rows, messageOrder)).toBe(legacy);
  });

  it('changes when a picture changes but not when the same picture is pasted again', async () => {
    const build = async (image: Buffer) => {
      const parsed = await service.parseWorkbookInline(
        upload(
          await pictureWorkbook({
            header,
            rows: [['0901234567', 'hi', { picture: image }]],
          }),
        ),
      );
      return service.fingerprint(parsed.rows, parsed.messageOrder);
    };
    expect(await build(photo)).toBe(await build(photo));
    expect(await build(photo)).not.toBe(await build(edited));
  });
});
