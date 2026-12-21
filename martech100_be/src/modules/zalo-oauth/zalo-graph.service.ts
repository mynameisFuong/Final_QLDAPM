import { HttpService } from '@nestjs/axios';
import { Injectable } from '@nestjs/common';
import { AxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { ZaloGraphApiException } from './zalo-graph.exceptions';

export interface ZaloTokenResult {
  access_token: string;
  refresh_token: string;
  expires_in: string;
}

export interface ZaloProfile {
  id: string;
  name?: string;
  picture?: { data?: { url?: string } };
}

type ZaloResponse<T> = T & { error?: number };

const OAUTH_BASE_URL = 'https://oauth.zaloapp.com/v4';
const GRAPH_BASE_URL = 'https://graph.zalo.me/v2.0';

/**
 * Official Zalo Social API (OAuth v4 / PKCE). See
 * https://developers.zalo.me/docs/social-api. Distinct from the unofficial
 * zca-js QR-login connector in ../zalo-personal.
 */
@Injectable()
export class ZaloGraphService {
  constructor(private readonly httpService: HttpService) {}

  async exchangeCodeForToken(
    code: string,
    appId: string,
    appSecret: string,
    codeVerifier: string,
  ): Promise<ZaloTokenResult> {
    return this.postForm({
      appId,
      appSecret,
      body: {
        code,
        app_id: appId,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      },
    });
  }

  async refreshToken(
    refreshToken: string,
    appId: string,
    appSecret: string,
  ): Promise<ZaloTokenResult> {
    return this.postForm({
      appId,
      appSecret,
      body: {
        refresh_token: refreshToken,
        app_id: appId,
        grant_type: 'refresh_token',
      },
    });
  }

  async getProfile(accessToken: string): Promise<ZaloProfile> {
    try {
      const response = await firstValueFrom(
        this.httpService.get<ZaloResponse<ZaloProfile>>(
          `${GRAPH_BASE_URL}/me`,
          {
            params: { fields: 'id,name,picture' },
            headers: { access_token: accessToken },
            timeout: 15000,
          },
        ),
      );
      const profile = response.data;
      if (profile?.error || !profile?.id) {
        throw new ZaloGraphApiException(
          profile?.error,
          'Zalo profile unavailable',
        );
      }
      return profile;
    } catch (error) {
      throw this.toGraphException(error);
    }
  }

  private async postForm(options: {
    appId: string;
    appSecret: string;
    body: Record<string, string>;
  }): Promise<ZaloTokenResult> {
    try {
      const params = new URLSearchParams(options.body);
      const response = await firstValueFrom(
        this.httpService.post<ZaloResponse<ZaloTokenResult>>(
          `${OAUTH_BASE_URL}/access_token`,
          params.toString(),
          {
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded',
              secret_key: options.appSecret,
            },
            timeout: 15000,
          },
        ),
      );
      if (response.data?.error || !response.data?.access_token) {
        throw new ZaloGraphApiException(
          response.data?.error,
          'Zalo did not return an access token',
        );
      }
      return response.data;
    } catch (error) {
      throw this.toGraphException(error);
    }
  }

  private toGraphException(error: unknown): ZaloGraphApiException {
    if (error instanceof ZaloGraphApiException) return error;
    const axiosError = error as AxiosError<{
      error?: number;
      message?: string;
      error_name?: string;
      error_reason?: string;
    }>;
    const data = axiosError.response?.data;
    return new ZaloGraphApiException(
      data?.error,
      data?.error_reason ??
        data?.message ??
        axiosError.message ??
        'Zalo API request failed',
    );
  }
}
