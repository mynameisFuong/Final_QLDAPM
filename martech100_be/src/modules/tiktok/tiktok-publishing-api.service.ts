import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { Readable } from 'stream';

export type CreatorInfo = {
  creator_username: string;
  creator_nickname: string;
  privacy_level_options: string[];
  comment_disabled: boolean;
  duet_disabled: boolean;
  stitch_disabled: boolean;
  max_video_post_duration_sec: number;
};

type ProviderResult<T> = { data?: T; error?: { code?: string; message?: string } };

@Injectable()
export class TikTokPublishingApiService {
  constructor(private readonly http: HttpService) {}

  private async post<T>(
    path: string,
    token: string,
    body?: unknown,
  ): Promise<T> {
    try {
      const response = await this.http.axiosRef.post<ProviderResult<T>>(
        `https://open.tiktokapis.com/v2/post/publish/${path}`,
        body ?? {},
        {
          timeout: 20_000,
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json; charset=UTF-8',
          },
          validateStatus: () => true,
        },
      );
      if (
        response.status >= 400 ||
        response.data?.error?.code !== 'ok' ||
        !response.data.data
      ) {
        const code = String(
          response.data?.error?.code || response.status,
        ).slice(0, 80);
        if (code === 'unaudited_client_can_only_post_to_private_accounts')
          throw new ServiceUnavailableException(
            'TikTok chỉ cho ứng dụng Sandbox/chưa kiểm duyệt đăng vào tài khoản TikTok riêng tư. Hãy chuyển tài khoản nhận video sang Riêng tư và chọn “Chỉ mình tôi”, hoặc hoàn tất kiểm duyệt ứng dụng để đăng bằng tài khoản công khai.',
          );
        const detail = String(response.data?.error?.message || '')
          .replace(/[\r\n\t]/g, ' ')
          .slice(0, 240);
        throw new ServiceUnavailableException(
          `TikTok từ chối đăng video (${code})${detail ? `: ${detail}` : '.'}`,
        );
      }
      return response.data.data;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      // Axios errors may include Authorization or the signed upload URL.
      throw new ServiceUnavailableException(
        'Không kết nối được TikTok Content Posting API.',
      );
    }
  }

  creatorInfo(token: string) {
    return this.post<CreatorInfo>('creator_info/query/', token);
  }

  init(
    token: string,
    postInfo: Record<string, unknown>,
    videoSize: number,
    chunkSize: number,
    totalChunks: number,
  ) {
    return this.post<{ publish_id: string; upload_url: string }>(
      'video/init/',
      token,
      {
        post_info: postInfo,
        source_info: {
          source: 'FILE_UPLOAD',
          video_size: videoSize,
          chunk_size: chunkSize,
          total_chunk_count: totalChunks,
        },
      },
    );
  }

  status(token: string, publishId: string) {
    return this.post<{
      status: string;
      fail_reason?: string;
      uploaded_bytes?: number;
      publicaly_available_post_id?: Array<string | number>;
    }>('status/fetch/', token, { publish_id: publishId });
  }

  async upload(
    url: string,
    body: Readable,
    contentType: string,
    start: number,
    end: number,
    total: number,
    length: number,
  ) {
    const target = new URL(url);
    if (
      target.protocol !== 'https:' ||
      !/^(?:open-upload(?:-[a-z0-9]+)?|upload(?:\.[a-z0-9-]+)?)\.tiktokapis\.com$/i.test(
        target.hostname,
      )
    )
      throw new ServiceUnavailableException(
        'TikTok trả về địa chỉ tải video không hợp lệ.',
      );
    try {
      const response = await this.http.axiosRef.put(url, body, {
        timeout: 90_000,
        maxBodyLength: length,
        maxRedirects: 0,
        validateStatus: () => true,
        headers: {
          'Content-Type': contentType,
          'Content-Length': length,
          'Content-Range': `bytes ${start}-${end}/${total}`,
        },
      });
      if (response.status !== 201 && response.status !== 206)
        throw new ServiceUnavailableException(
          `TikTok từ chối phần video (${response.status}).`,
        );
      return response.status;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      throw new ServiceUnavailableException(
        'Không tải được phần video lên TikTok.',
      );
    }
  }
}
