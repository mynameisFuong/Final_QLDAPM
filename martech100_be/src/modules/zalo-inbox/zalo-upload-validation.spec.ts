import { BadRequestException } from '@nestjs/common';
import { validateZaloFiles } from './zalo-upload-validation';

describe('validateZaloFiles', () => {
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jwWQAAAAASUVORK5CYII=',
    'base64',
  );

  it('accepts a matching image and returns its digest', () => {
    const result = validateZaloFiles([
      { buffer: png, originalname: 'photo.png', mimetype: 'image/png' },
    ]);
    expect(result[0].attachment.filename).toBe('photo.png');
    expect(result[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('rejects a spoofed MIME type', () => {
    expect(() =>
      validateZaloFiles([
        {
          buffer: Buffer.from('not an image'),
          originalname: 'a.png',
          mimetype: 'image/png',
        },
      ]),
    ).toThrow(BadRequestException);
  });

  it('rejects path traversal and unsupported files', () => {
    expect(() =>
      validateZaloFiles([
        { buffer: png, originalname: '../photo.png', mimetype: 'image/png' },
      ]),
    ).toThrow(BadRequestException);
    expect(() =>
      validateZaloFiles([
        {
          buffer: png,
          originalname: 'photo.exe',
          mimetype: 'application/octet-stream',
        },
      ]),
    ).toThrow(BadRequestException);
  });

  it('rejects empty or excessive batches', () => {
    expect(() => validateZaloFiles([])).toThrow(BadRequestException);
    expect(() =>
      validateZaloFiles(
        Array.from({ length: 6 }, () => ({
          buffer: png,
          originalname: 'photo.png',
          mimetype: 'image/png',
        })),
      ),
    ).toThrow(BadRequestException);
  });
});
