import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { TikTokSyncService } from './tiktok-sync.service';
import { TikTokPublishingApiService } from './tiktok-publishing-api.service';
import { Readable } from 'stream';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { TikTokAccessService } from './tiktok-access.service';
import { I18nContext } from 'nestjs-i18n';

const MIN_CHUNK_SIZE = 5 * 1024 * 1024;
// Leave headroom for the browser/proxy request body on every chunk.
const MAX_TRANSFER_CHUNK_SIZE = 9_000_000;
const MAX_FILE_SIZE = 1_000_000_000;
const PRIVACY = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
];

export type StartPost = {
  openId: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  durationSec: number;
  title: string;
  privacyLevel: string;
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  brandOrganic: boolean;
  brandContent: boolean;
  isAigc: boolean;
  consent: boolean;
};

@Injectable()
export class TikTokPublishingService {
  private readonly sending = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly sync: TikTokSyncService,
    private readonly api: TikTokPublishingApiService,
    private readonly encryption: TokenEncryptionService,
    private readonly access: TikTokAccessService,
  ) {}

  private assertEnabled() {
    if (!this.config.get<boolean>('tiktok.postingEnabled'))
      throw new ServiceUnavailableException(
        'Chưa bật TIKTOK_POSTING_ENABLED sau khi ứng dụng được cấp quyền video.publish.',
      );
  }

  async creatorInfo(openId: string, user?: AuthenticatedUser) {
    this.assertEnabled();
    const accountWhere = await this.access.accountWhere(user);
    const account = await this.prisma.tikTokAccount.findFirst({
      where: { openId, ...accountWhere },
      select: { id: true },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    const { token } = await this.sync.postingAccess(openId);
    return this.api.creatorInfo(token);
  }

  async start(input: StartPost, user: AuthenticatedUser | string) {
    this.assertEnabled();
    if (!input.consent)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.consentRequired'),
      );
    if (
      !Number.isSafeInteger(input.fileSize) ||
      input.fileSize < 1 ||
      input.fileSize > MAX_FILE_SIZE
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.fileSizeRange'),
      );
    if (
      !['video/mp4', 'video/quicktime', 'video/webm'].includes(input.mimeType)
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.onlySupportedFormats'),
      );
    if (!Number.isFinite(input.durationSec) || input.durationSec <= 0)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.cannotReadDuration'),
      );
    if (!input.title.trim() || input.title.length > 2200)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.titleLengthRange'),
      );
    if (!PRIVACY.includes(input.privacyLevel))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.invalidPrivacyLevel'),
      );
    if (
      typeof input.brandOrganic !== 'boolean' ||
      typeof input.brandContent !== 'boolean' ||
      typeof input.isAigc !== 'boolean'
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.invalidContentDisclosure'),
      );
    if (
      input.brandContent &&
      !['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS'].includes(
        input.privacyLevel,
      )
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.brandedContentNotPrivate'),
      );
    const accountWhere = await this.access.accountWhere(
      typeof user === 'string' ? undefined : user,
    );
    const owned = await this.prisma.tikTokAccount.findFirst({
      where: { openId: input.openId, ...accountWhere },
      select: { id: true },
    });
    if (!owned)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.accountNotFound'),
      );
    const { account, token } = await this.sync.postingAccess(input.openId);
    const creator = await this.api.creatorInfo(token);
    if (!creator.privacy_level_options?.includes(input.privacyLevel))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.privacyNotAvailable'),
      );
    if (input.durationSec > creator.max_video_post_duration_sec)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.videoExceedsMaxDuration', {
          args: { maxDuration: creator.max_video_post_duration_sec },
        }),
      );
    if (
      (input.allowComment && creator.comment_disabled) ||
      (input.allowDuet && creator.duet_disabled) ||
      (input.allowStitch && creator.stitch_disabled)
    )
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.interactionDisabled'),
      );
    const desiredChunks = Math.ceil(input.fileSize / MAX_TRANSFER_CHUNK_SIZE);
    const proposedChunkSize = Math.floor(input.fileSize / desiredChunks);
    // TikTok rejects chunks smaller than 5 MiB. A file between 9 MB and
    // 10 MiB cannot be split into two valid chunks, so send it whole.
    const chunkSize =
      proposedChunkSize < MIN_CHUNK_SIZE ? input.fileSize : proposedChunkSize;
    const totalChunks = Math.max(1, Math.floor(input.fileSize / chunkSize));
    const result = await this.api.init(
      token,
      {
        title: input.title,
        privacy_level: input.privacyLevel,
        disable_comment: !input.allowComment,
        disable_duet: !input.allowDuet,
        disable_stitch: !input.allowStitch,
        brand_organic_toggle: input.brandOrganic,
        brand_content_toggle: input.brandContent,
        is_aigc: input.isAigc,
      },
      input.fileSize,
      chunkSize,
      totalChunks,
    );
    if (!result.publish_id || !result.upload_url)
      throw new ServiceUnavailableException(
        'TikTok không trả địa chỉ tải video.',
      );
    const job = await this.prisma.tikTokPublishJob.create({
      data: {
        accountId: account.id,
        requestedById: typeof user === 'string' ? user : user.id,
        publishId: result.publish_id,
        uploadUrl: this.encryption.encrypt(result.upload_url),
        fileName: input.fileName,
        fileSize: BigInt(input.fileSize),
        mimeType: input.mimeType,
        chunkSize,
        totalChunks,
        title: input.title,
        privacyLevel: input.privacyLevel,
      },
    });
    return this.publicJob(job);
  }

  private publicJob(job: {
    id: string;
    publishId: string;
    fileName: string;
    fileSize: bigint;
    chunkSize: number;
    totalChunks: number;
    bytesUploaded: bigint;
    status: string;
    failReason: string | null;
    createdAt: Date;
    privacyLevel: string;
    title?: string;
  }) {
    return {
      id: job.id,
      publishId: job.publishId,
      fileName: job.fileName,
      fileSize: Number(job.fileSize),
      chunkSize: job.chunkSize,
      totalChunks: job.totalChunks,
      bytesUploaded: Number(job.bytesUploaded),
      status: job.status,
      failReason: job.failReason,
      privacyLevel: job.privacyLevel,
      title: job.title,
      createdAt: job.createdAt.toISOString(),
    };
  }

  async jobs(user?: AuthenticatedUser) {
    const accountWhere = await this.access.accountWhere(user);
    const rows = await this.prisma.tikTokPublishJob.findMany({
      where: { account: accountWhere },
      include: { account: { select: { openId: true, displayName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return rows.map((row) => ({
      ...this.publicJob(row),
      account: row.account,
    }));
  }

  async prepareResume(jobId: string, user?: AuthenticatedUser) {
    const accountWhere = await this.access.accountWhere(user);
    const job = await this.prisma.tikTokPublishJob.findFirst({
      where: { id: jobId, account: accountWhere },
      include: { account: true },
    });
    if (!job)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.postNotFound'),
      );
    if (job.status !== 'UPLOADING' || !job.uploadUrl)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.postCannotContinue'),
      );
    if (this.sending.has(jobId))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.videoUploadingElsewhere'),
      );
    const { token } = await this.sync.postingAccess(job.account.openId);
    const remote = await this.api.status(token, job.publishId);
    if (remote.status === 'FAILED') {
      await this.prisma.tikTokPublishJob.update({
        where: { id: jobId },
        data: {
          status: 'FAILED',
          failReason:
            remote.fail_reason?.slice(0, 255) || 'TikTok đã dừng lần tải này.',
          uploadUrl: null,
        },
      });
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.uploadStopped'),
      );
    }
    const uploaded = remote.uploaded_bytes;
    if (
      !Number.isSafeInteger(uploaded) ||
      uploaded === undefined ||
      uploaded < 0
    )
      throw new ServiceUnavailableException(
        'Không xác nhận được số byte TikTok đã nhận. Vui lòng thử lại sau.',
      );
    if (uploaded === Number(job.fileSize)) {
      const updated = await this.prisma.tikTokPublishJob.update({
        where: { id: jobId },
        data: {
          bytesUploaded: job.fileSize,
          status: 'PROCESSING_UPLOAD',
          uploadUrl: null,
        },
      });
      return this.publicJob(updated);
    }
    if (uploaded % job.chunkSize !== 0 || uploaded > Number(job.fileSize))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.progressMismatch'),
      );
    const updated =
      uploaded === Number(job.bytesUploaded)
        ? job
        : await this.prisma.tikTokPublishJob.update({
            where: { id: jobId },
            data: { bytesUploaded: BigInt(uploaded) },
          });
    return this.publicJob(updated);
  }

  async uploadChunk(
    jobId: string,
    index: number,
    length: number,
    body: Readable,
    user?: AuthenticatedUser,
  ) {
    const accountWhere = await this.access.accountWhere(user);
    const job = await this.prisma.tikTokPublishJob.findFirst({
      where: { id: jobId, account: accountWhere },
    });
    if (!job)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.postNotFound'),
      );
    if (job.status !== 'UPLOADING' || !job.uploadUrl)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.postNotAcceptingVideo'),
      );
    if (!Number.isSafeInteger(index) || index < 0 || index >= job.totalChunks)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.invalidPartIndex'),
      );
    const start = index * job.chunkSize;
    const expected =
      index === job.totalChunks - 1
        ? Number(job.fileSize) - start
        : job.chunkSize;
    if (Number(job.bytesUploaded) !== start || length !== expected)
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.partsOrderAndSize'),
      );
    if (this.sending.has(jobId))
      throw new BadRequestException(
        I18nContext.current()!.t('tiktok.anotherPartInFlight'),
      );
    this.sending.add(jobId);
    try {
      const status = await this.api.upload(
        this.encryption.decrypt(job.uploadUrl),
        body,
        job.mimeType,
        start,
        start + expected - 1,
        Number(job.fileSize),
        expected,
      );
      if (
        (index === job.totalChunks - 1 && status !== 201) ||
        (index < job.totalChunks - 1 && status !== 206)
      )
        throw new ServiceUnavailableException(
          'TikTok trả trạng thái tải video không đúng thứ tự.',
        );
      const updated = await this.prisma.tikTokPublishJob.update({
        where: { id: jobId },
        data: {
          bytesUploaded: BigInt(start + expected),
          ...(index === job.totalChunks - 1
            ? { status: 'PROCESSING_UPLOAD', uploadUrl: null }
            : {}),
        },
      });
      return this.publicJob(updated);
    } finally {
      this.sending.delete(jobId);
    }
  }

  async refreshStatus(jobId: string, user?: AuthenticatedUser) {
    const accountWhere = await this.access.accountWhere(user);
    const job = await this.prisma.tikTokPublishJob.findFirst({
      where: { id: jobId, account: accountWhere },
      include: { account: true },
    });
    if (!job)
      throw new NotFoundException(
        I18nContext.current()!.t('tiktok.postNotFound'),
      );
    if (
      job.status === 'UPLOADING' ||
      job.status === 'FAILED' ||
      job.status === 'PUBLISH_COMPLETE'
    )
      return this.publicJob(job);
    const { token } = await this.sync.postingAccess(job.account.openId);
    const result = await this.api.status(token, job.publishId);
    const updated = await this.prisma.tikTokPublishJob.update({
      where: { id: jobId },
      data: {
        status: ['PROCESSING_UPLOAD', 'PUBLISH_COMPLETE', 'FAILED'].includes(
          result.status,
        )
          ? result.status
          : job.status,
        failReason: result.fail_reason?.slice(0, 255) || null,
      },
    });
    return this.publicJob(updated);
  }
}
