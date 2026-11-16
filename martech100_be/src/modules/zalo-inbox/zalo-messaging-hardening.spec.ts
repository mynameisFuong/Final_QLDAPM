import { BadRequestException } from '@nestjs/common';
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { TextStyle } from 'zca-js';
import { PrismaService } from '../../prisma/prisma.service';
import { zaloImageDimensions } from '../zalo-personal/zalo-image-metadata';
import { ZaloUpstreamHttpError } from '../zalo-personal/zalo-http-transport';
import { ZaloPersonalConnector } from '../zalo-personal/zalo-personal.connector';
import { ZaloConfirmedSendPersistenceError } from '../zalo-personal/zalo-send-confirmation';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import { validateStyles, ZaloComposerService } from './zalo-composer.service';
import { publicDownloadAddress, ZaloFileService } from './zalo-file.service';
import {
  decodeMultipartZaloFilename,
  zaloContentDisposition,
  zaloFilename,
} from './zalo-filename';
import {
  prepareZaloUploads,
  validateZaloFiles,
  ZALO_FILE_BYTES,
} from './zalo-upload-validation';

const upload = (name = 'Báo cáo tháng 10 – Đặng Thị Hồng.pdf') => ({
  originalname: name,
  mimetype: 'application/pdf',
  buffer: Buffer.from('%PDF-1.7 test'),
});

function compoundFixture(stream: string, large = false) {
  const b = Buffer.alloc(large ? (110 * 128 + 1) * 512 : 1536);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(b);
  b.writeUInt16LE(0xfffe, 28);
  b.writeUInt16LE(9, 30);
  b.writeUInt32LE(large ? 110 : 1, 44);
  b.writeUInt32LE(0, 48);
  b.writeUInt32LE(large ? 110 : 0xfffffffe, 68);
  b.writeUInt32LE(large ? 1 : 0, 72);
  for (let i = 0; i < 109; i++)
    b.writeUInt32LE(i < (large ? 109 : 1) ? i + 1 : 0xffffffff, 76 + i * 4);
  b.write(stream, 512, 'utf16le');
  b.writeUInt16LE((stream.length + 1) * 2, 512 + 64);
  b[512 + 66] = 2;
  b.writeUInt32LE(0xfffffffe, 1024);
  if (large) {
    b.writeUInt32LE(111, (110 + 1) * 512);
    b.writeUInt32LE(0xfffffffe, (110 + 2) * 512 - 4);
  }
  return b;
}

function officeZipFixture(main: string) {
  const locals: Buffer[] = [],
    directory: Buffer[] = [];
  let offset = 0;
  for (const name of ['[Content_Types].xml', main]) {
    const filename = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, filename);
    directory.push(central, filename);
    offset += 30 + filename.length;
  }
  const central = Buffer.concat(directory),
    end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(2, 8);
  end.writeUInt16LE(2, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, central, end]);
}

