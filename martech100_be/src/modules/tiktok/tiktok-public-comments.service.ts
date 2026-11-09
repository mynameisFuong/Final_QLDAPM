import { Injectable } from '@nestjs/common';
import { TikTokCommentsService } from './tiktok-comments.service';
import { TikTokPublicCommentsRunner } from './tiktok-public-comments-runner.service';

@Injectable()
export class TikTokPublicCommentsService {
  private readonly running = new Map<string, Promise<unknown>>();

  constructor(
    private readonly runner: TikTokPublicCommentsRunner,
    private readonly comments: TikTokCommentsService,
  ) {}

  status() {
    return this.runner.status();
  }

  syncVideo(openId: string, videoId: string) {
    const key = `${openId}:${videoId}`;
    const pending = this.running.get(key);
    if (pending) return pending;
    const operation = this.performSync(openId, videoId).finally(() =>
      this.running.delete(key),
    );
    this.running.set(key, operation);
    return operation;
  }

  private async performSync(openId: string, videoId: string) {
    const result = await this.runner.comments(videoId);
    let imported = 0;
    let storedCount: number;
    if (result.comments.length) {
      const stored = await this.comments.import(
        openId,
        videoId,
        result.comments,
      );
      imported = stored.imported;
      storedCount = stored.storedCount;
    } else {
      const stored = await this.comments.list(openId, videoId);
      storedCount = stored.storedCount;
    }
    return {
      source: result.transport ?? 'davidteather/TikTok-Api',
      videoId,
      fetched: result.comments.length,
      imported,
      storedCount,
      truncated: result.truncated,
    };
  }
}
