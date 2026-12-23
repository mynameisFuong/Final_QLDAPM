import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { TikTokSessionTokenService } from './tiktok-session-token.service';

export type PublicTikTokProfile = {
  userId: string | null;
  secUid: string | null;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  followerCount: number | null;
  followingCount: number | null;
  likesCount: number | null;
  videoCount: number | null;
};

export type PublicTikTokVideo = {
  id: string;
  title: string | null;
  description: string | null;
  shareUrl: string;
  coverImageUrl: string | null;
  embedLink: string | null;
  playUrl: string | null;
  musicUrl: string | null;
  musicTitle: string | null;
  musicAuthor: string | null;
  contentType: 'VIDEO' | 'PHOTO';
  sourceType: 'POST' | 'STORY';
  imageUrls: string[];
  publishedAt: number | null;
  duration: number | null;
  height: number | null;
  width: number | null;
  isAigc: boolean | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
};

export type PublicTikTokChannelResult = {
  profile: PublicTikTokProfile;
  videos: PublicTikTokVideo[];
  requested: number;
  truncated: boolean;
  transport: string;
  postSyncComplete: boolean;
  storySyncComplete: boolean;
  warnings?: string[];
};

@Injectable()
export class TikTokPublicChannelRunner {
  constructor(
    private readonly config: ConfigService,
    private readonly sessionToken: TikTokSessionTokenService,
  ) {}

  status() {
    return {
      enabled: this.config.get<boolean>('tiktok.publicChannelsEnabled') ?? true,
      source: 'TikTok public endpoints + muted headless browser',
      requiresTikTokOAuth: false,
      maxVideos:
        this.config.get<number>('tiktok.publicChannelsMaxVideos') ?? 100,
      session: this.sessionToken.status(),
    };
  }

  async channel(username: string): Promise<PublicTikTokChannelResult> {
    const status = this.status();
    if (!status.enabled)
      throw new ServiceUnavailableException(
        'Tính năng kết nối kênh TikTok công khai đang bị tắt trên backend.',
      );

    const python =
      this.config.get<string>('tiktok.publicCommentsPython') || 'python3';
    const configuredScript = this.config.get<string>(
      'tiktok.publicChannelsScript',
    );
    const script = resolve(configuredScript || 'python/tiktok_channel.py');
    const timeoutMs =
      this.config.get<number>('tiktok.publicChannelsTimeoutMs') ?? 180_000;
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
      const finish = (error?: Error, result?: PublicTikTokChannelResult) => {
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
            'TikTok không phản hồi kịp thời khi đọc dữ liệu kênh công khai.',
          ),
        );
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
        if (stdout.length > 25_000_000) {
          child.kill('SIGKILL');
          finish(
            new ServiceUnavailableException(
              'Phản hồi kênh TikTok vượt quá giới hạn an toàn.',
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
              ? 'Backend chưa cài Python/TikTokApi để đọc kênh công khai.'
              : `Không thể khởi động TikTok channel worker: ${error.message}`,
          ),
        );
      });
      child.on('close', (code) => {
        if (code !== 0) {
          if (settled) return;
          const detail = stderr.trim().split('\n').slice(-1)[0];
          if (detail.startsWith('ModuleNotFoundError:')) {
            finish(
              new ServiceUnavailableException(
                'Máy chủ thiếu thư viện Python để đọc kênh TikTok công khai. Vui lòng liên hệ quản trị viên.',
              ),
            );
            return;
          }
          void this.sessionToken.reportFailure(token?.source);
          finish(
            new ServiceUnavailableException(
              detail || 'TikTok channel worker kết thúc không thành công.',
            ),
          );
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as PublicTikTokChannelResult;
          if (
            !parsed.profile ||
            typeof parsed.profile.username !== 'string' ||
            typeof parsed.profile.displayName !== 'string' ||
            !Array.isArray(parsed.videos) ||
            (parsed.warnings !== undefined &&
              (!Array.isArray(parsed.warnings) ||
                parsed.warnings.some(
                  (warning) => typeof warning !== 'string',
                ))) ||
            parsed.videos.some(
              (video) =>
                !video ||
                typeof video.id !== 'string' ||
                typeof video.shareUrl !== 'string' ||
                (video.playUrl !== null && typeof video.playUrl !== 'string') ||
                (video.musicUrl !== null &&
                  typeof video.musicUrl !== 'string') ||
                !['VIDEO', 'PHOTO'].includes(video.contentType) ||
                !['POST', 'STORY'].includes(video.sourceType) ||
                !Array.isArray(video.imageUrls),
            )
          )
            throw new Error('Sai cấu trúc dữ liệu');
          finish(undefined, parsed);
        } catch {
          finish(
            new ServiceUnavailableException(
              'TikTok channel worker trả dữ liệu không hợp lệ.',
            ),
          );
        }
      });
      child.stdin.end(JSON.stringify({ username, count: status.maxVideos }));
    });
  }
}
