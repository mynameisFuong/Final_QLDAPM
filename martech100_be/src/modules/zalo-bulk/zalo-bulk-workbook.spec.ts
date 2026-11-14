import { Workbook } from 'exceljs';
import JSZip from 'jszip';
import {
  ZaloBulkWorkbookService,
  bulkPhone,
  validateBulkArchive,
} from './zalo-bulk-workbook.service';

jest.setTimeout(120_000);

async function upload(values: unknown[][], filename = 'customers.xlsx') {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Customers');
  sheet.addRow(['SĐT', 'Tin nhắn 1', 'Tin nhắn 2', 'Tin nhắn 3']);
  values.forEach((row) => sheet.addRow(row));
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return { buffer, size: buffer.length, originalname: filename };
}

describe('bulk workbook validation', () => {
  const service = new ZaloBulkWorkbookService();
  it('preserves exact text and configured order, skipping only empty cells', async () => {
    const rows = await service.parse(
      await upload([['0901234567', '  Tin 1\nĐúng nội dung  ', '', 'Tin 3']]),
      [3, 1, 2],
    );
    expect(rows).toEqual([
      {
        rowNumber: 2,
        phone: '+84901234567',
        messages: [
          { sourceColumn: 3, position: 0, content: 'Tin 3' },
          { sourceColumn: 1, position: 1, content: '  Tin 1\nĐúng nội dung  ' },
        ],
      },
    ]);
  });
  it('reads partially formatted (rich text) cells as their plain text, runs joined in order', async () => {
    const rows = await service.parse(
      await upload([
        [
          '0901234567',
          {
            richText: [
              { text: '☕ ' },
              { font: { bold: true }, text: 'Góc Cà phê AI' },
              { text: ' – Tối Thứ 6' },
            ],
          },
          'Tin 2',
        ],
      ]),
      [1, 2],
    );
    expect(rows[0].messages).toEqual([
      { sourceColumn: 1, position: 0, content: '☕ Góc Cà phê AI – Tối Thứ 6' },
      { sourceColumn: 2, position: 1, content: 'Tin 2' },
    ]);
  });
  it('normalizes +84, local and numeric Excel phones to one identity', async () => {
    expect(bulkPhone('(+84) 901-234-567')).toBe('+84901234567');
    const [row] = await service.parse(
      await upload([[901234567, 'hello', '', '']]),
      [1],
    );
    expect(row.phone).toBe('+84901234567');
  });
  it('keeps one row per unique phone and reports the repeated rows instead of failing the file', async () => {
    const parsed = await service.parseWorkbook(
      await upload([
        ['0901234567', 'first'],
        ['0901234568', 'other'],
        ['+84901234567', 'second'],
        ['0901234567', 'third'],
      ]),
      [1],
    );
    expect(
      parsed.rows.map((row) => [row.rowNumber, row.messages[0].content]),
    ).toEqual([
      [2, 'first'],
      [3, 'other'],
    ]);
    expect(parsed.skipped).toEqual([
      {
        rowNumber: 4,
        phone: '+84901234567',
        reason: 'DUPLICATE_PHONE',
        keptRowNumber: 2,
      },
      {
        rowNumber: 5,
        phone: '+84901234567',
        reason: 'DUPLICATE_PHONE',
        keptRowNumber: 2,
      },
    ]);
  });
  it('skips rows with an unusable phone and reports the original text, failing only when nothing is left', async () => {
    const parsed = await service.parseWorkbook(
      await upload([
        ['0901234567', 'ok'],
        ['0o12345678', 'letter o'],
        ['19001234', 'landline'],
        ['+84 901 234 568', 'spaces'],
      ]),
      [1],
    );
    expect(parsed.rows.map((row) => row.rowNumber)).toEqual([2, 5]);
    expect(parsed.skipped).toEqual([
      { rowNumber: 3, phone: '0o12345678', reason: 'INVALID_PHONE' },
      { rowNumber: 4, phone: '19001234', reason: 'INVALID_PHONE' },
    ]);
    await expect(
      service.parse(await upload([['19001234', 'x']]), [1]),
    ).rejects.toMatchObject({ status: 400 });
  });
  it.each([
    [['0901234567', { formula: '1+1', result: 2 }]],
    [[{ text: '0901234567', hyperlink: 'https://example.org' }, 'hello']],
    [['19001234', 'hello']],
    [['0901234567', 'x'.repeat(4001)]],
  ])('rejects invalid input without provider calls: %j', async (row) => {
    await expect(
      service.parse(await upload([row]), [1, 2, 3]),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('rejects malformed ZIPs and non-XLSX uploads', async () => {
    await expect(
      validateBulkArchive(Buffer.from('not a zip')),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.parse(await upload([['0901234567', 'hello']], 'bad.xlsm'), [1]),
    ).rejects.toMatchObject({ status: 400 });
  });
  it('rejects decompression bombs before workbook parsing', async () => {
    const zip = new JSZip();
    zip.file('xl/workbook.xml', 'x'.repeat(21 * 1024 * 1024));
    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
    });
    await expect(validateBulkArchive(buffer)).rejects.toMatchObject({
      status: 400,
    });
  });
  it('fingerprints semantic input independently of filenames and row order', async () => {
    const rows = await service.parse(
      await upload([
        ['0901234567', 'a'],
        ['0901234568', 'b'],
      ]),
      [1],
    );
    expect(service.fingerprint(rows, [1])).toBe(
      service.fingerprint([...rows].reverse(), [1]),
    );
    expect(service.fingerprint(rows, [1])).not.toBe(
      service.fingerprint(
        rows.map((r) => ({
          ...r,
          messages: r.messages.map((m) => ({ ...m, content: `${m.content} ` })),
        })),
        [1],
      ),
    );
  });
  it('generates the actual import template with text phone formatting', async () => {
    const workbook = new Workbook();
    await workbook.xlsx.load((await service.template()) as never);
    expect(workbook.worksheets[0].getCell('A1').value).toBe('SĐT');
    expect(workbook.worksheets[0].getColumn(1).numFmt).toBe('@');
  });
});