describe('Zalo file safety and Unicode', () => {
  it.each([
    ['doc', 'application/msword', 'WordDocument'],
    ['xls', 'application/vnd.ms-excel', 'Workbook'],
  ])(
    'checks actual %s compound directory, including larger DIFAT files',
    (extension, mimetype, stream) => {
      for (const large of [false, true])
        expect(
          validateZaloFiles([
            {
              originalname: `Hợp đồng.${extension}`,
              mimetype,
              buffer: compoundFixture(stream, large),
            },
          ]),
        ).toHaveLength(1);
      expect(() =>
        validateZaloFiles([
          {
            originalname: `x.${extension}`,
            mimetype,
            buffer: compoundFixture('Other'),
          },
        ]),
      ).toThrow();
    },
  );
  it.each([
    [
      'docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'word/document.xml',
    ],
    [
      'xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'xl/workbook.xml',
    ],
    [
      'pptx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'ppt/presentation.xml',
    ],
  ])(
    'validates %s ZIP directory and refuses mismatched main documents',
    (extension, mimetype, main) => {
      expect(
        validateZaloFiles([
          {
            originalname: `Tài liệu.${extension}`,
            mimetype,
            buffer: officeZipFixture(main),
          },
        ]),
      ).toHaveLength(1);
      expect(() =>
        validateZaloFiles([
          {
            originalname: `Tài liệu.${extension}`,
            mimetype,
            buffer: officeZipFixture('wrong/document.xml'),
          },
        ]),
      ).toThrow();
    },
  );
  it('detects generic MIME from matching content and supplies native photo dimensions', () => {
    expect(
      validateZaloFiles([
        { ...upload(), mimetype: 'application/octet-stream' },
      ])[0].attachment.contentType,
    ).toBe('application/pdf');
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jwWQAAAAASUVORK5CYII=',
      'base64',
    );
    expect(zaloImageDimensions(png, 'image/png')).toEqual({
      width: 1,
      height: 1,
    });
    expect(() =>
      zaloImageDimensions(
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        'image/png',
      ),
    ).toThrow();
    const huge = Buffer.from(png);
    huge.writeUInt32BE(16384, 16);
    huge.writeUInt32BE(16384, 20);
    expect(() => zaloImageDimensions(huge, 'image/png')).toThrow();
  });
  it('preserves Vietnamese, combining marks and emoji; repairs multipart latin1 once', () => {
    for (const name of [
      'Báo cáo tháng 10 – Đặng Thị Hồng.pdf',
      'Hóa đơn 👩‍💻.pdf',
      'été.pdf',
    ]) {
      expect(zaloFilename(name)).toBe(name);
      expect(
        decodeMultipartZaloFilename(
          Buffer.from(name, 'utf8').toString('latin1'),
        ),
      ).toBe(name);
      expect(validateZaloFiles([upload(name)])[0].attachment.filename).toBe(
        name,
      );
      const disposition = zaloContentDisposition(name);
      expect(decodeURIComponent(disposition.split("UTF-8''")[1])).toBe(name);
    }
  });

  it.each([
    '../x.pdf',
    'a\\x.pdf',
    'a\r\nHeader: bad.pdf',
    'a\0.pdf',
    'a\u202epdf.exe',
    'a.pdf ',
    '.',
    'đ'.repeat(130) + '.pdf',
  ])('refuses unsafe name %p', (name) =>
    expect(() => zaloFilename(name)).toThrow(BadRequestException),
  );

  it('bounds individual and aggregate files and rejects fake Office ZIP', async () => {
    expect(() =>
      validateZaloFiles([
        { ...upload(), buffer: Buffer.alloc(ZALO_FILE_BYTES + 1) },
      ]),
    ).toThrow();
    expect(() =>
      validateZaloFiles([
        {
          originalname: 'fake.docx',
          mimetype:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          buffer: Buffer.from(
            'PK\x03\x04[Content_Types].xml word/document.xml',
          ),
        },
      ]),
    ).toThrow();
    await expect(
      prepareZaloUploads(
        Array.from({ length: 3 }, () => ({
          path: '/never-read',
          size: ZALO_FILE_BYTES,
          originalname: 'x.pdf',
          mimetype: 'application/pdf',
        })),
      ),
    ).rejects.toThrow();
  });

  it('validates private disk uploads and refuses modification before send', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'martech-zalo-test-'));
    try {
      const path = join(dir, 'blob');
      await writeFile(path, upload().buffer);
      const [file] = await prepareZaloUploads([
        {
          originalname: upload().originalname,
          mimetype: upload().mimetype,
          path,
          size: upload().buffer.length,
        },
      ]);
      expect(file.filename).toBe(upload().originalname);
      await writeFile(path, '%PDF-1.7 changed');
      await expect(file.load()).rejects.toThrow();
      expect(await readFile(path, 'utf8')).toContain('changed');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

function harness() {
  const destination = {
    accountId: 'account',
    threadId: 'peer',
    threadType: 'USER',
    account: { status: 'CONNECTED', connectionId: 'session' },
  };
  const prisma = {
    zaloConversation: { findFirst: jest.fn().mockResolvedValue(destination) },
    zaloInboxAction: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
    },
    zaloMessage: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const sync = {
    sendMessage: jest.fn().mockResolvedValue({ messageId: 'confirmed' }),
  };
  const connector = {
    sendContactCard: jest.fn().mockResolvedValue({ messageId: 'card-id' }),
  };
  const actions = new ZaloInboxActionsService(
    prisma as unknown as PrismaService,
    sync as unknown as ZaloInboxSyncService,
  );
  const composer = new ZaloComposerService(
    prisma as unknown as PrismaService,
    actions,
    sync as unknown as ZaloInboxSyncService,
    connector as unknown as ZaloPersonalConnector,
  );
  return { prisma, sync, actions, composer, connector };
}

describe('Zalo composer and durable sends', () => {
  it.each([
    [403, 'FAILED'],
    [429, 'FAILED'],
    [408, 'UNCERTAIN'],
    [502, 'UNCERTAIN'],
  ])('classifies upstream HTTP %s without retry', async (status, expected) => {
    const h = harness();
    h.sync.sendMessage.mockRejectedValue(
      new ZaloUpstreamHttpError(Number(status)),
    );
    await expect(
      h.actions.sendFiles('owner', 'conv', 'files', [upload()]),
    ).rejects.toMatchObject({ status: 503 });
    expect(h.sync.sendMessage).toHaveBeenCalledTimes(1);
    const writes = h.prisma.zaloInboxAction.update.mock.calls as unknown as [
      { data: { response?: { files: { status: string }[] } } },
    ][];
    const result = writes
      .map(([arg]) => arg.data.response)
      .filter(Boolean)
      .at(-1);
    expect(result?.files[0].status).toBe(expected);
  });
  afterEach(() => {
    jest.useRealTimers();
    delete process.env.ZALO_COMPOSER_PRESETS_JSON;
  });

  it('validates native UTF-16 style ranges and refuses split emoji', () => {
    expect(
      validateStyles('Xin chào 👩', [{ start: 0, len: 8, st: TextStyle.Bold }]),
    ).toHaveLength(1);
    expect(() =>
      validateStyles('👩', [{ start: 1, len: 1, st: TextStyle.Bold }]),
    ).toThrow();
    expect(() =>
      validateStyles('abc', [{ start: 0, len: 4, st: TextStyle.Bold }]),
    ).toThrow();
  });

  it('sends native cards and formatted text only to an owned destination', async () => {
    const h = harness();
    await expect(
      h.composer.sendCard('owner', 'conv', {
        requestId: 'card',
        contactUserId: '123',
      }),
    ).resolves.toMatchObject({ sent: true, messageId: 'card-id' });
    expect(h.connector.sendContactCard).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: 'session',
        contactUserId: '123',
      }),
    );
    const styles = [{ start: 0, len: 3, st: TextStyle.Bold }];
    await h.composer.sendRichText('owner', 'conv', {
      requestId: 'rich',
      message: 'Xin chào',
      styles,
    });
    expect(h.sync.sendMessage).toHaveBeenCalledWith(
      'owner',
      'account',
      'peer',
      'Xin chào',
      undefined,
      undefined,
      undefined,
      styles,
    );
    h.prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      h.composer.sendCard('other-owner', 'conv', {
        requestId: 'denied',
        contactUserId: '123',
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(h.connector.sendContactCard).toHaveBeenCalledTimes(1);
    expect(h.prisma.zaloConversation.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: { id: 'conv', account: { userId: 'other-owner' } },
      }),
    );
  });

  it('never claims acceptance for a zero/missing provider id', async () => {
    const h = harness();
    h.connector.sendContactCard.mockResolvedValue({ messageId: '0' });
    await expect(
      h.composer.sendCard('owner', 'conv', {
        requestId: 'card',
        contactUserId: '123',
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(h.prisma.zaloInboxAction.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { status: 'UNCERTAIN' } }),
    );
  });

  it('keeps templates and bank text scoped to the configured owner', async () => {
    const h = harness();
    const ownerId = '00000000-0000-4000-8000-000000000001';
    process.env.ZALO_COMPOSER_PRESETS_JSON = JSON.stringify([
      {
        ownerId,
        id: 'bank',
        kind: 'bank',
        label: 'Ngân hàng',
        text: 'Ngân hàng: cấu hình thử',
      },
    ]);
    expect(h.composer.listPresets('other').items).toEqual([]);
    await expect(
      h.composer.sendPreset('other', 'conv', {
        requestId: 'bank',
        kind: 'bank',
        presetId: 'bank',
      }),
    ).rejects.toMatchObject({ status: 404 });
    await h.composer.sendPreset(ownerId, 'conv', {
      requestId: 'bank',
      kind: 'bank',
      presetId: 'bank',
    });
    expect(h.sync.sendMessage.mock.calls[0][3]).toBe('Ngân hàng: cấu hình thử');
    process.env.ZALO_COMPOSER_PRESETS_JSON = '{secret-invalid';
    expect(() => h.composer.listPresets(ownerId)).toThrow('Cấu hình mẫu');
  });

  it('preserves confirmed file ids when local persistence fails', async () => {
    const h = harness();
    h.sync.sendMessage.mockRejectedValueOnce(
      new ZaloConfirmedSendPersistenceError('accepted'),
    );
    const result = await h.actions.sendFiles('owner', 'conv', 'files', [
      upload(),
    ]);
    expect(result.files[0]).toMatchObject({
      status: 'SUCCESS',
      phase: 'sent',
      messageId: 'accepted',
      errorCode: 'LOCAL_PERSISTENCE_FAILED',
      retrySafe: false,
    });
  });

  it('publishes all stages without persisting file bytes', async () => {
    const h = harness();
    const stages: string[] = [];
    h.prisma.zaloInboxAction.update.mockImplementation(
      async (arg: { data: { response?: { files?: { phase: string }[] } } }) => {
        const phase = arg.data.response?.files?.[0].phase;
        if (phase) stages.push(phase);
        expect(JSON.stringify(arg)).not.toContain('"type":"Buffer"');
        return {};
      },
    );
    await h.actions.sendFiles('owner', 'conv', 'files', [upload()]);
    expect(stages).toEqual(
      expect.arrayContaining(['pending', 'uploading', 'sending', 'sent']),
    );
  });

  it('holds concurrency slots during timed-out sends and never starts the next file', async () => {
    jest.useFakeTimers();
    const h = harness();
    const releases: ((value: { messageId: string }) => void)[] = [];
    h.sync.sendMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          releases.push(resolve);
        }),
    );
    const one = h.actions.sendFiles('owner', 'conv', 'one', [
      upload(),
      upload('b.pdf'),
    ]);
    const two = h.actions.sendFiles('owner', 'conv', 'two', [upload()]);
    const rejected = Promise.all([
      expect(one).rejects.toMatchObject({ status: 503 }),
      expect(two).rejects.toMatchObject({ status: 503 }),
    ]);
    await jest.advanceTimersByTimeAsync(90001);
    await rejected;
    await expect(
      h.actions.sendFiles('owner', 'conv', 'three', [upload()]),
    ).rejects.toMatchObject({ status: 503 });
    expect(h.sync.sendMessage).toHaveBeenCalledTimes(2);
    for (const release of releases) release({ messageId: 'late' });
    await jest.advanceTimersByTimeAsync(0);
    expect(h.sync.sendMessage).toHaveBeenCalledTimes(2);
  });
});

