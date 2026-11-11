import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { readFile } from 'fs/promises';
import { decodeMultipartZaloFilename } from './zalo-filename';
import { zaloImageDimensions } from '../zalo-personal/zalo-image-metadata';
import { ZaloPersonalOutgoingAttachment } from '../zalo-personal/zalo-personal.connector';
import { I18nContext } from 'nestjs-i18n';

export interface IncomingZaloFile {
  buffer: Buffer;
  originalname: string;
  mimetype: string;
}

export interface DiskZaloFile {
  path: string;
  size: number;
  originalname: string;
  mimetype: string;
}
export type IncomingZaloUpload = IncomingZaloFile | DiskZaloFile;

export async function bufferZaloUpload(
  file?: IncomingZaloUpload,
): Promise<IncomingZaloFile | undefined> {
  if (!file) return undefined;
  const size = 'buffer' in file ? file.buffer.length : file.size;
  if (!Number.isSafeInteger(size) || size < 1 || size > ZALO_FILE_BYTES)
    throw new BadRequestException('Dung lượng tệp không hợp lệ.');
  return {
    originalname: file.originalname,
    mimetype: file.mimetype,
    buffer: 'buffer' in file ? file.buffer : await readFile(file.path),
  };
}

/** Validate the entire batch before any send, retaining only one disk file
 * at a time. Re-read/hash before sending to refuse changed temporary data. */
export async function prepareZaloUploads(files: IncomingZaloUpload[]) {
  if (!files?.length || files.length > ZALO_MAX_FILES)
    throw new BadRequestException('Chọn từ 1 đến 5 tệp.');
  if (
    files.some((file) => {
      const size = 'buffer' in file ? file.buffer.length : file.size;
      return !Number.isSafeInteger(size) || size < 1 || size > ZALO_FILE_BYTES;
    })
  )
    throw new BadRequestException('Dung lượng tệp không hợp lệ.');
  const total = files.reduce(
    (sum, f) => sum + ('buffer' in f ? f.buffer.length : f.size),
    0,
  );
  if (!Number.isSafeInteger(total) || total > ZALO_TOTAL_BYTES)
    throw new BadRequestException('Tổng dung lượng tệp vượt 1 GB.');
  const result = [];
  for (const file of files) {
    const load = async () => ({
      buffer: 'buffer' in file ? file.buffer : await readFile(file.path),
      originalname: file.originalname,
      mimetype: file.mimetype,
    });
    const [{ attachment, sha256 }] = validateZaloFiles([await load()]);
    const filename = attachment.filename;
    const contentType = attachment.contentType;
    const size = attachment.buffer.length;
    result.push({
      filename,
      contentType,
      sha256,
      size,
      load: async () => {
        const [checked] = validateZaloFiles([await load()]);
        if (checked.sha256 !== sha256)
          throw new BadRequestException('Tệp đã thay đổi sau khi kiểm tra.');
        return checked.attachment;
      },
    });
  }
  return result;
}

export const ZALO_MAX_FILES = 5;
// Zalo itself accepts files up to 1 GB, so that is the product ceiling.
// Be aware of what it costs here: zca-js 2.2.0 `uploadAttachment` reads the
// whole file and retains multipart chunks in RAM, and the send path reads the
// temporary file into a Buffer, so a send near this ceiling holds the file
// size (plus the library's copies) in the Node heap for the duration. Lower
// it per deployment with ZALO_UPLOAD_MAX_FILE_BYTES when the box is small;
// the buffering goes away once the provider adapter supports streaming.
export const ZALO_BUFFERED_FILE_BYTES = 1024 * 1024 * 1024;
export const ZALO_FILE_BYTES = Math.min(
  Math.max(
    Number(process.env.ZALO_UPLOAD_MAX_FILE_BYTES) || ZALO_BUFFERED_FILE_BYTES,
    1,
  ),
  ZALO_BUFFERED_FILE_BYTES,
);
/**
 * One batch may not exceed a single file's ceiling, however many files — and
 * it follows `ZALO_UPLOAD_MAX_FILE_BYTES` when a deployment lowers that.
 */
export const ZALO_TOTAL_BYTES = ZALO_FILE_BYTES;

const types: Record<
  string,
  { extension: string; match: (buffer: Buffer) => boolean }
