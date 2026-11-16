import { lookup } from 'dns/promises';
import { EventEmitter } from 'events';
import { IncomingMessage, ClientRequest } from 'http';
import { request } from 'https';
import { Readable } from 'stream';
import { PrismaService } from '../../prisma/prisma.service';
import { ZaloFileService } from './zalo-file.service';
import { ZALO_TOTAL_BYTES } from './zalo-upload-validation';

jest.mock('dns/promises', () => ({ lookup: jest.fn() }));
jest.mock('https', () => ({ request: jest.fn() }));

describe('authenticated CDN streaming (no real network)', () => {
  const originalHosts = process.env.ZALO_DOWNLOAD_ALLOWED_HOSTS;
  const lookupMock = jest.mocked(lookup);
  const requestMock = jest.mocked(request);
  let service: ZaloFileService;
  let upstream: IncomingMessage;
  let requestOptions: unknown;

  beforeEach(() => {
    process.env.ZALO_DOWNLOAD_ALLOWED_HOSTS = 'cdn.fixture.invalid';
    lookupMock.mockReset();
    requestMock.mockReset();
    lookupMock.mockResolvedValue([{ address: '8.8.8.8', family: 4 }] as never);
    service = new ZaloFileService({
      zaloMessage: {
        findFirst: jest.fn().mockResolvedValue({
          attachment: {
            href: 'https://cdn.fixture.invalid/file?signature=private',
            title: 'Hợp đồng Ánh.pdf',
            size: 7,
          },
        }),
      },
    } as unknown as PrismaService);
    upstream = Readable.from([Buffer.from('content')]) as IncomingMessage;
    upstream.statusCode = 200;
    upstream.headers = {};
    requestMock.mockImplementation(((
      options: unknown,
      callback: (response: IncomingMessage) => void,
    ) => {
      requestOptions = options;
      const req = new EventEmitter() as ClientRequest;
      req.setTimeout = jest.fn().mockReturnValue(req);
      req.end = jest.fn(() => {
        queueMicrotask(() => {
          callback(upstream);
          req.emit('response', upstream);
        });
        return req;
      });
      req.destroy = jest.fn(() => {
        req.emit('error', new Error('fixture'));
        return req;
      });
      return req;
    }) as typeof request);
  });
  afterEach(() => {
    if (originalHosts === undefined)
      delete process.env.ZALO_DOWNLOAD_ALLOWED_HOSTS;
    else process.env.ZALO_DOWNLOAD_ALLOWED_HOSTS = originalHosts;
    upstream.destroy();
    jest.useRealTimers();
  });

  it('pins the public IP, retains TLS hostname, streams bytes and emits RFC 8187 disposition', async () => {
    const file = await service.download('owner', 'message');
    expect(requestOptions).toMatchObject({
      hostname: '8.8.8.8',
      servername: 'cdn.fixture.invalid',
      headers: { Host: 'cdn.fixture.invalid', 'Accept-Encoding': 'identity' },
    });
    const chunks: Buffer[] = [];
    for await (const chunk of file.getStream()) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString()).toBe('content');
    const headers = file.getHeaders();
    expect(headers.type).toBe('application/octet-stream');
    expect(decodeURIComponent(headers.disposition!.split("UTF-8''")[1])).toBe(
      'Hợp đồng Ánh.pdf',
    );
    expect(JSON.stringify(requestOptions)).not.toContain('Authorization');
  });

  it('rejects a private DNS result without making a request', async () => {
    lookupMock.mockResolvedValue([
      { address: '127.0.0.1', family: 4 },
    ] as never);
    await expect(service.download('owner', 'message')).rejects.toMatchObject({
      status: 502,
    });
    expect(requestMock).not.toHaveBeenCalled();
  });

  it.each([302, 403, 500])(
    'refuses HTTP %s, never follows redirects and sanitizes errors',
    async (status) => {
      upstream.statusCode = status;
      await expect(service.download('owner', 'message')).rejects.toThrow(
        'Không thể tải tệp',
      );
      expect(requestMock).toHaveBeenCalledTimes(1);
      expect(upstream.destroyed).toBe(true);
    },
  );

  it('rejects oversized declared content before streaming', async () => {
    upstream.headers = { 'content-length': String(ZALO_TOTAL_BYTES + 1) };
    await expect(service.download('owner', 'message')).rejects.toMatchObject({
      status: 502,
    });
    expect(upstream.destroyed).toBe(true);
  });

  it('caps actual streamed bytes even without a Content-Length header', async () => {
    upstream.destroy();
    const chunk = Buffer.alloc(1024 * 1024);
    upstream = Readable.from(
      (async function* () {
        for (let i = 0; i < 51; i++) yield chunk;
      })(),
    ) as IncomingMessage;
    upstream.statusCode = 200;
    upstream.headers = {};
    const file = await service.download('owner', 'message');
    const consume = async () => {
      for await (const chunk of file.getStream()) {
        void chunk; /* Backpressure, no accumulation. */
      }
    };
    await expect(consume()).rejects.toThrow('File exceeds download limit');
    expect(upstream.destroyed).toBe(true);
  });

  it('destroys the upstream when the client cancels', async () => {
    const file = await service.download('owner', 'message');
    file.getStream().destroy();
    await new Promise((resolve) => setImmediate(resolve));
    expect(upstream.destroyed).toBe(true);
  });
});
