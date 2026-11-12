import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  ServiceUnavailableException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { createWriteStream } from 'fs';
import { mkdtemp, rm, unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { finalize } from 'rxjs';
import {
  ZALO_FILE_BYTES,
  ZALO_MAX_FILES,
  ZALO_TOTAL_BYTES,
  ZALO_VOICE_BYTES,
} from './zalo-upload-validation';

const uploadState = Symbol('zaloUpload');
type UploadRequest = Request & {
  [uploadState]?: { directory: Promise<string>; bytes: number };
};
type StorageFile = { stream: Readable; path: string };

/** Private, random temporary paths. Original filenames never become paths. */
const storage = {
  _handleFile(
    req: UploadRequest,
    file: StorageFile,
    callback: (error: unknown, info?: { path: string; size: number }) => void,
  ) {
    const state = (req[uploadState] ??= {
      directory: mkdtemp(join(tmpdir(), 'martech-zalo-')),
      bytes: 0,
    });
    void (async () => {
      const path = join(await state.directory, randomUUID());
      let size = 0;
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, done) {
          size += chunk.length;
          state.bytes += chunk.length;
          done(
            state.bytes > ZALO_TOTAL_BYTES
              ? new PayloadTooLargeException('Tổng dung lượng tệp vượt 1 GB.')
              : null,
            chunk,
          );
        },
      });
      const aborted = () =>
        file.stream.destroy(new Error('Upload interrupted'));
      req.once('aborted', aborted);
      try {
        if (req.aborted) throw new Error('Upload interrupted');
        await pipeline(
          file.stream,
          counter,
          createWriteStream(path, { flags: 'wx', mode: 0o600 }),
        );
      } finally {
        req.off('aborted', aborted);
      }
      return { path, size };
    })().then(
      (info) => callback(null, info),
      (error: unknown) => callback(error),
    );
  },
  _removeFile(
    _req: UploadRequest,
    file: StorageFile,
    callback: (error: unknown) => void,
  ) {
    void unlink(file.path).then(() => callback(null), callback);
  },
};

let activeUploads = 0;
const uploadLogger = new Logger('ZaloUpload');
function uploadInterceptor(multiple: boolean, bytes: number) {
  const options = {
    storage,
    limits: {
      fileSize: bytes,
      files: multiple ? ZALO_MAX_FILES : 1,
      fields: 8,
      fieldSize: 32 * 1024,
      parts: multiple ? 13 : 9,
    },
  };
  const Base = multiple
    ? FilesInterceptor('files', ZALO_MAX_FILES, options)
    : FileInterceptor('file', options);
  @Injectable()
  class DiskUploadInterceptor extends Base {
    async intercept(context: ExecutionContext, next: CallHandler) {
      if (activeUploads >= 4)
        throw new ServiceUnavailableException(
          'Hệ thống đang xử lý tệp; vui lòng thử lại sau.',
        );
      activeUploads++;
      const req = context.switchToHttp().getRequest<UploadRequest>();
      // Bound slow uploads too. This ends the request, never the provider send.
      const timer = setTimeout(() => req.destroy(), 120_000);
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearTimeout(timer);
        activeUploads--;
        const state = req[uploadState];
        if (state)
          void state.directory
            .then((dir) => rm(dir, { recursive: true, force: true }))
            .catch(() =>
              uploadLogger.warn({ event: 'ZALO_TEMP_CLEANUP_FAILED' }),
            );
      };
      try {
        const result = await super.intercept(context, next);
        clearTimeout(timer);
        return result.pipe(finalize(cleanup));
      } catch (error) {
        cleanup();
        throw error;
      }
    }
  }
  return DiskUploadInterceptor;
}

@Injectable()
export class ZaloFilesUploadInterceptor extends uploadInterceptor(
  true,
  ZALO_FILE_BYTES,
) {}
@Injectable()
export class ZaloSingleFileUploadInterceptor extends uploadInterceptor(
  false,
  ZALO_FILE_BYTES,
) {}
@Injectable()
export class ZaloVoiceUploadInterceptor extends uploadInterceptor(
  false,
  ZALO_VOICE_BYTES,
) {}