> = {
  'image/jpeg': {
    extension: 'jpg',
    match: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  },
  'image/png': {
    extension: 'png',
    match: (b) =>
      b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  'image/gif': {
    extension: 'gif',
    match: (b) => /^GIF8[79]a$/.test(b.subarray(0, 6).toString('ascii')),
  },
  'image/webp': {
    extension: 'webp',
    match: (b) =>
      b.subarray(0, 4).toString('ascii') === 'RIFF' &&
      b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  'video/mp4': {
    extension: 'mp4',
    match: (b) => b.subarray(4, 8).toString('ascii') === 'ftyp',
  },
  'application/pdf': {
    extension: 'pdf',
    match: (b) => b.subarray(0, 5).toString('ascii') === '%PDF-',
  },
  'application/zip': {
    extension: 'zip',
    match: (b) =>
      b.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
  },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    extension: 'docx',
    match: (b) => isOfficeZip(b, 'word/'),
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    extension: 'xlsx',
    match: (b) => isOfficeZip(b, 'xl/'),
  },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
    extension: 'pptx',
    match: (b) => isOfficeZip(b, 'ppt/'),
  },
  'application/msword': {
    extension: 'doc',
    match: (b) => isOfficeCompound(b, ['WordDocument']),
  },
  'application/vnd.ms-excel': {
    extension: 'xls',
    match: (b) => isOfficeCompound(b, ['Workbook', 'Book']),
  },
  'text/plain': { extension: 'txt', match: (b) => !b.includes(0) && isUtf8(b) },
};

export const ZALO_ALLOWED_MIME_TYPES = Object.keys(types);

function isOfficeZip(buffer: Buffer, folder: string) {
  // Inspect the ZIP directory without inflating attacker-controlled content.
  const names = officeZipEntries(buffer);
  const main = {
    'word/': 'word/document.xml',
    'xl/': 'xl/workbook.xml',
    'ppt/': 'ppt/presentation.xml',
  }[folder];
  return !!main && !!names?.has('[Content_Types].xml') && names.has(main);
}

function officeZipEntries(b: Buffer): Set<string> | null {
  for (let end = b.length - 22; end >= Math.max(0, b.length - 65557); end--) {
    if (b.readUInt32LE(end) !== 0x06054b50) continue;
    const count = b.readUInt16LE(end + 10);
    const length = b.readUInt32LE(end + 12);
    let offset = b.readUInt32LE(end + 16);
    if (
      b.readUInt16LE(end + 4) ||
      b.readUInt16LE(end + 6) ||
      count > 10000 ||
      offset + length !== end ||
      end + 22 + b.readUInt16LE(end + 20) !== b.length
    )
      return null;
    const names = new Set<string>();
    for (let i = 0; i < count; i++) {
      if (offset + 46 > end || b.readUInt32LE(offset) !== 0x02014b50)
        return null;
      const nameLength = b.readUInt16LE(offset + 28);
      const next =
        offset +
        46 +
        nameLength +
        b.readUInt16LE(offset + 30) +
        b.readUInt16LE(offset + 32);
      if (next > end || b.readUInt16LE(offset + 8) & 1) return null;
      const name = b.toString('utf8', offset + 46, offset + 46 + nameLength);
      if (
        name.startsWith('/') ||
        name.includes('\\') ||
        name.split('/').includes('..')
      )
        return null;
      const local = b.readUInt32LE(offset + 42);
      if (local + 30 > end || b.readUInt32LE(local) !== 0x04034b50) return null;
      const data =
        local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
      if (data + b.readUInt32LE(offset + 20) > end) return null;
      names.add(name);
      offset = next;
    }
    return offset === end ? names : null;
  }
  return null;
}

