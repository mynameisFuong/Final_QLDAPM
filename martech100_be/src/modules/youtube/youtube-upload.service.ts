import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { mp4DurationSeconds, mp4VideoDimensions } from './mp4-duration';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { I18nContext } from 'nestjs-i18n';
import { YouTubeVideoUploadedWebhookEvent } from '../webhook-apps/events/youtube-video-uploaded.webhook-event';

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_DURATION_SECONDS = 300;

export interface UploadVideoFile {
  buffer: Buffer;
  size: number;
  originalname: string;
  mimetype: string;
}

export interface UploadVideoFields {
  title?: string;
  description?: string;
  privacyStatus?: string;
  madeForKids?: string;
  uploadKind?: string;
}

@Injectable()
export class YouTubeUploadService {
  private readonly logger = new Logger(YouTubeUploadService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: YouTubeOAuthService,
    private readonly videoUploadedWebhook: YouTubeVideoUploadedWebhookEvent,
  ) {}

  async upload(
    userId: string,
    channelId: string,
    fields: UploadVideoFields,
    file?: UploadVideoFile,
  ) {
    if (!file || !file.buffer?.length || file.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.mp4Max50Mb'),
      );
    }
    if (
      file.mimetype !== 'video/mp4' ||
      !file.originalname.toLowerCase().endsWith('.mp4')
    ) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.trialOnlyMp4'),
      );
    }
    const durationSeconds = mp4DurationSeconds(file.buffer);
    if (durationSeconds > MAX_DURATION_SECONDS) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.videoMax5Minutes'),
      );
    }
    if (fields.uploadKind !== 'video' && fields.uploadKind !== 'shorts') {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.chooseVideoTypeBeforePosting'),
      );
    }
    const dimensions = mp4VideoDimensions(file.buffer);
    const shortEligible =
      durationSeconds <= 180 && dimensions.height >= dimensions.width;
    if (fields.uploadKind === 'shorts' && !shortEligible) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.shortsRequiresVerticalUnder3Min'),
      );
    }
    if (fields.uploadKind === 'video' && shortEligible) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.mayBeClassifiedAsShorts'),
      );
    }
    const title = fields.title?.trim() ?? '';
    const description = fields.description?.trim() ?? '';
    if (!title || [...title].length > 100 || /[<>]/.test(title)) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.titleLengthAndChars'),
      );
    }
    if (
      Buffer.byteLength(description, 'utf8') > 5000 ||
      /[<>]/.test(description)
    ) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.descriptionLengthAndChars'),
      );
    }
    const privacyStatus = fields.privacyStatus;
    if (!['private', 'unlisted', 'public'].includes(privacyStatus ?? '')) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.chooseValidStatus'),
      );
    }
    if (fields.madeForKids !== 'true' && fields.madeForKids !== 'false') {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.chooseMadeForKids'),
      );
    }
    const accessToken = await this.oauth.accessTokenForChannel(
      userId,
      channelId,
    );
    if (!accessToken)
      throw new ForbiddenException(
        I18nContext.current()!.t('youtube.channelNotConnectedUpload'),
      );

    const channelUrl = new URL(
      'https://www.googleapis.com/youtube/v3/channels',
    );
    channelUrl.searchParams.set('part', 'id');
    channelUrl.searchParams.set('mine', 'true');
    channelUrl.searchParams.set('maxResults', '50');
    let channelResponse: Response;
    try {
      channelResponse = await fetch(channelUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BadGatewayException(
        'Không xác minh được kênh đích trước khi đăng.',
      );
    }
    const channelData = (await channelResponse.json()) as {
      items?: { id: string }[];
      nextPageToken?: string;
    };
    if (
      !channelResponse.ok ||
      channelData.nextPageToken ||
      channelData.items?.length !== 1 ||
      channelData.items[0].id !== channelId
    ) {
      throw new ForbiddenException(
        I18nContext.current()!.t('youtube.cannotDetermineTargetChannel'),
      );
    }

    const startUrl = new URL(
      'https://www.googleapis.com/upload/youtube/v3/videos',
    );
    startUrl.searchParams.set('uploadType', 'resumable');
    startUrl.searchParams.set('part', 'snippet,status');
    const metadata = {
      snippet: { title, description, categoryId: '22' },
      status: {
        privacyStatus,
        selfDeclaredMadeForKids: fields.madeForKids === 'true',
      },
    };
    let startResponse: Response;
    try {
      startResponse = await fetch(startUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': 'video/mp4',
          'X-Upload-Content-Length': String(file.size),
        },
        body: JSON.stringify(metadata),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw new BadGatewayException(
        'Không khởi tạo được phiên upload YouTube.',
      );
    }
    if (!startResponse.ok) {
      const detail = (await startResponse.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      throw new BadGatewayException(
        detail?.error?.message ?? 'YouTube từ chối phiên upload.',
      );
    }
    const location = startResponse.headers.get('location');
    const uploadUrl = location ? new URL(location) : null;
    if (
      uploadUrl?.protocol !== 'https:' ||
      uploadUrl.hostname !== 'www.googleapis.com'
    ) {
      throw new BadGatewayException(
        'YouTube không trả về địa chỉ upload hợp lệ.',
      );
    }

    let uploadResponse: Response;
    try {
      uploadResponse = await fetch(uploadUrl, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'video/mp4',
          'Content-Length': String(file.size),
        },
        body: new Uint8Array(file.buffer),
        signal: AbortSignal.timeout(120000),
      });
    } catch {
      throw new BadGatewayException(
        'Kết nối upload bị ngắt; hãy kiểm tra YouTube Studio trước khi thử lại để tránh đăng trùng.',
      );
    }
    const uploaded = (await uploadResponse.json().catch(() => null)) as {
      id?: string;
      snippet?: {
        channelId?: string;
        title?: string;
        publishedAt?: string;
        thumbnails?: Record<string, { url?: string }>;
      };
      status?: { privacyStatus?: string };
      error?: { message?: string };
    } | null;
    if (!uploadResponse.ok || !uploaded?.id) {
      throw new BadGatewayException(
        uploaded?.error?.message ??
          'Upload chưa hoàn tất; hãy kiểm tra YouTube Studio trước khi thử lại.',
      );
    }
    if (uploaded.snippet?.channelId !== channelId) {
      throw new BadGatewayException(
        'YouTube trả về kênh khác kênh đã chọn; hãy kiểm tra YouTube Studio ngay.',
      );
    }
    await this.prisma.youTubeVideo.upsert({
      where: { id: uploaded.id },
      create: {
        id: uploaded.id,
        channelId,
        title: uploaded.snippet.title ?? title,
        thumbnailUrl:
          uploaded.snippet.thumbnails?.high?.url ??
          uploaded.snippet.thumbnails?.default?.url ??
          null,
        publishedAt: uploaded.snippet.publishedAt
          ? new Date(uploaded.snippet.publishedAt)
          : new Date(),
        duration: `PT${Math.round(durationSeconds)}S`,
        contentType: fields.uploadKind === 'shorts' ? 'SHORTS' : 'VIDEO',
      },
      update: {
        title: uploaded.snippet.title ?? title,
        contentType: fields.uploadKind === 'shorts' ? 'SHORTS' : 'VIDEO',
      },
    });
    // A newly uploaded video has no historical comments to baseline. Prime
    // the watch now so its first real comment can trigger an event on sync.
    try {
      await this.prisma.youTubeCommentWatch.create({
        data: { videoId: uploaded.id, commentCount: 0n },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        this.logger.warn(`YouTube comment watch setup failed for ${uploaded.id}: ${String(error)}`);
      }
    }
    try {
      await this.videoUploadedWebhook.emit(userId, {
        channelId,
        videoId: uploaded.id,
        title: uploaded.snippet.title ?? title,
        privacyStatus: uploaded.status?.privacyStatus ?? privacyStatus!,
        url: `https://www.youtube.com/watch?v=${uploaded.id}`,
      });
    } catch (error) {
      this.logger.warn(`YouTube upload webhook failed for ${uploaded.id}: ${String(error)}`);
    }
    return {
      id: uploaded.id,
      channelId,
      privacyStatus: uploaded.status?.privacyStatus ?? privacyStatus,
      url: `https://www.youtube.com/watch?v=${uploaded.id}`,
    };
  }
}
