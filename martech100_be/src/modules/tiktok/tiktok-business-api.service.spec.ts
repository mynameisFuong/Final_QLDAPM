import { TikTokBusinessApiService } from './tiktok-business-api.service';

describe('TikTok API for Business client', () => {
  const values: Record<string, string> = {
    'tiktok.businessAppId': 'app-id',
    'tiktok.businessSecret': 'secret',
    'tiktok.businessAuthorizationUrl': 'https://business-api.tiktok.com/portal/auth?app_id=app-id',
    'tiktok.businessRedirectUri': 'https://example.com/api/tiktok/business/oauth/callback/',
  };
  let request: jest.Mock;
  let api: TikTokBusinessApiService;

  beforeEach(() => {
    request = jest.fn();
    api = new TikTokBusinessApiService(
      { axiosRef: { request } } as any,
      { get: (key: string) => values[key], getOrThrow: (key: string) => values[key] } as any,
    );
  });

  it('keeps state and exact public redirect URI in the account-holder authorization URL', () => {
    const url = new URL(api.authorizationUrl('random-state'));
    expect(url.searchParams.get('state')).toBe('random-state');
    expect(url.searchParams.get('redirect_uri')).toBe(values['tiktok.businessRedirectUri']);
  });

  it('uses separate Business OAuth and comment endpoints with account token', async () => {
    request.mockResolvedValueOnce({ status: 200, data: { code: 0, data: {
      open_id: 'business-open', access_token: 'access', refresh_token: 'refresh', expires_in: 86400,
    } } }).mockResolvedValueOnce({ status: 200, data: { code: 0, data: {
      comments: [{ comment_id: 'comment-id', video_id: 'video-id', text: 'Hello' }],
      cursor: 30, has_more: true,
    } } });
    expect((await api.exchange('auth-code')).open_id).toBe('business-open');
    expect(request.mock.calls[0][0]).toEqual(expect.objectContaining({
      url: 'https://business-api.tiktok.com/open_api/v1.3/tt_user/oauth2/token/',
      data: expect.objectContaining({ client_id: 'app-id', client_secret: 'secret', auth_code: 'auth-code', grant_type: 'authorization_code' }),
    }));
    const result = await api.comments('access', 'business-open', 'video-id', 0);
    expect(result).toEqual(expect.objectContaining({ hasMore: true, cursor: 30 }));
    expect(request.mock.calls[1][0]).toEqual(expect.objectContaining({
      url: 'https://business-api.tiktok.com/open_api/v1.3/business/comment/list/',
      headers: expect.objectContaining({ 'Access-Token': 'access' }),
      params: expect.objectContaining({ business_id: 'business-open', video_id: 'video-id', max_count: 30 }),
    }));
  });

  it('does not leak headers or secrets when TikTok rejects a request', async () => {
    request.mockRejectedValue(new Error('Request headers contain secret'));
    await expect(api.comments('access', 'business-open', 'video-id')).rejects.toThrow('Không kết nối được');
  });

  it('sends a text reply to the selected owned video comment', async () => {
    request.mockResolvedValue({ status: 200, data: { code: 0, data: {
      comment: { comment_id: 'reply-id', parent_comment_id: 'comment-id', video_id: 'video-id', text: 'Cảm ơn bạn' },
    } } });
    await expect(api.reply('access', 'business-open', 'video-id', 'comment-id', 'Cảm ơn bạn'))
      .resolves.toEqual(expect.objectContaining({ comment_id: 'reply-id' }));
    expect(request).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://business-api.tiktok.com/open_api/v1.3/business/comment/reply/create/',
      method: 'POST',
      headers: expect.objectContaining({ 'Access-Token': 'access', 'Content-Type': 'application/json' }),
      data: {
        business_id: 'business-open', video_id: 'video-id', comment_id: 'comment-id', text: 'Cảm ơn bạn',
      },
    }));
  });
});
