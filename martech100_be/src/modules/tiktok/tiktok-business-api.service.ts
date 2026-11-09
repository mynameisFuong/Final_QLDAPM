import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';

export type BusinessComment = {
  comment_id: string;
  video_id?: string;
  parent_comment_id?: string;
  text: string;
  image_url?: string;
  username?: string;
  display_name?: string;
  create_time?: string;
  likes?: number;
  replies?: number;
  status?: string;
  reply_list?: BusinessComment[];
};

type BusinessToken = {
  open_id: string;
  access_token: string;
  refresh_token?: string;
  expires_in: number;
};

type BusinessResponse<T> = {
  code: number;
  message?: string;
  data?: T;
};

@Injectable()
export class TikTokBusinessApiService {
  constructor(private readonly http: HttpService, private readonly config: ConfigService) {}

  isConfigured() {
    return Boolean(
      this.config.get<string>('tiktok.businessAppId') &&
      this.config.get<string>('tiktok.businessSecret') &&
      this.config.get<string>('tiktok.businessAuthorizationUrl') &&
      this.config.get<string>('tiktok.businessRedirectUri'),
    );
  }

  authorizationUrl(state: string) {
    if (!this.isConfigured()) throw new ServiceUnavailableException('Chưa cấu hình TikTok API for Business.');
    const url = new URL(this.config.getOrThrow<string>('tiktok.businessAuthorizationUrl'));
    if (url.protocol !== 'https:' || !/^(?:[a-z0-9-]+\.)?tiktok\.com$/i.test(url.hostname))
      throw new ServiceUnavailableException('TikTok Business authorization URL không hợp lệ.');
    url.searchParams.set('state', state);
    const redirectUri = this.config.getOrThrow<string>('tiktok.businessRedirectUri');
    if (!redirectUri.endsWith('/')) throw new ServiceUnavailableException('TikTok Business Redirect URI phải kết thúc bằng /.');
    url.searchParams.set('redirect_uri', redirectUri);
    return url.toString();
  }

  async exchange(authCode: string): Promise<BusinessToken> {
    const data = await this.request<BusinessToken>('tt_user/oauth2/token/', 'POST', {
      client_id: this.config.getOrThrow<string>('tiktok.businessAppId'),
      client_secret: this.config.getOrThrow<string>('tiktok.businessSecret'),
      grant_type: 'authorization_code',
      auth_code: authCode,
      redirect_uri: this.config.getOrThrow<string>('tiktok.businessRedirectUri'),
    });
    if (!data.open_id || !data.access_token || !data.refresh_token || !Number.isFinite(data.expires_in))
      throw new ServiceUnavailableException('TikTok Business không cấp đủ thông tin token.');
    return data;
  }

  async refresh(refreshToken: string): Promise<BusinessToken> {
    const data = await this.request<BusinessToken>('tt_user/oauth2/refresh_token/', 'POST', {
      client_id: this.config.getOrThrow<string>('tiktok.businessAppId'),
      client_secret: this.config.getOrThrow<string>('tiktok.businessSecret'),
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    if (!data.open_id || !data.access_token || !Number.isFinite(data.expires_in))
      throw new ServiceUnavailableException('Không thể gia hạn TikTok Business token.');
    return data;
  }

  comments(token: string, businessId: string, videoId: string, cursor = 0) {
    return this.commentPage('business/comment/list/', token, {
      business_id: businessId, video_id: videoId, cursor, max_count: 30,
      status: 'ALL', include_replies: 'true', sort_field: 'create_time', sort_order: 'desc',
    });
  }

  replies(token: string, businessId: string, videoId: string, commentId: string, cursor = 0) {
    return this.commentPage('business/comment/reply/list/', token, {
      business_id: businessId, video_id: videoId, comment_id: commentId,
      cursor, max_count: 30, status: 'ALL',
    });
  }

  async reply(token: string, businessId: string, videoId: string, commentId: string, text: string) {
    const data = await this.request<BusinessComment & { comment?: BusinessComment; reply?: BusinessComment }>(
      'business/comment/reply/create/',
      'POST',
      { business_id: businessId, video_id: videoId, comment_id: commentId, text },
      token,
    );
    const reply = data.comment ?? data.reply ?? data;
    if (!reply.comment_id)
      throw new ServiceUnavailableException('TikTok đã nhận phản hồi nhưng không trả về ID bình luận.');
    return reply;
  }

  private async commentPage(path: string, token: string, params: Record<string, string | number>) {
    const data = await this.request<{ comments?: BusinessComment[]; replies?: BusinessComment[]; reply_list?: BusinessComment[]; cursor?: number; has_more?: boolean }>(path, 'GET', undefined, token, params);
    return {
      comments: data.comments ?? data.replies ?? data.reply_list ?? [],
      cursor: data.cursor,
      hasMore: Boolean(data.has_more),
    };
  }

  private async request<T>(
    path: string,
    method: 'GET' | 'POST',
    data?: unknown,
    token?: string,
    params?: Record<string, string | number>,
  ): Promise<T> {
    let response: { status: number; data: BusinessResponse<T> };
    try {
      response = await this.http.axiosRef.request<BusinessResponse<T>>({
        url: `https://business-api.tiktok.com/open_api/v1.3/${path}`,
        method, data, params, timeout: 20_000,
        headers: {
          ...(token ? { 'Access-Token': token } : {}),
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        validateStatus: () => true,
      });
    } catch {
      // Axios errors can contain request headers with credentials.
      throw new ServiceUnavailableException('Không kết nối được TikTok Business API.');
    }
    if (response.status >= 400 || !response.data || response.data.code !== 0 || !response.data.data)
      throw new ServiceUnavailableException(`TikTok Business API từ chối yêu cầu (mã ${response.data?.code ?? response.status}).`);
    return response.data.data;
  }
}