function isOfficeCompound(b: Buffer, streams: string[]): boolean {
  if (
    b.length < 512 ||
    !b.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex')) ||
    b.readUInt16LE(28) !== 0xfffe ||
    ![9, 12].includes(b.readUInt16LE(30))
  )
    return false;
  const sectorSize = 2 ** b.readUInt16LE(30);
  const sector = (id: number) => {
    const start = (id + 1) * sectorSize;
    return id < 0xfffffffa && start + sectorSize <= b.length
      ? b.subarray(start, start + sectorSize)
      : null;
  };
  const fat: number[] = [];
  const fatCount = b.readUInt32LE(44);
  if (
    !fatCount ||
    fatCount > Math.ceil(b.length / sectorSize / (sectorSize / 4))
  )
    return false;
  const fatIds: number[] = [];
  for (let i = 0; i < Math.min(fatCount, 109); i++)
    fatIds.push(b.readUInt32LE(76 + i * 4));
  let difat = b.readUInt32LE(68);
  const difatCount = b.readUInt32LE(72);
  if (
    difatCount > Math.ceil(Math.max(0, fatCount - 109) / (sectorSize / 4 - 1))
  )
    return false;
  const seenDifat = new Set<number>();
  for (let i = 0; i < difatCount && fatIds.length < fatCount; i++) {
    if (seenDifat.has(difat)) return false;
    seenDifat.add(difat);
    const data = sector(difat);
    if (!data) return false;
    for (let n = 0; n < sectorSize - 4 && fatIds.length < fatCount; n += 4)
      fatIds.push(data.readUInt32LE(n));
    difat = data.readUInt32LE(sectorSize - 4);
  }
  if (fatIds.length !== fatCount || new Set(fatIds).size !== fatCount)
    return false;
  for (const fatId of fatIds) {
    const data = sector(fatId);
    if (!data) return false;
    for (let n = 0; n < data.length; n += 4) fat.push(data.readUInt32LE(n));
  }
  const visited = new Set<number>();
  let id = b.readUInt32LE(48);
  while (id !== 0xfffffffe) {
    if (visited.has(id) || visited.size > b.length / sectorSize) return false;
    visited.add(id);
    const data = sector(id);
    if (!data) return false;
    for (let offset = 0; offset + 128 <= data.length; offset += 128) {
      const length = data.readUInt16LE(offset + 64);
      if (
        data[offset + 66] === 2 &&
        length >= 2 &&
        length <= 64 &&
        length % 2 === 0 &&
        streams.includes(data.toString('utf16le', offset, offset + length - 2))
      )
        return true;
    }
    if (fat[id] === undefined) return false;
    id = fat[id];
  }
  return false;
}

function isUtf8(buffer: Buffer) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export function validateZaloFiles(files: IncomingZaloFile[]) {
  if (!files?.length || files.length > ZALO_MAX_FILES)
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.chooseOneToFiveFiles'),
    );
  if (
    files.reduce((sum, f) => sum + (f.buffer?.length ?? 0), 0) >
    ZALO_TOTAL_BYTES
  )
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.totalFileSizeOverLimit'),
    );
  return files.map((file, index) => {
    const filename = decodeMultipartZaloFilename(file.originalname ?? '');
    const extension = filename.toLowerCase().split('.').pop();
    const declared = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    // Browsers without an OS MIME association use octet-stream. In that case
    // require both an allowed extension and its matching content signature.
    const mime =
      !declared || declared === 'application/octet-stream'
        ? (Object.entries(types).find(
            ([key, type]) =>
              type.extension === extension ||
              (key === 'image/jpeg' && extension === 'jpeg'),
          )?.[0] ?? declared)
        : declared;
    const type = types[mime];
    if (
      !type ||
      !file.buffer?.length ||
      file.buffer.length > ZALO_FILE_BYTES ||
      !/^[^\x00-\x1f/\\]+$/.test(filename) ||
      !(
        filename.toLowerCase().split('.').pop() === type.extension ||
        (mime === 'image/jpeg' && filename.toLowerCase().endsWith('.jpeg'))
      ) ||
      !type.match(file.buffer)
    )
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.fileAtIndexInvalid', {
          args: { index: index + 1 },
        }),
      );
    const attachment: ZaloPersonalOutgoingAttachment = {
      buffer: file.buffer,
      filename,
      contentType: mime,
    };
    zaloImageDimensions(file.buffer, mime);
    return {
      attachment,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
    };
  });
}

/** Our own footprint caps for a voice note; zca-js 2.2 documents no Zalo limit. */
export const ZALO_VOICE_BYTES = 10 * 1024 * 1024;
export const ZALO_VOICE_MAX_MS = 5 * 60 * 1000;

const ADTS_SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025,
  8000, 7350,
];

function isAdts(b: Buffer, offset = 0) {
  return b[offset] === 0xff && (b[offset + 1] & 0xf6) === 0xf0;
}

/**
 * Zalo voice notes are AAC. Browser webm/ogg recordings are refused rather
 * than sent as something Zalo clients cannot play: there is no transcoder here.
 */
const voiceTypes: Record<
  string,
  { extension: string; match: (buffer: Buffer) => boolean }
