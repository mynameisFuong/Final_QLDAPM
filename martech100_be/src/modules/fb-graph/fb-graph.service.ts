import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import {
  FacebookGraphApiException,
  FacebookInvalidMetricException,
  FacebookRateLimitException,
  FacebookTokenInvalidException,
} from './fb-graph.exceptions';
import {
  FbAd,
  FbAdAccount,
  FbAdInsightRow,
  FbInsightEntry,
  FbPagePost,
  FbPageVideo,
  FbPagedResponse,
} from '../insights/insights.types';

export interface FbExchangeTokenResult {
  access_token: string;
  token_type: string;
  expires_in?: number;
}

export interface FbDebugTokenResult {
  data: {
    app_id: string;
    type: string;
    application: string;
    data_access_expires_at: number;
    expires_at: number;
    is_valid: boolean;
    scopes: string[];
    user_id?: string;
  };
}

export interface FbPageAccount {
  id: string;
  name: string;
  access_token?: string;
  category?: string;
  picture?: { data?: { url?: string } };
}

export interface FbProfile {
  id: string;
  name?: string;
  email?: string;
  picture?: { data?: { url?: string } };
}

export interface FbConversationParticipant {
  id?: string;
  name?: string;
  email?: string;
}

export interface FbConversationMessage {
  id: string;
  message?: string;
  created_time?: string;
  from?: FbConversationParticipant;
}

export interface FbConversationThread {
  id: string;
  updated_time?: string;
  link?: string;
  unread_count?: number;
  participants?: { data: FbConversationParticipant[] };
  messages?: { data: FbConversationMessage[] };
}

export interface FbSendMessageResult {
  recipient_id?: string;
  message_id?: string;
}

export interface FbPagePostResult {
  id: string;
}

export interface FbPagePhotoResult {
  id: string;
  post_id?: string;
}

export interface FbPageVideoResult {
  id: string;
}

