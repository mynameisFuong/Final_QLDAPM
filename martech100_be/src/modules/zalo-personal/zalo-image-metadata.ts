import { BadRequestException } from '@nestjs/common';

/** Header-only dimensions: no decoding, decompression or extra dependency. */
export function zaloImageDimensions(
  b: Buffer,
  mime: string,
): { width: number; height: number } | undefined {
  let width = 0,
    height = 0;
  if (mime === 'image/png') {
    if (
      b.length >= 33 &&
      b.toString('ascii', 12, 16) === 'IHDR' &&
      b.readUInt32BE(8) === 13
    ) {
      width = b.readUInt32BE(16);
      height = b.readUInt32BE(20);
    }
  } else if (mime === 'image/jpeg') {
    for (let offset = 2; offset + 4 <= b.length;) {
      if (b[offset++] !== 0xff) break;
      while (b[offset] === 0xff) offset++;
      const marker = b[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
      if (offset + 2 > b.length) break;
      const size = b.readUInt16BE(offset);
      if (size < 2 || offset + size > b.length) break;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker) &&
        size >= 8
      ) {
        height = b.readUInt16BE(offset + 3);
        width = b.readUInt16BE(offset + 5);
        break;
      }
      offset += size;
    }
  } else if (mime === 'image/webp') {
    const type = b.toString('ascii', 12, 16);
    if (type === 'VP8X' && b.length >= 30) {
      width = 1 + b.readUIntLE(24, 3);
      height = 1 + b.readUIntLE(27, 3);
    } else if (type === 'VP8L' && b.length >= 25 && b[20] === 0x2f) {
      const bits = b.readUInt32LE(21);
      width = 1 + (bits & 0x3fff);
      height = 1 + ((bits >>> 14) & 0x3fff);
    } else if (
      type === 'VP8 ' &&
      b.length >= 30 &&
      b.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))
    ) {
      width = b.readUInt16LE(26) & 0x3fff;
      height = b.readUInt16LE(28) & 0x3fff;
    }
  } else return undefined; // GIF uses the SDK's file route, not photo upload.
  if (
    !width ||
    !height ||
    width * height > 40_000_000 ||
    width > 16384 ||
    height > 16384
  )
    throw new BadRequestException(
      'Ảnh không có kích thước hợp lệ hoặc vượt giới hạn 40 megapixel.',
    );
  return { width, height };
}