describe('owner-scoped file access', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '192.168.1.1',
    '100.64.0.1',
    '::1',
    '::ffff:127.0.0.1',
    'fe80::1',
    '2001:db8::1',
  ])('blocks SSRF address %s', (address) =>
    expect(publicDownloadAddress(address)).toBe(false),
  );
  it('allows public IPs only', () => {
    expect(publicDownloadAddress('8.8.8.8')).toBe(true);
    expect(publicDownloadAddress('2606:4700:4700::1111')).toBe(true);
  });
  it('checks ownership before CDN access, refuses unconfigured hosts and exposes Unicode metadata', async () => {
    const h = harness();
    const service = new ZaloFileService(h.prisma as unknown as PrismaService);
    await expect(service.download('other', 'message')).rejects.toMatchObject({
      status: 404,
    });
    expect(h.prisma.zaloMessage.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          conversation: { account: { userId: 'other' } },
        }),
      }),
    );
    h.prisma.zaloMessage.findFirst.mockResolvedValue({
      attachment: {
        fileUrl: 'https://untrusted.invalid/file',
        title: upload().originalname,
        size: 42,
      },
    } as never);
    await expect(service.metadata('owner', 'message')).resolves.toMatchObject({
      filename: upload().originalname,
      size: 42,
    });
    await expect(service.download('owner', 'message')).rejects.toMatchObject({
      status: 503,
    });
  });
});