> = {
  'audio/mp4': { extension: 'm4a', match: types['video/mp4'].match },
  'audio/aac': { extension: 'aac', match: (b) => isAdts(b) },
};
const VOICE_MIME_ALIASES: Record<string, string> = {
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/aacp': 'audio/aac',
  'audio/x-aac': 'audio/aac',
};

export const ZALO_VOICE_MIME_TYPES = Object.keys(voiceTypes);

/** Duration from an ADTS stream: every frame carries 1024 samples. */
function adtsDurationMs(b: Buffer): number | null {
  const rate = ADTS_SAMPLE_RATES[(b[2] >> 2) & 0x0f];
  if (!rate) return null;
  let frames = 0;
  for (let offset = 0; offset + 7 <= b.length;) {
    if (!isAdts(b, offset)) return null;
    const length =
      ((b[offset + 3] & 0x03) << 11) |
      (b[offset + 4] << 3) |
      (b[offset + 5] >> 5);
    if (length < 7) return null;
    frames++;
    offset += length;
  }
  return frames ? Math.round((frames * 1024 * 1000) / rate) : null;
}

/** Duration from `moov.mvhd`; a fragmented recording reports 0, giving null. */
function mp4DurationMs(b: Buffer): number | null {
  const find = (start: number, end: number, name: string) => {
    for (let offset = start; offset + 8 <= end;) {
      const size = b.readUInt32BE(offset);
      if (b.toString('ascii', offset + 4, offset + 8) === name)
        return { start: offset + 8, end: size ? offset + size : end };
      // 64-bit and malformed boxes are not walked; the caller falls back.
      if (size < 8) return null;
      offset += size;
    }
    return null;
  };
  const moov = find(0, b.length, 'moov');
  const mvhd = moov && find(moov.start, Math.min(moov.end, b.length), 'mvhd');
  if (!mvhd || mvhd.start + 32 > b.length) return null;
  const v1 = b[mvhd.start] === 1;
  const timescale = b.readUInt32BE(mvhd.start + (v1 ? 20 : 12));
  const duration = v1
    ? Number(b.readBigUInt64BE(mvhd.start + 24))
    : b.readUInt32BE(mvhd.start + 16);
  if (!timescale || !duration || (!v1 && duration === 0xffffffff)) return null;
  return Math.round((duration * 1000) / timescale);
}

function rejectVoice(code: string, message: string): never {
  throw new BadRequestException({ code, message });
}

/**
 * Validates one voice note. The duration is measured from the container when
 * it can be; `claimedDurationMs` (the recorder's own clock) is only trusted
 * for fragmented recordings that carry none.
 */
export function validateZaloVoice(
  file: IncomingZaloFile | undefined,
  claimedDurationMs?: number,
) {
  if (!file?.buffer?.length) rejectVoice('VOICE_REQUIRED', 'Thiếu tệp ghi âm.');
  const raw = (file.mimetype ?? '').split(';')[0].trim().toLowerCase();
  const mime = VOICE_MIME_ALIASES[raw] ?? raw;
  const type = voiceTypes[mime];
  if (!type || !type.match(file.buffer))
    rejectVoice(
      'UNSUPPORTED_VOICE_FORMAT',
      'Tin nhắn thoại chỉ hỗ trợ AAC (.aac) hoặc M4A (.m4a).',
    );
  if (file.buffer.length > ZALO_VOICE_BYTES)
    rejectVoice('VOICE_TOO_LARGE', 'Tệp ghi âm vượt 10 MB.');
  const measured =
    mime === 'audio/aac'
      ? adtsDurationMs(file.buffer)
      : mp4DurationMs(file.buffer);
  const durationMs = measured ?? claimedDurationMs ?? null;
  if (
    durationMs !== null &&
    (durationMs < 500 || durationMs > ZALO_VOICE_MAX_MS)
  )
    rejectVoice(
      'VOICE_DURATION_INVALID',
      'Tin nhắn thoại phải dài từ 0,5 giây đến 5 phút.',
    );
  const attachment: ZaloPersonalOutgoingAttachment = {
    buffer: file.buffer,
    // A server-chosen name: the original one is never needed by Zalo.
    filename: `voice-${Date.now()}.${type.extension}`,
    contentType: mime,
  };
  return {
    attachment,
    sha256: createHash('sha256').update(file.buffer).digest('hex'),
    durationMs,
    durationSource:
      measured !== null
        ? 'MEASURED'
        : durationMs !== null
          ? 'CLIENT'
          : 'UNKNOWN',
  };
}
