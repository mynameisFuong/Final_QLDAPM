import { PrismaService } from '../../prisma/prisma.service';
import { ZaloPersonalOutgoingAttachment } from '../zalo-personal/zalo-personal.connector';
import {
  BULK_ASSET_CACHE_BYTES,
  BULK_ASSET_INSERT_BYTES,
  BulkParsedImage,
  BulkProviderError,
} from './zalo-bulk.types';

export class ZaloBulkAssetStore {
  private readonly cache = new Map<string, ZaloPersonalOutgoingAttachment>();
  private cached = 0;

  constructor(private readonly prisma: PrismaService) {}

  async save(
    userId: string,
    images: BulkParsedImage[],
  ): Promise<Map<string, string>> {
    const ids = new Map<string, string>();
    const find = async (shas: string[]) => {
      for (let offset = 0; offset < shas.length; offset += 1_000)
        for (const asset of await this.prisma.zaloBulkAsset.findMany({
          where: { userId, sha256: { in: shas.slice(offset, offset + 1_000) } },
          select: { id: true, sha256: true },
        }))
          ids.set(asset.sha256, asset.id);
    };
    await find(images.map((image) => image.sha256));
    let batch: BulkParsedImage[] = [];
    let bytes = 0;
    const flush = async () => {
      if (!batch.length) return;
      await this.prisma.zaloBulkAsset.createMany({
        data: batch.map((image) => ({
          userId,
          sha256: image.sha256,
          contentType: image.contentType,
          filename: image.filename,
          size: image.size,
          width: image.width,
          height: image.height,
          data: image.data,
        })),
        skipDuplicates: true,
      });
      await find(batch.map((image) => image.sha256));
      batch = [];
      bytes = 0;
    };
    for (const image of images) {
      if (ids.has(image.sha256)) continue;
      if (bytes + image.size > BULK_ASSET_INSERT_BYTES) await flush();
      batch.push(image);
      bytes += image.size;
    }
    await flush();
    return ids;
  }

  async load(id: string): Promise<ZaloPersonalOutgoingAttachment> {
    const known = this.cache.get(id);
    if (known) {
      this.cache.delete(id);
      this.cache.set(id, known);
      return known;
    }
    const asset = await this.prisma.zaloBulkAsset.findUnique({ where: { id } });
    if (!asset)
      throw new BulkProviderError('IMAGE_ASSET_MISSING', 'UNVERIFIED', false);
    const attachment = {
      buffer: Buffer.from(asset.data),
      filename: asset.filename,
      contentType: asset.contentType,
    };
    const existing = this.cache.get(id);
    if (existing) {
      this.cache.delete(id);
      this.cached -= existing.buffer.length;
    }
    this.cache.set(id, attachment);
    this.cached += attachment.buffer.length;
    for (const [key, value] of this.cache) {
      if (this.cached <= BULK_ASSET_CACHE_BYTES || key === id) break;
      this.cache.delete(key);
      this.cached -= value.buffer.length;
    }
    return attachment;
  }
}
