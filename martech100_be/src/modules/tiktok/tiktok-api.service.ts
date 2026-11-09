import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';

export const TIKTOK_SCOPES = [
  'user.info.basic',
  'user.info.profile',
  'user.info.stats',
  'video.list',
];
export type ProviderVideo = {
  id: string;
  title?: string;
  video_description?: string;
  share_url?: string;
  cover_image_url?: string;
  embed_link?: string;
  create_time?: number;
  duration?: number;
  height?: number;
  width?: number;
  is_aigc?: boolean;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
};
type ProviderUser = {
  open_id: string;
  union_id?: string;
  display_name?: string;
  avatar_url?: string;
  follower_count?: number;
  following_count?: number;
  likes_count?: number;
  video_count?: number;
};
export type ProviderToken = {
  open_id: string;
  scope: string;
  access_token: string;
  refresh_token: string;
  expires_in: number;
  refresh_expires_in: number;
};

@Injectable()
export class TikTokApiService {
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}

  isConfigured() {
    return Boolean(
      this.config.get('tiktok.clientKey') &&
      this.config.get('tiktok.clientSecret') &&
      this.config.get('tiktok.redirectUri'),
    );
  }

  authorizationUrl(state: string) {
    this.assertConfigured();
    const url = new URL('https://www.tiktok.com/v2/auth/authorize/');
    url.search = new URLSearchParams({
      client_key: this.config.getOrThrow('tiktok.clientKey'),
      redirect_uri: this.config.getOrThrow('tiktok.redirectUri'),
      response_type: 'code',
      scope: [
        ...TIKTOK_SCOPES,
        ...(this.config.get<boolean>('tiktok.postingEnabled')
          ? ['video.publish']
          : []),
      ].join(','),
      state,
      disable_auto_auth: '1',
    }).toString();
    return url.toString();
  }

  async token(
    grant: { code: string } | { refresh_token: string },
  ): Promise<ProviderToken> {
    this.assertConfigured();
    const body = new URLSearchParams({
      client_key: this.config.getOrThrow('tiktok.clientKey'),
      client_secret: this.config.getOrThrow('tiktok.clientSecret'),
      grant_type: 'code' in grant ? 'authorization_code' : 'refresh_token',
      ...grant,
      ...('code' in grant
        ? { redirect_uri: this.config.getOrThrow<string>('tiktok.redirectUri') }
        : {}),
    });
    const result = await this.request<ProviderToken & { error?: string }>(
      'v2/oauth/token/',
      'POST',
      undefined,
      body,
    );
    if (
      result.error ||
      !result.open_id ||
      !result.access_token ||
      !result.refresh_token ||
      !Number.isFinite(result.expires_in) ||
      !Number.isFinite(result.refresh_expires_in)
    ) {
      throw new ServiceUnavailableException(
        'Không thể cấp hoặc gia hạn token TikTok. Vui lòng kết nối lại.',
      );
    }
    return result;
  }

  async profile(token: string, includeStats: boolean): Promise<ProviderUser> {
    const fields =
      'open_id,union_id,display_name,avatar_url' +
      (includeStats
        ? ',follower_count,following_count,likes_count,video_count'
        : '');
    const result = await this.request<{
      data?: { user?: ProviderUser };
      error?: { code?: string };
    }>(`v2/user/info/?fields=${fields}`, 'GET', token);
    if (
      !result.data?.user?.open_id ||
      (result.error?.code && result.error.code !== 'ok')
    )
      throw new ServiceUnavailableException('Không thể đồng bộ hồ sơ TikTok.');
    return result.data.user;
  }

  async videos(token: string, cursor?: number) {
    const fields =
      'id,title,video_description,share_url,cover_image_url,embed_link,create_time,duration,height,width,is_aigc,view_count,like_count,comment_count,share_count';
    const result = await this.request<{
      data?: { videos?: ProviderVideo[]; cursor?: number; has_more?: boolean };
      error?: { code?: string };
    }>(`v2/video/list/?fields=${fields}`, 'POST', token, {
      max_count: 20,
      ...(cursor !== undefined ? { cursor } : {}),
    });
    if (!result.data || (result.error?.code && result.error.code !== 'ok'))
      throw new ServiceUnavailableException('Không thể đồng bộ video TikTok.');
    return {
      videos: result.data.videos ?? [],
      cursor: result.data.cursor,
      hasMore: Boolean(result.data.has_more),
    };
  }

  /** Best-effort provider revocation. Local data is still removed on failure. */
  async revoke(token: string): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const body = new URLSearchParams({
      client_key: this.config.getOrThrow('tiktok.clientKey'),
      client_secret: this.config.getOrThrow('tiktok.clientSecret'),
      token,
    });
    try {
      const response = await this.http.axiosRef.post(
        'https://open.tiktokapis.com/v2/oauth/revoke/',
        body,
        {
          timeout: 20_000,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          validateStatus: () => true,
        },
      );
      return response.status >= 200 && response.status < 300;
    } catch {
      return false;
    }
  }

  private assertConfigured() {
    if (!this.isConfigured())
      throw new ServiceUnavailableException(
        'Chưa cấu hình TikTok OAuth trên backend.',
      );
  }

  private async request<T>(
    path: string,
    method: 'GET' | 'POST',
    token?: string,
    data?: unknown,
  ): Promise<T> {
    try {
      const response = await this.http.axiosRef.request<T>({
        url: `https://open.tiktokapis.com/${path}`,
        method,
        data,
        timeout: 20_000,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(data instanceof URLSearchParams
            ? { 'Content-Type': 'application/x-www-form-urlencoded' }
            : {}),
        },
        validateStatus: () => true,
      });
      if (
        response.status >= 400 ||
        typeof response.data !== 'object' ||
        !response.data
      )
        throw new Error('provider_failure');
      return response.data;
    } catch {
      // Never propagate Axios errors: they contain credentials in request headers/body.
      throw new ServiceUnavailableException(
        'TikTok tạm thời không khả dụng. Dữ liệu đã lưu vẫn được giữ nguyên.',
      );
    }
  }
}
