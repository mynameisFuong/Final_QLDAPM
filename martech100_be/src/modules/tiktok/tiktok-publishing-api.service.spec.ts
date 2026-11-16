import { Readable } from 'stream';
import { TikTokPublishingApiService } from './tiktok-publishing-api.service';

describe('TikTok Content Posting API', () => {
  const request = jest.fn();
  const post = jest.fn();
  const put = jest.fn();
  const api = new TikTokPublishingApiService({
    axiosRef: { request, post, put },
  } as any);

  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('uses the channel token and checks provider error code', async () => {
    post.mockResolvedValue({
      status: 200,
      data: { data: { creator_nickname: 'Kênh A' }, error: { code: 'ok' } },
    });
    await expect(api.creatorInfo('access')).resolves.toEqual({
      creator_nickname: 'Kênh A',
    });
    expect(post.mock.calls[0][0]).toContain(
      '/v2/post/publish/creator_info/query/',
    );
    expect(post.mock.calls[0][2].headers.Authorization).toBe('Bearer access');
    post.mockResolvedValue({
      status: 200,
      data: { error: { code: 'scope_not_authorized' } },
    });
    await expect(api.creatorInfo('access')).rejects.toThrow(
      'scope_not_authorized',
    );
  });

  it('never sends a chunk to an unexpected upload host', async () => {
    await expect(
      api.upload(
        'https://evil.example/upload',
        Readable.from([]),
        'video/mp4',
        0,
        4,
        5,
        5,
      ),
    ).rejects.toThrow();
    expect(put).not.toHaveBeenCalled();
  });

  it('uploads to a region-specific TikTok upload host', async () => {
    put.mockResolvedValue({ status: 201 });
    await expect(
      api.upload(
        'https://open-upload-sg.tiktokapis.com/video/?upload_id=1&upload_token=signed',
        Readable.from([]),
        'video/mp4',
        0,
        4,
        5,
        5,
      ),
    ).resolves.toBe(201);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('explains the private-account requirement for unaudited clients', async () => {
    post.mockResolvedValue({
      status: 403,
      data: {
        error: { code: 'unaudited_client_can_only_post_to_private_accounts' },
      },
    });
    await expect(api.creatorInfo('access')).rejects.toThrow(
      'tài khoản TikTok riêng tư',
    );
  });
});
