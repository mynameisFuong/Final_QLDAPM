import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { createReadStream, existsSync, type ReadStream } from 'fs';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { extname, join } from 'path';

/**
 * Local-disk store for files the Page sends out through the Send API.
 *
 * Facebook's Send API never hands back a durable URL for what we just
 * uploaded (only a `message_id`), and this deployment has no S3/object
 * storage configured — so without this, an outgoing attachment could be
 * sent but never shown back in our own inbox UI. Each file gets an
 * unguessable random name, the same security model as an expiring Facebook
 * CDN link: no auth gate, but nothing to enumerate. The content type is
 * saved in a tiny sidecar file (`<name>.meta.json`) so a later GET can set
 * the right `Content-Type` without a mime-sniffing dependency.
 */
@Injectable()
export class InboxAttachmentStorageService {
  private readonly root = join(process.cwd(), 'uploads', 'inbox');

  async save(file: {
    buffer: Buffer;
    filename: string;
    contentType: string;
  }): Promise<{ storedName: string; url: string }> {
    await mkdir(this.root, { recursive: true });
    const ext = extname(file.filename).slice(0, 20);
    const storedName = `${randomUUID()}${ext}`;
    await writeFile(join(this.root, storedName), file.buffer);
    await writeFile(
      join(this.root, `${storedName}.meta.json`),
      JSON.stringify({ contentType: file.contentType, name: file.filename }),
    );
    return { storedName, url: `/api/v1/inbox/attachments/${storedName}` };
  }

  async getContentType(storedName: string): Promise<string> {
    try {
      const raw = await readFile(
        this.resolveSafePath(`${storedName}.meta.json`),
        'utf-8',
      );
      return (
        (JSON.parse(raw).contentType as string) ?? 'application/octet-stream'
      );
    } catch {
      return 'application/octet-stream';
    }
  }

  createReadStream(storedName: string): ReadStream {
    const path = this.resolveSafePath(storedName);
    if (!existsSync(path)) {
      throw new NotFoundException('Attachment not found');
    }
    return createReadStream(path);
  }

  /** Rejects anything that isn't a bare filename — no path traversal via `storedName`. */
  private resolveSafePath(storedName: string): string {
    if (!/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9]{1,20}){1,2}$/.test(storedName)) {
      throw new NotFoundException('Attachment not found');
    }
    return join(this.root, storedName);
  }
}