interface GraphErrorBody {
  error?: {
    message: string;
    type: string;
    code: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

/**
 * Thin wrapper around the Facebook Graph API. Every call that carries a
 * `userId` will, on a code-190 (invalid/expired token) response, flag the
 * user's stored token as invalid so callers know a reconnect is required.
 */
@Injectable()
export class FbGraphService {
  private readonly logger = new Logger(FbGraphService.name);
  private readonly baseUrl: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    const version = this.configService.get<string>('facebook.graphApiVersion');
    this.baseUrl = `https://graph.facebook.com/${version}`;
  }

  /** Step 2 of the OAuth redirect flow: exchange the `code` for a (short-lived) user access token. */
  async exchangeCodeForToken(
    code: string,
    redirectUri: string,
    appId: string,
    appSecret: string,
  ): Promise<FbExchangeTokenResult> {
    return this.request<FbExchangeTokenResult>('/oauth/access_token', {
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: redirectUri,
      code,
    });
  }

  async exchangeForLongLivedToken(
    shortLivedToken: string,
    appId: string,
    appSecret: string,
  ): Promise<FbExchangeTokenResult> {
    return this.request<FbExchangeTokenResult>('/oauth/access_token', {
      grant_type: 'fb_exchange_token',
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: shortLivedToken,
    });
  }

  async getProfile(accessToken: string, userId?: string): Promise<FbProfile> {
    return this.request<FbProfile>(
      '/me',
      {
        fields: 'id,name,email,picture.type(large){url}',
        access_token: accessToken,
      },
      userId,
    );
  }

  /**
   * Current follower count, read straight off the Page node.
   *
   * Facebook retired the `page_fans`/`page_follows` Page Insights metrics
   * that `totalFollowers` used to be synced from; `followers_count` (with
   * `fan_count` as a fallback for older API versions) is the field that
   * replaced them. This has no history — it is only ever "right now".
   */
  async getPageFollowersCount(
    pageId: string,
    accessToken: string,
    userId?: string,
  ): Promise<number | null> {
    const response = await this.request<{
      followers_count?: number;
      fan_count?: number;
    }>(
      `/${encodeURIComponent(pageId)}`,
      { fields: 'followers_count,fan_count', access_token: accessToken },
      userId,
    );
    const value = response.followers_count ?? response.fan_count;
    return typeof value === 'number' ? value : null;
  }

  async debugToken(
    inputToken: string,
    appAccessToken: string,
    userId?: string,
  ): Promise<FbDebugTokenResult> {
    return this.request<FbDebugTokenResult>(
      '/debug_token',
      { input_token: inputToken, access_token: appAccessToken },
      userId,
    );
  }

  /**
   * Every page the user manages.
   *
   * `/me/accounts` is paginated and defaults to 25 per response, so a single
   * request silently truncated anyone managing more than that — their extra
   * pages were never stored and looked like "no token". This follows
   * `paging.next` up to `limit`.
   */
  async getManagedPages(
    userAccessToken: string,
    limit = 500,
    userId?: string,
  ): Promise<{ data: FbPageAccount[] }> {
    const data = await this.requestAll<FbPageAccount>(
      '/me/accounts',
      {
        access_token: userAccessToken,
        fields: 'id,name,access_token,category,picture',
        limit: '100',
      },
      limit,
      userId,
    );
    return { data };
  }

  // -----------------------------------------------------------------------
  // Insights
  // -----------------------------------------------------------------------

  /**
   * Reads the `insights` edge of a Page.
   *
   * `since`/`until` are Unix seconds. Facebook only serves 90 days per call,
   * so callers split longer ranges (see InsightsRange.splitRange).
   */
  async getPageInsights(
    pageId: string,
    accessToken: string,
    options: {
      metrics: string[];
      period: string;
      since?: number;
      until?: number;
    },
    userId?: string,
  ): Promise<FbInsightEntry[]> {
    const params: Record<string, string> = {
      access_token: accessToken,
      metric: options.metrics.join(','),
      period: options.period,
    };
    if (options.since !== undefined) {
      params.since = String(options.since);
    }
    if (options.until !== undefined) {
      params.until = String(options.until);
    }

    const response = await this.request<FbPagedResponse<FbInsightEntry>>(
      `/${pageId}/insights`,
      params,
      userId,
    );
    return response.data ?? [];
  }

  /**
   * Reads the `insights` edge of a single object (post or video). These take
   * no `period` — each metric returns one lifetime datapoint.
   */
  async getObjectInsights(
    objectId: string,
    accessToken: string,
    metrics: string[],
    userId?: string,
  ): Promise<FbInsightEntry[]> {
    const response = await this.request<FbPagedResponse<FbInsightEntry>>(
      `/${objectId}/insights`,
      { access_token: accessToken, metric: metrics.join(',') },
      userId,
    );
    return response.data ?? [];
  }

  private static readonly POST_FIELDS =
    'id,message,created_time,permalink_url,status_type,' +
    'attachments{media_type,type,url,media,' +
    'subattachments{media_type,url,media}},shares,' +
    'comments.summary(true).limit(0),reactions.summary(true).limit(0)';

  /**
   * Reads a single post back right after creating it, so the caller can
   * learn the hosted photo/video links Facebook assigned (the create
   * endpoints themselves don't return those).
   */
  async getPost(
    postId: string,
    accessToken: string,
    userId?: string,
  ): Promise<FbPagePost> {
    return this.request<FbPagePost>(
      `/${encodeURIComponent(postId)}`,
      { access_token: accessToken, fields: FbGraphService.POST_FIELDS },
      userId,
    );
  }

  /** Published posts of a page, newest first, bounded by `since`/`until`. */
  async getPagePosts(
    pageId: string,
    accessToken: string,
    options: { since?: number; until?: number; limit: number },
    userId?: string,
  ): Promise<FbPagePost[]> {
    const params: Record<string, string> = {
      access_token: accessToken,
      fields: FbGraphService.POST_FIELDS,
      limit: '50',
    };
    if (options.since !== undefined) {
      params.since = String(options.since);
    }
    if (options.until !== undefined) {
      params.until = String(options.until);
    }

    return this.requestAll<FbPagePost>(
      `/${pageId}/published_posts`,
      params,
      options.limit,
      userId,
    );
  }

  /** Videos uploaded to the page, for the retention numbers. */
  async getPageVideos(
    pageId: string,
    accessToken: string,
    options: { since?: number; until?: number; limit: number },
    userId?: string,
  ): Promise<FbPageVideo[]> {
    const params: Record<string, string> = {
      access_token: accessToken,
      fields: 'id,title,description,created_time,length,permalink_url,post_id',
      limit: '25',
    };
    if (options.since !== undefined) {
      params.since = String(options.since);
    }
    if (options.until !== undefined) {
      params.until = String(options.until);
    }

    return this.requestAll<FbPageVideo>(
      `/${pageId}/videos`,
      params,
      options.limit,
      userId,
    );
  }

  /**
   * Counts conversations whose last message falls inside the window.
   *
   * Used as the inbox KPI's source of truth: the `page_messages_*` insight
   * metrics are the least stable part of the API, while the conversations
   * edge is a plain object listing.
   */
  async getConversations(
    pageId: string,
    accessToken: string,
    options: { since?: number; until?: number; limit: number },
    userId?: string,
  ): Promise<
    Array<{ id: string; updated_time: string; message_count?: number }>
  > {
    const params: Record<string, string> = {
      access_token: accessToken,
      fields: 'id,updated_time,message_count',
      limit: '100',
    };
    if (options.since !== undefined) {
      params.since = String(options.since);
    }
    if (options.until !== undefined) {
      params.until = String(options.until);
    }

    return this.requestAll(
      `/${pageId}/conversations`,
      params,
      options.limit,
      userId,
    );
  }

  /**
   * Full conversation threads — participants and their latest messages —
   * the richer sibling of `getConversations()` (which only reads a count for
   * the insights KPI). This is what the inbox sync persists.
   */
  async getConversationsWithMessages(
    pageId: string,
    accessToken: string,
    limit: number,
    userId?: string,
  ): Promise<FbConversationThread[]> {
    return this.requestAll<FbConversationThread>(
      `/${pageId}/conversations`,
      {
        access_token: accessToken,
        platform: 'messenger',
        fields:
          'id,updated_time,link,unread_count,participants,' +
          'messages.limit(50){id,message,created_time,from}',
        limit: '25',
      },
      limit,
      userId,
    );
  }

  /**
   * One conversation thread by Facebook's own id, with its recent messages —
   * the targeted counterpart to `getConversationsWithMessages` (which walks
   * every thread on the Page). Used to refresh a single stale thread (one
   * nobody has replied to in 24h+, so our own copy may be behind) without
   * re-pulling every other conversation on the Page.
   */
  async getConversationById(
    conversationId: string,
    accessToken: string,
    messageLimit: number,
    userId?: string,
  ): Promise<FbConversationThread> {
    return this.request<FbConversationThread>(
      `/${conversationId}`,
      {
        access_token: accessToken,
        fields:
          'id,updated_time,link,unread_count,participants,' +
          `messages.limit(${messageLimit}){id,message,created_time,from}`,
      },
      userId,
    );
  }

  async createPagePost(
    facebookPageId: string,
    message: string,
    pageAccessToken: string,
    userId?: string,
  ): Promise<FbPagePostResult> {
    const path = `/${encodeURIComponent(facebookPageId)}/feed`;
    try {
      const response = await firstValueFrom(
        this.httpService.post<FbPagePostResult>(
          `${this.baseUrl}${path}`,
          {
            message,
            access_token: pageAccessToken,
          },
          { timeout: 15000 },
        ),
      );
      return response.data;
    } catch (error) {
      throw await this.handleGraphError(error, userId, path, [pageAccessToken]);
    }
  }

  /**
   * Publishes an image straight to the Page's timeline. Posting the binary
   * via `source` (rather than `url`) avoids having to host the file
   * ourselves just so Facebook can fetch it. `published: true` makes this
   * create the feed post directly — no separate `/feed` call needed.
   */
  async createPagePhoto(
    facebookPageId: string,
    pageAccessToken: string,
    file: { buffer: Buffer; filename: string; contentType: string },
    caption?: string,
    userId?: string,
  ): Promise<FbPagePhotoResult> {
    const path = `/${encodeURIComponent(facebookPageId)}/photos`;
    const form = new FormData();
    form.append(
      'source',
      new Blob([new Uint8Array(file.buffer)], { type: file.contentType }),
      file.filename,
    );
    if (caption) form.append('caption', caption);
    form.append('published', 'true');

    try {
      const response = await firstValueFrom(
        this.httpService.post<FbPagePhotoResult>(
          `${this.baseUrl}${path}`,
          form,
          { params: { access_token: pageAccessToken }, timeout: 60000 },
        ),
      );
      return response.data;
    } catch (error) {
      throw await this.handleGraphError(error, userId, path, [pageAccessToken]);
    }
  }

  /**
   * Publishes a video straight to the Page's timeline. Same binary-upload
   * rationale as `createPagePhoto`; videos get a longer timeout since Meta
   * takes noticeably longer to accept and start transcoding larger files.
   */
  async createPageVideo(
    facebookPageId: string,
    pageAccessToken: string,
    file: { buffer: Buffer; filename: string; contentType: string },
    description?: string,
    userId?: string,
  ): Promise<FbPageVideoResult> {
    const path = `/${encodeURIComponent(facebookPageId)}/videos`;
    const form = new FormData();
    form.append(
      'source',
      new Blob([new Uint8Array(file.buffer)], { type: file.contentType }),
      file.filename,
    );
    if (description) form.append('description', description);

    try {
      const response = await firstValueFrom(
        this.httpService.post<FbPageVideoResult>(
          `${this.baseUrl}${path}`,
          form,
          { params: { access_token: pageAccessToken }, timeout: 180000 },
        ),
      );
      return response.data;
    } catch (error) {
      throw await this.handleGraphError(error, userId, path, [pageAccessToken]);
    }
  }

  /**
   * Subscribes the Page to this app's webhook for the `messages` and
   * `message_echoes` fields. Configuring the callback URL in the App
   * Dashboard only verifies the app-level webhook — each Page separately
   * opts in via this call, or Facebook never pushes it any events.
   *
   * `message_echoes` matters beyond the obvious "see what the Page itself
   * sent": a message sent straight from a Next.js server to the Send API
   * (bypassing this backend entirely, e.g. inbox attachment sends) is never
   * written to our DB by that call — this webhook event is the only way it
   * ever gets persisted, in `InboxSyncService.handleIncomingMessage`'s
   * `isEcho` branch.
   * https://developers.facebook.com/docs/messenger-platform/webhooks#page-subscription
   */
  async subscribePageWebhook(
    pageId: string,
    pageAccessToken: string,
    userId?: string,
  ): Promise<void> {
    await this.requestPost(
      `/${pageId}/subscribed_apps`,
      { subscribed_fields: 'messages,message_echoes' },
      pageAccessToken,
      userId,
    );
  }

  /** Sends a Messenger reply as the Page. `recipientId` is the customer's PSID. */
  async sendMessage(
    pageAccessToken: string,
    recipientId: string,
    text: string,
    userId?: string,
  ): Promise<FbSendMessageResult> {
    return this.requestPost<FbSendMessageResult>(
      '/me/messages',
      {
        messaging_type: 'RESPONSE',
        recipient: { id: recipientId },
        message: { text },
      },
      pageAccessToken,
      userId,
    );
  }

  /**
   * Sends a file as a Messenger attachment, streamed straight to Facebook as
   * multipart/form-data.
   *
   * Uploading the bytes beats sending a URL: a URL has to be publicly
   * reachable for Facebook to fetch it, which a local or intranet deployment
   * never is, and it would mean hosting customer files ourselves.
   *
   * `kind` is Facebook's attachment type — image, video, audio or file. It
   * decides how Messenger renders the attachment, so a mismatch shows a photo
   * as a download link.
   */
  async sendAttachment(
    pageAccessToken: string,
    recipientId: string,
    file: { buffer: Buffer; filename: string; contentType: string },
    kind: 'image' | 'video' | 'audio' | 'file',
    userId?: string,
  ): Promise<FbSendMessageResult> {
    const form = new FormData();
    form.append('messaging_type', 'RESPONSE');
    form.append('recipient', JSON.stringify({ id: recipientId }));
    form.append(
      'message',
      JSON.stringify({
        attachment: { type: kind, payload: { is_reusable: false } },
      }),
    );
    form.append(
      'filedata',
      new Blob([new Uint8Array(file.buffer)], { type: file.contentType }),
      file.filename,
    );

    try {
      const response = await firstValueFrom(
        this.httpService.post<FbSendMessageResult>(
          `${this.baseUrl}/me/messages`,
          form,
          { params: { access_token: pageAccessToken } },
        ),
      );
      return response.data;
    } catch (error) {
      throw await this.handleGraphError(error, userId, '/me/messages', [
        pageAccessToken,
      ]);
    }
  }

  // -----------------------------------------------------------------------
  // Ads (optional — requires the `ads_read` permission)
  // -----------------------------------------------------------------------

  async getAdAccounts(
    userAccessToken: string,
    userId?: string,
  ): Promise<FbAdAccount[]> {
    return this.requestAll<FbAdAccount>(
      '/me/adaccounts',
      {
        access_token: userAccessToken,
        fields: 'id,account_id,name,currency,account_status',
        limit: '50',
      },
      200,
      userId,
    );
  }

  /** Daily, ad-level insights for one ad account. */
  async getAdInsights(
    adAccountId: string,
    accessToken: string,
    options: { since: string; until: string; limit: number },
    userId?: string,
  ): Promise<FbAdInsightRow[]> {
    return this.requestAll<FbAdInsightRow>(
      `/act_${adAccountId}/insights`,
      {
        access_token: accessToken,
        level: 'ad',
        time_increment: '1',
        time_range: JSON.stringify({
          since: options.since,
          until: options.until,
        }),
        fields:
          'ad_id,date_start,date_stop,spend,impressions,reach,clicks,' +
          'account_currency,actions,cost_per_action_type',
        limit: '100',
      },
      options.limit,
      userId,
    );
  }

  /**
   * ad id -> the page it promotes, so account-level spend can be attributed
   * to a page (the Marketing API has no page breakdown).
   */
  async getAdsPageMap(
    adAccountId: string,
    accessToken: string,
    limit: number,
    userId?: string,
  ): Promise<Map<string, string>> {
    const ads = await this.requestAll<FbAd>(
      `/act_${adAccountId}/ads`,
      {
        access_token: accessToken,
        fields:
          'id,promoted_object{page_id},creative{object_story_spec{page_id}}',
        limit: '100',
      },
      limit,
      userId,
    );

    const map = new Map<string, string>();
    for (const ad of ads) {
      const pageId =
        ad.promoted_object?.page_id ?? ad.creative?.object_story_spec?.page_id;
      if (pageId) {
        map.set(ad.id, pageId);
      }
    }
    return map;
  }

  private async request<T>(
    path: string,
    params: Record<string, string>,
    userId?: string,
  ): Promise<T> {
    try {
      const response = await firstValueFrom(
        this.httpService.get<T>(`${this.baseUrl}${path}`, {
          params,
          timeout: 15000,
        }),
      );
      return response.data;
    } catch (error) {
      const sensitiveValues = [
        params.access_token,
        params.client_secret,
        params.app_secret,
        params.input_token,
        params.code,
        params.fb_exchange_token,
      ].filter((value): value is string => Boolean(value));
      throw await this.handleGraphError(error, userId, path, sensitiveValues);
    }
  }

  private async requestPost<T>(
    path: string,
    body: Record<string, unknown>,
    accessToken: string,
    userId?: string,
  ): Promise<T> {
    try {
      const response = await firstValueFrom(
        this.httpService.post<T>(`${this.baseUrl}${path}`, body, {
          params: { access_token: accessToken },
          timeout: 15000,
        }),
      );
      return response.data;
    } catch (error) {
      throw await this.handleGraphError(error, userId, path, [accessToken]);
    }
  }

  /**
   * Follows `paging.next` until `limit` items are collected or Facebook runs
   * out of pages. `next` already carries the access token and the cursor, so
   * it is fetched as-is.
   */
  private async requestAll<T>(
    path: string,
    params: Record<string, string>,
    limit: number,
    userId?: string,
  ): Promise<T[]> {
    const collected: T[] = [];
    let after: string | undefined;
    const seenCursors = new Set<string>();

    do {
      let body: FbPagedResponse<T>;
      try {
        const response = await firstValueFrom(
          this.httpService.get<FbPagedResponse<T>>(`${this.baseUrl}${path}`, {
            params: { ...params, ...(after ? { after } : {}) },
            timeout: 15000,
          }),
        );
        body = response.data;
      } catch (error) {
        throw await this.handleGraphError(error, userId, path, [
          params.access_token,
        ]);
      }

      collected.push(...(body.data ?? []));
      if (body.paging?.next && !body.paging.cursors?.after) {
        throw new FacebookGraphApiException(
          undefined,
          'Invalid Facebook pagination',
        );
      }
      after = body.paging?.next ? body.paging.cursors?.after : undefined;
      if (after && seenCursors.has(after)) {
        throw new FacebookGraphApiException(
          undefined,
          'Invalid Facebook pagination',
        );
      }
      if (after) seenCursors.add(after);
    } while (after && collected.length < limit);

    return collected.slice(0, limit);
  }

  private async handleGraphError(
    error: unknown,
    userId?: string,
    endpoint = 'unknown',
    sensitiveValues: string[] = [],
  ): Promise<Error> {
    const axiosError = error as AxiosError<GraphErrorBody>;
    const fbError = axiosError.response?.data?.error;

    if (fbError) {
      const sanitizedError = {
        httpStatus: axiosError.response?.status ?? null,
        type: fbError.type,
        code: fbError.code,
        ...(fbError.error_subcode !== undefined
          ? { error_subcode: fbError.error_subcode }
          : {}),
        message: this.sanitizeMetaMessage(fbError.message, sensitiveValues),
        ...(fbError.fbtrace_id ? { fbtrace_id: fbError.fbtrace_id } : {}),
        endpoint,
      };
      this.logger.error(
        `Facebook Graph API error ${JSON.stringify(sanitizedError)}`,
      );
    }

    if (fbError?.code === 190) {
      this.logger.warn(
        `Graph API returned code 190 (invalid/expired token)${
          userId ? ` for user ${userId}` : ''
        }`,
      );
      if (userId) {
        await this.prisma.facebookToken.updateMany({
          where: { userId },
          data: { isValid: false },
        });
      }
      return new FacebookTokenInvalidException();
    }

    // 4 = app-level rate limit, 17 = user-level, 32 = page-level.
    if (fbError && [4, 17, 32].includes(fbError.code)) {
      this.logger.warn(`Graph API rate limit (code ${fbError.code})`);
      return new FacebookRateLimitException();
    }

    // Code 100 with a message about `metric` means one of the requested
    // Page Insights metrics no longer exists — Meta retires them on its own
    // schedule. Surfaced as its own type so the insights sync can drop the
    // offending name and retry instead of losing the whole batch.
    if (fbError?.code === 100 && /metric/i.test(fbError.message)) {
      const indexMatch = /metric\[(\d+)\]/.exec(fbError.message);
      return new FacebookInvalidMetricException(
        fbError.message,
        indexMatch ? Number(indexMatch[1]) : undefined,
      );
    }

    if (fbError) {
      return new FacebookGraphApiException(
        fbError.code,
        'Facebook Graph API request failed',
      );
    }

    this.logger.error(
      `Failed to reach Facebook Graph API ${JSON.stringify({
        httpStatus: axiosError.response?.status ?? null,
        endpoint,
      })}`,
    );
    return new FacebookGraphApiException(
      undefined,
      'Failed to reach Facebook Graph API',
    );
  }

  private sanitizeMetaMessage(
    message: string,
    sensitiveValues: string[],
  ): string {
    let sanitized = message.replace(
      /(access[_ -]?token|app[_ -]?secret)\s*[=:]\s*[^\s&,]+/gi,
      '$1=[REDACTED]',
    );
    for (const value of sensitiveValues.filter((item) => item.length >= 8)) {
      sanitized = sanitized.split(value).join('[REDACTED]');
    }
    return sanitized;
  }
}
