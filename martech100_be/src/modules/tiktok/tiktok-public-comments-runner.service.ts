import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { ImportedTikTokComment } from './tiktok-comments.service';
import { TikTokSessionTokenService } from './tiktok-session-token.service';

type WorkerResponse = {
  videoId: string;
  comments: ImportedTikTokComment[];
  requested: number;
  truncated: boolean;
  transport?: string;
};

@Injectable()
export class TikTokPublicCommentsRunner {
  constructor(
    private readonly config: ConfigService,
    private readonly sessionToken: TikTokSessionTokenService,
  ) {}

  status() {
    return {
      enabled: this.config.get<boolean>('tiktok.publicCommentsEnabled') ?? true,
      source: 'TikTok browser endpoint (TikTokApi fallback)',
      requiresTikTokOAuth: false,
      maxCommentsPerVideo:
        this.config.get<number>('tiktok.publicCommentsMaxComments') ?? 100,
      session: this.sessionToken.status(),
    };
  }

  async comments(videoId: string): Promise<WorkerResponse> {
    const status = this.status();
    if (!status.enabled)
      throw new ServiceUnavailableException(
        'Tính năng đọc bình luận công khai đang bị tắt trên backend.',
      );

    const python =
      this.config.get<string>('tiktok.publicCommentsPython') || 'python3';
    const configuredScript = this.config.get<string>(
      'tiktok.publicCommentsScript',
    );
    const script = resolve(configuredScript || 'python/tiktok_comments.py');
    const timeoutMs =
      this.config.get<number>('tiktok.publicCommentsTimeoutMs') ?? 120_000;
    const token = await this.sessionToken.token();
    const workerEnv = { ...process.env };
    if (token) workerEnv.TIKTOK_MS_TOKEN = token.value;
    else delete workerEnv.TIKTOK_MS_TOKEN;

    return new Promise((resolvePromise, reject) => {
      const child = spawn(python, [script], {
        cwd: process.cwd(),
        env: workerEnv,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (error?: Error, result?: WorkerResponse) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolvePromise(result!);
      };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(
          new ServiceUnavailableException(
            'TikTok không phản hồi kịp thời khi đọc bình luận công khai.',
          ),
        );
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
        if (stdout.length > 10_000_000) {
          child.kill('SIGKILL');
          finish(
            new ServiceUnavailableException(
              'Phản hồi bình luận TikTok vượt quá giới hạn an toàn.',
            ),
          );
        }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 20_000) stderr += chunk.toString('utf8');
      });
      child.on('error', (error) => {
        finish(
          new ServiceUnavailableException(
            error.message.includes('ENOENT')
              ? 'Backend chưa cài Python/TikTokApi để đọc bình luận công khai.'
              : `Không thể khởi động TikTok comment worker: ${error.message}`,
          ),
        );
      });
      child.on('close', (code) => {
        if (code !== 0) {
          void this.sessionToken.reportFailure(token?.source);
          const detail = stderr.trim().split('\n').slice(-1)[0];
          finish(
            new ServiceUnavailableException(
              detail || 'TikTok comment worker kết thúc không thành công.',
            ),
          );
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as WorkerResponse;
          if (
            parsed.videoId !== videoId ||
            !Array.isArray(parsed.comments) ||
            parsed.comments.some(
              (comment) =>
                !comment ||
                typeof comment.commentId !== 'string' ||
                typeof comment.text !== 'string',
            )
          )
            throw new Error('Sai cấu trúc dữ liệu');
          finish(undefined, parsed);
        } catch {
          finish(
            new ServiceUnavailableException(
              'TikTok comment worker trả dữ liệu không hợp lệ.',
            ),
          );
        }
      });
      child.stdin.end(
        JSON.stringify({
          videoId,
          count: status.maxCommentsPerVideo,
        }),
      );
    });
  }
}
