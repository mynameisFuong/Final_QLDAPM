import { Readable } from 'stream';
import { TikTokPublishingService } from './tiktok-publishing.service';

describe('TikTok direct publishing', () => {
  const account = { id: 'a1', openId: 'open-a' };
  let prisma: any;
  let api: any;
  let service: TikTokPublishingService;
  beforeEach(() => {
    prisma = {
      tikTokAccount: {
        findFirst: jest.fn().mockResolvedValue(account),
      },
      tikTokPublishJob: {
        create: jest.fn().mockImplementation(async ({ data }) => ({
          ...data,
          id: 'job-a',
          bytesUploaded: BigInt(0),
          status: 'UPLOADING',
          failReason: null,
          createdAt: new Date(0),
        })),
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    api = {
      creatorInfo: jest.fn().mockResolvedValue({
        privacy_level_options: ['SELF_ONLY'],
        max_video_post_duration_sec: 300,
        comment_disabled: false,
        duet_disabled: false,
        stitch_disabled: false,
      }),
      init: jest.fn().mockResolvedValue({
        publish_id: 'publish-a',
        upload_url: 'https://open-upload.tiktokapis.com/video/?token=secret',
      }),
      upload: jest.fn().mockResolvedValue(201),
      status: jest.fn(),
    };
    service = new TikTokPublishingService(
      prisma,
      { get: () => true } as any,
      {
        postingAccess: jest
          .fn()
          .mockResolvedValue({ account, token: 'access' }),
      } as any,
      api,
      {
        encrypt: (s: string) => `encrypted-${s}`,
        decrypt: (s: string) => s.replace('encrypted-', ''),
      } as any,
      { accountWhere: jest.fn().mockResolvedValue({}) } as any,
    );
  });
  const input = {
    openId: 'open-a',
    fileName: 'video.mp4',
    fileSize: 15_000_123,
    mimeType: 'video/mp4',
    durationSec: 20,
    title: 'Bài đăng',
    privacyLevel: 'SELF_ONLY',
    allowComment: false,
    allowDuet: false,
    allowStitch: false,
    brandOrganic: false,
    brandContent: false,
    isAigc: false,
    consent: true,
  };

  it('requires explicit consent and current creator privacy options before initializing', async () => {
    await expect(
      service.start({ ...input, consent: false }, 'u1'),
    ).rejects.toThrow();
    await expect(
      service.start({ ...input, privacyLevel: 'PUBLIC_TO_EVERYONE' }, 'u1'),
    ).rejects.toThrow();
    expect(api.init).not.toHaveBeenCalled();
  });

  it('requires public or friends visibility for branded content', async () => {
    await expect(
      service.start({ ...input, brandContent: true }, 'u1'),
    ).rejects.toThrow('không thể đăng ở chế độ riêng tư');
    expect(api.init).not.toHaveBeenCalled();
  });

  it('creates a private file-upload job without returning the signed upload URL', async () => {
    const result = await service.start(input, 'u1');
    expect(api.init).toHaveBeenCalledWith(
      'access',
      expect.objectContaining({
        privacy_level: 'SELF_ONLY',
        brand_organic_toggle: false,
        brand_content_toggle: false,
        is_aigc: false,
      }),
      15_000_123,
      7_500_061,
      2,
    );
    expect(prisma.tikTokPublishJob.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          uploadUrl: expect.stringContaining('encrypted-'),
        }),
      }),
    );
    expect(result).not.toHaveProperty('uploadUrl');
  });

  it('keeps each chunk of a 42 MB video between TikTok and proxy limits', async () => {
    const result = await service.start(
      { ...input, fileSize: 42_128_949 },
      'u1',
    );
    expect(result.chunkSize).toBe(8_425_789);
    expect(result.totalChunks).toBe(5);
    expect(result.fileSize - (result.totalChunks - 1) * result.chunkSize).toBe(
      8_425_793,
    );
  });

  it('rejects out-of-order chunks and completes only after the final TikTok response', async () => {
    const job = {
      id: 'job-a',
      publishId: 'publish-a',
      status: 'UPLOADING',
      uploadUrl:
        'encrypted-https://open-upload.tiktokapis.com/video/?token=secret',
      fileSize: BigInt(15_000_123),
      chunkSize: 10_000_000,
      totalChunks: 1,
      bytesUploaded: BigInt(0),
      mimeType: 'video/mp4',
      fileName: 'video.mp4',
      privacyLevel: 'SELF_ONLY',
      failReason: null,
      createdAt: new Date(0),
    };
    prisma.tikTokPublishJob.findFirst.mockResolvedValue(job);
    prisma.tikTokPublishJob.update.mockResolvedValue({
      ...job,
      status: 'PROCESSING_UPLOAD',
      uploadUrl: null,
      bytesUploaded: job.fileSize,
    });
    await expect(
      service.uploadChunk('job-a', 1, 1, Readable.from([])),
    ).rejects.toThrow();
    const result = await service.uploadChunk(
      'job-a',
      0,
      15_000_123,
      Readable.from([]),
    );
    expect(result.status).toBe('PROCESSING_UPLOAD');
    expect(api.upload).toHaveBeenCalledWith(
      expect.stringContaining('open-upload.tiktokapis.com'),
      expect.anything(),
      'video/mp4',
      0,
      15_000_122,
      15_000_123,
      15_000_123,
    );
  });

  it('uploads multi-part files sequentially and merges the trailing bytes into the final chunk', async () => {
    const job = {
      id: 'job-b',
      publishId: 'publish-b',
      status: 'UPLOADING',
      uploadUrl:
        'encrypted-https://open-upload.tiktokapis.com/video/?token=secret',
      fileSize: BigInt(25_000_123),
      chunkSize: 10_000_000,
      totalChunks: 2,
      bytesUploaded: BigInt(0),
      mimeType: 'video/mp4',
      fileName: 'video.mp4',
      privacyLevel: 'SELF_ONLY',
      failReason: null,
      createdAt: new Date(0),
    };
    prisma.tikTokPublishJob.findFirst.mockImplementation(async () => job);
    prisma.tikTokPublishJob.update.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) =>
        Object.assign(job, data),
    );
    api.upload.mockResolvedValueOnce(206).mockResolvedValueOnce(201);
    await service.uploadChunk('job-b', 0, 10_000_000, Readable.from([]));
    await service.uploadChunk('job-b', 1, 15_000_123, Readable.from([]));
    expect(api.upload).toHaveBeenNthCalledWith(
      2,
      expect.any(String),
      expect.anything(),
      'video/mp4',
      10_000_000,
      25_000_122,
      25_000_123,
      15_000_123,
    );
    expect(job.status).toBe('PROCESSING_UPLOAD');
    expect(job.uploadUrl).toBeNull();
  });

  it('resumes at the byte count confirmed by TikTok without initializing a new post', async () => {
    const job = {
      id: 'job-resume',
      account: { openId: 'open-a' },
      status: 'UPLOADING',
      uploadUrl: 'encrypted-https://open-upload.tiktokapis.com/video/',
      publishId: 'publish-resume',
      fileSize: BigInt(14_509_740),
      chunkSize: 7_254_870,
      totalChunks: 2,
      bytesUploaded: BigInt(7_254_870),
      fileName: 'video.mp4',
      privacyLevel: 'SELF_ONLY',
      failReason: null,
      createdAt: new Date(0),
    };
    prisma.tikTokPublishJob.findFirst.mockResolvedValue(job);
    api.status.mockResolvedValue({
      status: 'PROCESSING_UPLOAD',
      uploaded_bytes: 7_254_870,
    });
    const result = await service.prepareResume('job-resume');
    expect(result.bytesUploaded).toBe(7_254_870);
    expect(result.totalChunks).toBe(2);
    expect(api.init).not.toHaveBeenCalled();
  });

  it('refuses to resume when TikTok cannot confirm a whole chunk', async () => {
    prisma.tikTokPublishJob.findFirst.mockResolvedValue({
      id: 'job-resume',
      account: { openId: 'open-a' },
      status: 'UPLOADING',
      uploadUrl: 'encrypted-url',
      publishId: 'publish-resume',
      fileSize: BigInt(14_509_740),
      chunkSize: 7_254_870,
      bytesUploaded: BigInt(7_254_870),
    });
    api.status.mockResolvedValue({
      status: 'PROCESSING_UPLOAD',
      uploaded_bytes: 7_000_000,
    });
    await expect(service.prepareResume('job-resume')).rejects.toThrow(
      'không khớp',
    );
  });
  it('returns the saved caption for preparing a failed-channel retry without exposing upload credentials', async () => {
    prisma.tikTokPublishJob.findMany = jest.fn().mockResolvedValue([
      {
        id: 'failed-job',
        publishId: 'publish-a',
        fileName: 'video.mp4',
        fileSize: 100n,
        chunkSize: 100,
        totalChunks: 1,
        bytesUploaded: 100n,
        status: 'FAILED',
        failReason: 'provider rejected',
        createdAt: new Date(),
        privacyLevel: 'SELF_ONLY',
        title: 'Original caption',
        uploadUrl: 'signed-secret',
        account: { openId: 'open-a', displayName: 'Channel A' },
      },
    ]);
    const [job] = await service.jobs();
    expect(job.title).toBe('Original caption');
    expect(job.account.openId).toBe('open-a');
    expect(job).not.toHaveProperty('uploadUrl');
  });
});
