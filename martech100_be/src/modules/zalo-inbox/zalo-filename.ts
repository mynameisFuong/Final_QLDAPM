import { BadRequestException } from '@nestjs/common';

/** Busboy decodes ordinary multipart filename parameters as latin1. Only
 * repair a lossless UTF-8 sequence; already-Unicode names stay byte-for-byte. */
export function decodeMultipartZaloFilename(value: string): string {
  let name = value;
  if ([...name].every((char) => char.charCodeAt(0) <= 255)) {
    try {
      name = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        Buffer.from(name, 'latin1'),
      );
    } catch {
      /* A genuine latin1 filename, not UTF-8 mojibake. */
    }
  }
  return zaloFilename(name);
}

/** Provider metadata and already-decoded filenames must never be decoded again. */
export function zaloFilename(name: string): string {
  if (
    !name ||
    Buffer.byteLength(name, 'utf8') > 240 ||
    /[\x00-\x1f\x7f<>:"|?*/\\\u202a-\u202e\u2066-\u2069]/u.test(name) ||
    Buffer.from(name, 'utf8').toString('utf8') !== name ||
    name === '.' ||
    name === '..' ||
    /[. ]$/.test(name)
  ) {
    throw new BadRequestException('Tên tệp không an toàn hoặc quá dài.');
  }
  return name;
}

export function zaloContentDisposition(filename: string): string {
  const name = zaloFilename(filename);
  const encoded = encodeURIComponent(name).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="download${/\.[a-z0-9]{1,8}$/i.exec(name)?.[0] ?? ''}"; filename*=UTF-8''${encoded}`;
}
