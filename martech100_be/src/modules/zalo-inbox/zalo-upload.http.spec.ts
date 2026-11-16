import {
  Body,
  Controller,
  INestApplication,
  Post,
  UploadedFiles,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import { access, readdir } from 'fs/promises';
import { tmpdir } from 'os';
import request from 'supertest';
import { SendZaloFilesDto } from './dto/send-zalo-files.dto';
import { ZaloFilesUploadInterceptor } from './zalo-files-upload.interceptor';
import {
  DiskZaloFile,
  prepareZaloUploads,
  ZALO_FILE_BYTES,
} from './zalo-upload-validation';

const paths: string[] = [];
@Controller('upload')
class UploadHarness {
  @Post()
  @UseInterceptors(ZaloFilesUploadInterceptor)
  async upload(
    @Body() _dto: SendZaloFilesDto,
    @UploadedFiles() files: DiskZaloFile[],
  ) {
    paths.push(...files.map((file) => file.path));
    const validated = await prepareZaloUploads(files);
    return validated.map((file) => ({
      filename: file.filename,
      size: file.size,
      sha256: file.sha256,
    }));
  }
}

describe('multipart upload pipeline (HTTP, no provider or database)', () => {
  let app: INestApplication;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UploadHarness],
    }).compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  afterEach(async () => {
    for (const path of paths.splice(0)) {
      for (let attempt = 0; attempt < 50; attempt++) {
        if (
          !(await access(path).then(
            () => true,
            () => false,
          ))
        )
          break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await expect(access(path)).rejects.toMatchObject({ code: 'ENOENT' });
    }
  });
  const form = () =>
    request(app.getHttpServer())
      .post('/upload')
      .field('conversationId', randomUUID())
      .field('requestId', randomUUID())
      .field('confirm', 'true');

  it.each(['Hợp đồng Nguyễn Văn Ánh.pdf', 'Ã©.pdf', '  Hóa đơn.pdf'])(
    'round-trips UTF-8 multipart filename %s and cleans private files',
    async (name) => {
      const response = await form()
        .attach('files', Buffer.from('%PDF-1.7 test'), {
          filename: name,
          contentType: 'application/pdf',
        })
        .expect(201);
      expect(response.body[0].filename).toBe(name);
      expect(response.body[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    },
  );
  it('rejects false confirmation, spoofed content and unknown fields', async () => {
    await request(app.getHttpServer())
      .post('/upload')
      .field('conversationId', randomUUID())
      .field('requestId', randomUUID())
      .field('confirm', 'false')
      .attach('files', Buffer.from('%PDF-1.7 test'), {
        filename: 'a.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    await form()
      .attach('files', Buffer.from('fake'), {
        filename: 'a.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    await form()
      .field('ownerId', 'forged')
      .attach('files', Buffer.from('hello'), {
        filename: 'a.txt',
        contentType: 'text/plain',
      })
      .expect(400);
  });
  it('rejects oversized uploads while streaming and removes partial temporary data', async () => {
    const before = new Set(await readdir(tmpdir()));
    await form()
      .attach('files', Buffer.alloc(ZALO_FILE_BYTES + 1, 65), {
        filename: 'large.txt',
        contentType: 'text/plain',
      })
      .expect(413);
    for (let attempt = 0; attempt < 50; attempt++) {
      const leftovers = (await readdir(tmpdir())).filter(
        (dir) => dir.startsWith('martech-zalo-') && !before.has(dir),
      );
      if (!leftovers.length) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(
      (await readdir(tmpdir())).filter(
        (dir) => dir.startsWith('martech-zalo-') && !before.has(dir),
      ),
    ).toEqual([]);
  });
  it('rejects more than five files', async () => {
    let upload = form();
    for (let i = 0; i < 6; i++)
      upload = upload.attach('files', Buffer.from('hello'), {
        filename: `${i}.txt`,
        contentType: 'text/plain',
      });
    await upload.expect(400);
  });
});
