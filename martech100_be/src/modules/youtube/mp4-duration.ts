import { BadRequestException } from '@nestjs/common';
import { I18nContext } from 'nestjs-i18n';

type Box = { type: string; dataStart: number; end: number };

function boxes(buffer: Buffer, start: number, end: number): Box[] {
  const found: Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    const size32 = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    let size = size32;
    let header = 8;
    if (size32 === 1) {
      if (offset + 16 > end) break;
      const large = buffer.readBigUInt64BE(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) break;
      size = Number(large);
      header = 16;
    } else if (size32 === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    found.push({ type, dataStart: offset + header, end: offset + size });
    offset += size;
  }
  return found;
}

/** Parse the MP4 movie header on the server; browser-reported duration is not trusted. */
export function mp4DurationSeconds(buffer: Buffer): number {
  const top = boxes(buffer, 0, buffer.length);
  if (!top.some((box) => box.type === 'ftyp')) {
    throw new BadRequestException(
      I18nContext.current()!.t('youtube.invalidMp4File'),
    );
  }
  const moov = top.find((box) => box.type === 'moov');
  const mvhd =
    moov &&
    boxes(buffer, moov.dataStart, moov.end).find((box) => box.type === 'mvhd');
  if (!mvhd)
    throw new BadRequestException(
      I18nContext.current()!.t('youtube.cannotReadMp4Duration'),
    );
  const version = buffer.readUInt8(mvhd.dataStart);
  const timescaleOffset = mvhd.dataStart + (version === 1 ? 20 : 12);
  const durationOffset = timescaleOffset + 4;
  if (
    (version !== 0 && version !== 1) ||
    durationOffset + (version === 1 ? 8 : 4) > mvhd.end
  ) {
    throw new BadRequestException(
      I18nContext.current()!.t('youtube.cannotReadMp4Duration'),
    );
  }
  const timescale = buffer.readUInt32BE(timescaleOffset);
  const duration =
    version === 1
      ? Number(buffer.readBigUInt64BE(durationOffset))
      : buffer.readUInt32BE(durationOffset);
  const seconds = duration / timescale;
  if (!timescale || !Number.isFinite(seconds) || seconds <= 0) {
    throw new BadRequestException(
      I18nContext.current()!.t('youtube.invalidDuration'),
    );
  }
  return seconds;
}

/** Read display dimensions from the video track header, not client-supplied metadata. */
export function mp4VideoDimensions(buffer: Buffer): {
  width: number;
  height: number;
} {
  const moov = boxes(buffer, 0, buffer.length).find(
    (box) => box.type === 'moov',
  );
  if (!moov)
    throw new BadRequestException(
      I18nContext.current()!.t('youtube.cannotReadMp4FrameInfo'),
    );
  for (const track of boxes(buffer, moov.dataStart, moov.end).filter(
    (box) => box.type === 'trak',
  )) {
    const children = boxes(buffer, track.dataStart, track.end);
    const media = children.find((box) => box.type === 'mdia');
    const handler =
      media &&
      boxes(buffer, media.dataStart, media.end).find(
        (box) => box.type === 'hdlr',
      );
    if (
      !handler ||
      handler.dataStart + 12 > handler.end ||
      buffer.toString(
        'ascii',
        handler.dataStart + 8,
        handler.dataStart + 12,
      ) !== 'vide'
    )
      continue;
    const header = children.find((box) => box.type === 'tkhd');
    if (!header || header.end - header.dataStart < 84) break;
    let width = buffer.readUInt32BE(header.end - 8) / 65536;
    let height = buffer.readUInt32BE(header.end - 4) / 65536;
    // Camera MP4s can store landscape pixels and rotate them for display.
    const matrix = header.end - 44;
    const a = buffer.readInt32BE(matrix) / 65536;
    const b = buffer.readInt32BE(matrix + 4) / 65536;
    const c = buffer.readInt32BE(matrix + 12) / 65536;
    const d = buffer.readInt32BE(matrix + 16) / 65536;
    if (
      Math.abs(a) < 0.01 &&
      Math.abs(d) < 0.01 &&
      Math.abs(b) > 0.99 &&
      Math.abs(c) > 0.99
    ) {
      [width, height] = [height, width];
    }
    if (
      Number.isFinite(width) &&
      Number.isFinite(height) &&
      width > 0 &&
      height > 0
    )
      return { width, height };
    break;
  }
  throw new BadRequestException(
    I18nContext.current()!.t('youtube.cannotReadMp4Dimensions'),
  );
}
