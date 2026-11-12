import {
  BadGatewayException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  StreamableFile,
} from '@nestjs/common';
import { lookup } from 'dns/promises';
import { request } from 'https';
import { BlockList, isIP } from 'net';
import { Transform } from 'stream';
import { PrismaService } from '../../prisma/prisma.service';
import { zaloContentDisposition, zaloFilename } from './zalo-filename';
import { ZALO_TOTAL_BYTES } from './zalo-upload-validation';

const blocked = new BlockList();
const blocked6 = new BlockList();
blocked6.addSubnet('2001::', 23, 'ipv6');
blocked6.addSubnet('2001:db8::', 32, 'ipv6');
blocked6.addSubnet('2002::', 16, 'ipv6');
blocked6.addSubnet('3fff::', 20, 'ipv6');
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  blocked.addSubnet(address, prefix, 'ipv4');

export function publicDownloadAddress(address: string): boolean {
  return isIP(address) === 4
    ? !blocked.check(address, 'ipv4')
    : isIP(address) === 6 &&
        /^[23][0-9a-f]{3}:/i.test(address) &&
        !blocked6.check(address, 'ipv6');
}

/** No arbitrary URL input, redirects, credentials, or whole-file buffering. */
@Injectable()
export class ZaloFileService {
  private activeDownloads = 0;
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async metadata(ownerId: string, messageId: string) {
    const file = await this.find(ownerId, messageId);
    return {
      messageId,
      filename: file.filename,
      contentType: file.contentType,
      size: file.size,
      downloadPath: `/api/v1/inbox/zalo/messages/${messageId}/file`,
    };
  }

  async download(ownerId: string, messageId: string) {
    const file = await this.find(ownerId, messageId);
    const allowed = (process.env.ZALO_DOWNLOAD_ALLOWED_HOSTS || '')
      .split(',')
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean);
    const url = new URL(file.url);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      !allowed.includes(url.hostname.toLowerCase())
    )
      throw new ServiceUnavailableException({
        error: 'DOWNLOAD_HOST_NOT_ALLOWED',
        message: 'CDN tệp chưa được cấu hình cho tải xuống an toàn.',
      });
    if (this.activeDownloads >= 8)
      throw new ServiceUnavailableException('Có quá nhiều lượt tải tệp.');
    this.activeDownloads++;
    try {
      const addresses = await this.resolve(url.hostname);
      if (
        !addresses.length ||
        addresses.some(({ address }) => !publicDownloadAddress(address))
      )
        throw new BadGatewayException('Địa chỉ CDN không được phép.');
      const address = addresses[0];
      const response = await new Promise<import('http').IncomingMessage>(
        (resolve, reject) => {
          const req = request(
            {
              hostname: address.address,
              family: address.family,
              servername: url.hostname,
              port: 443,
              path: url.pathname + url.search,
              method: 'GET',
              headers: { Host: url.hostname, 'Accept-Encoding': 'identity' },
            },
            resolve,
          );
          req.on('error', reject);
          const deadline = setTimeout(
            () => req.destroy(new Error('CDN connection timeout')),
            30_000,
          );
          req.once('response', () => clearTimeout(deadline));
          req.once('error', () => clearTimeout(deadline));
          req.setTimeout(30_000, () => req.destroy(new Error('CDN timeout')));
          req.end();
        },
      );
      if (
        response.statusCode !== 200 ||
        (response.headers['content-encoding'] &&
          response.headers['content-encoding'] !== 'identity') ||
        Number(response.headers['content-length']) > ZALO_TOTAL_BYTES
      ) {
        response.destroy();
        throw new BadGatewayException('Không thể tải tệp từ CDN.');
      }
      let bytes = 0;
      const stream = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          bytes += chunk.length;
          done(
            bytes > ZALO_TOTAL_BYTES
              ? new Error('File exceeds download limit')
              : null,
            chunk,
          );
        },
      });
      // Nest attaches its response handler after this promise resolves.
      stream.on('error', () => undefined);
      const timer = setTimeout(
        () => response.destroy(new Error('CDN timeout')),
        30_000,
      );
      stream.on('close', () => {
        clearTimeout(timer);
        response.destroy();
        this.activeDownloads--;
      });
      response.on('error', () =>
        stream.destroy(new Error('CDN stream failed')),
      );
      response.on('aborted', () =>
        stream.destroy(new Error('CDN stream interrupted')),
      );
      response.pipe(stream);
      return new StreamableFile(stream, {
        type: 'application/octet-stream',
        disposition: zaloContentDisposition(file.filename),
      });
    } catch (error) {
      this.activeDownloads--;
      if (
        error instanceof ServiceUnavailableException ||
        error instanceof BadGatewayException
      )
        throw error;
      throw new BadGatewayException('Không thể tải tệp từ CDN.');
    }
  }

  private async resolve(hostname: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        lookup(hostname, { all: true }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('CDN DNS timeout')),
            30_000,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async find(ownerId: string, messageId: string) {
    const row = await this.prisma.zaloMessage.findFirst({
      where: {
        id: messageId,
        deletedAt: null,
        hiddenForSelfAt: null,
        undoneAt: null,
        conversation: { account: { userId: ownerId } },
      },
      select: { attachment: true },
    });
    const raw = row?.attachment;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw new NotFoundException('Không tìm thấy tệp.');
    const first = (keys: string[]) =>
      keys
        .map((key) => raw[key])
        .find((value): value is string => typeof value === 'string' && !!value);
    const url = first([
      'fileUrl',
      'hdUrl',
      'href',
      'url',
      'photoUrl',
      'videoUrl',
    ]);
    const filename = zaloFilename(
      first(['fileName', 'filename', 'title', 'name']) || 'attachment.bin',
    );
    if (!url || !URL.canParse(url))
      throw new NotFoundException('Tệp chưa có URL do Zalo xác nhận.');
    const size = Number(raw.fileSize ?? raw.filesize ?? raw.size);
    return {
      url,
      filename,
      contentType:
        first(['mimeType', 'mimetype', 'contentType']) ||
        'application/octet-stream',
      size: Number.isSafeInteger(size) && size >= 0 ? size : null,
    };
  }
}
