import { PrismaService } from '../../prisma/prisma.service';
import { YouTubeOAuthService } from './youtube-oauth.service';
import { YouTubeUploadService } from './youtube-upload.service';
import { YouTubeVideoUploadedWebhookEvent } from '../webhook-apps/events/youtube-video-uploaded.webhook-event';

function box(type: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, payload]);
}

const movieHeader = Buffer.alloc(20);
movieHeader.writeUInt32BE(1000, 12);
movieHeader.writeUInt32BE(300000, 16);
const trackHeader = Buffer.alloc(84);
trackHeader.writeUInt32BE(1920 * 65536, 76);
trackHeader.writeUInt32BE(1080 * 65536, 80);
const handler = Buffer.alloc(12);
handler.write('vide', 8, 4, 'ascii');
const buffer = Buffer.concat([
  box('ftyp', Buffer.from('isom')),
  box('moov', Buffer.concat([box('mvhd', movieHeader), box('trak', Buffer.concat([box('tkhd', trackHeader), box('mdia', box('hdlr', handler))]))])),
]);
const file = {
  buffer,
  size: buffer.length,
  originalname: 'small.mp4',
  mimetype: 'video/mp4',
};
const shortMovieHeader = Buffer.from(movieHeader);
shortMovieHeader.writeUInt32BE(120000, 16);
const shortTrackHeader = Buffer.from(trackHeader);
shortTrackHeader.writeUInt32BE(1080 * 65536, 76);
shortTrackHeader.writeUInt32BE(1920 * 65536, 80);
const shortBuffer = Buffer.concat([box('ftyp', Buffer.from('isom')), box('moov', Buffer.concat([box('mvhd', shortMovieHeader), box('trak', Buffer.concat([box('tkhd', shortTrackHeader), box('mdia', box('hdlr', handler))]))]))]);
const shortFile = { ...file, buffer: shortBuffer, size: shortBuffer.length };
const fields = {
  title: 'Local test',
  description: '',
  privacyStatus: 'private',
  madeForKids: 'false',
  uploadKind: 'video',
};

describe('YouTubeUploadService', () => {
  const upsert = jest.fn();
  const createWatch = jest.fn();
  const emit = jest.fn().mockResolvedValue(undefined);
  const service = new YouTubeUploadService(
    { youTubeVideo: { upsert }, youTubeCommentWatch: { create: createWatch } } as unknown as PrismaService,
    {
      accessTokenForChannel: jest.fn().mockResolvedValue('test-token'),
    } as unknown as YouTubeOAuthService,
    { emit } as unknown as YouTubeVideoUploadedWebhookEvent,
  );
  afterEach(() => {
    jest.restoreAllMocks();
    upsert.mockClear();
    createWatch.mockClear();
    emit.mockClear();
  });

  it('blocks an ambiguous or different channel before starting upload', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ items: [{ id: 'other-channel' }] }), {
        status: 200,
      }),
    );
    await expect(
      service.upload('user', 'selected-channel', fields, file),
    ).rejects.toThrow('Không xác định duy nhất kênh đích');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('rejects a vertical short when Video thường was selected', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await expect(service.upload('user', 'selected-channel', fields, shortFile)).rejects.toThrow('tự phân loại');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a horizontal video when Shorts was selected', async () => {
    const fetchMock = jest.spyOn(global, 'fetch');
    await expect(service.upload('user', 'selected-channel', { ...fields, uploadKind: 'shorts' }, file)).rejects.toThrow('Shorts cần');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uploads only after channel verification and records the returned video', async () => {
    const fetchMock = jest
      .spyOn(global, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ id: 'selected-channel' }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(null, {
          status: 200,
          headers: {
            location:
              'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=test',
          },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'video123',
            snippet: { channelId: 'selected-channel', title: 'Local test' },
            status: { privacyStatus: 'private' },
          }),
          { status: 201 },
        ),
      );
    const result = await service.upload(
      'user',
      'selected-channel',
      fields,
      file,
    );
    expect(result.id).toBe('video123');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(createWatch).toHaveBeenCalledWith({ data: { videoId: 'video123', commentCount: 0n } });
    expect(emit).toHaveBeenCalledWith('user', expect.objectContaining({
      channelId: 'selected-channel', videoId: 'video123', privacyStatus: 'private',
    }));
  });
});
