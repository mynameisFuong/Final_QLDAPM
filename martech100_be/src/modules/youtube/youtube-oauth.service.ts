import { createHash, randomBytes } from 'node:crypto';
import { Prisma } from '@prisma/client';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TokenEncryptionService } from '../../common/crypto/token-encryption.service';
import { I18nContext } from 'nestjs-i18n';
import { YouTubeChannelConnectedWebhookEvent } from '../webhook-apps/events/youtube-channel-connected.webhook-event';
import { YouTubeChannelDisconnectedWebhookEvent } from '../webhook-apps/events/youtube-channel-disconnected.webhook-event';

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.force-ssl',
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
];
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');

type GoogleChannel = {
  id: string;
  snippet?: {
    title?: string;
    description?: string;
    customUrl?: string;
    thumbnails?: Record<string, { url?: string }>;
  };
  contentDetails?: { relatedPlaylists?: { uploads?: string } };
  statistics?: {
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    viewCount?: string;
    videoCount?: string;
  };
};

@Injectable()
export class YouTubeOAuthService {
  private readonly logger = new Logger(YouTubeOAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: TokenEncryptionService,
    private readonly channelConnectedWebhook: YouTubeChannelConnectedWebhookEvent,
    private readonly channelDisconnectedWebhook: YouTubeChannelDisconnectedWebhookEvent,
  ) {}

  private settings() {
    const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
    const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim();
    if (!clientId || !clientSecret || !redirectUri) {
      throw new ServiceUnavailableException(
        'Chưa điền GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET và GOOGLE_REDIRECT_URI trong backend .env.',
      );
    }
    let callback: URL;
    try {
      callback = new URL(redirectUri);
    } catch {
      throw new ServiceUnavailableException(
        'GOOGLE_REDIRECT_URI phải là URL callback hợp lệ.',
      );
    }
    const isLocalCallback = callback.origin === 'http://localhost:4000';
    if (
      (callback.protocol !== 'https:' && !isLocalCallback) ||
      callback.pathname !== '/api/v1/youtube/oauth/callback' ||
      callback.username ||
      callback.password ||
      callback.search ||
      callback.hash
    ) {
      throw new ServiceUnavailableException(
        'GOOGLE_REDIRECT_URI phải là callback HTTPS của backend (hoặc localhost:4000 để chạy local) và khớp URI đã đăng ký với Google.',
      );
    }
    return { clientId, clientSecret, redirectUri };
  }

  getStatus() {
    return {
      configured: Boolean(
        process.env.GOOGLE_CLIENT_ID?.trim() &&
        process.env.GOOGLE_CLIENT_SECRET?.trim() &&
        process.env.GOOGLE_REDIRECT_URI?.trim(),
      ),
    };
  }

  async listConnections(userId: string, rawPage?: string) {
    const page = Number(rawPage ?? '1');
    if (!Number.isSafeInteger(page) || page < 1 || page > 1000000) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidPage'),
      );
    }
    const where = { userId, revokedAt: null };
    const [connections, total] = await Promise.all([
      this.prisma.youTubeConnection.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * 20,
        take: 20,
        select: {
          channelId: true,
          createdAt: true,
          channel: {
            select: {
              title: true,
              thumbnailUrl: true,
              handle: true,
              subscriberCount: true,
            },
          },
        },
      }),
      this.prisma.youTubeConnection.count({ where }),
    ]);
    return {
      connections: connections.map((connection) => ({
        channelId: connection.channelId,
        title: connection.channel.title,
        thumbnail: connection.channel.thumbnailUrl,
        handle: connection.channel.handle,
        subscribers: connection.channel.subscriberCount?.toString() ?? null,
        connectedAt: connection.createdAt.toISOString(),
      })),
      page,
      total,
      hasMore: page * 20 < total,
    };
  }

  async disconnectChannel(userId: string, channelId: string) {
    const deleted = await this.prisma.youTubeConnection.deleteMany({
      where: { userId, channelId, revokedAt: null },
    });
    if (deleted.count === 0) {
      throw new NotFoundException(
        I18nContext.current()!.t('youtube.connectionNotFound'),
      );
    }
    try {
      await this.channelDisconnectedWebhook.emit(userId, { channelId });
    } catch (error) {
      this.logger.warn(`YouTube disconnect webhook failed for ${channelId}: ${String(error)}`);
    }
    return { disconnected: true, channelId };
  }

  async deleteChannelData(userId: string, channelId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        const ownConnection = await tx.youTubeConnection.findFirst({
          where: { userId, channelId, revokedAt: null },
          select: { id: true },
        });
        if (!ownConnection) {
          throw new NotFoundException(
            I18nContext.current()!.t('youtube.connectionNotFound'),
          );
        }
        const otherConnections = await tx.youTubeConnection.count({
          where: { channelId, userId: { not: userId } },
        });
        if (otherConnections > 0) {
          throw new ConflictException(
            I18nContext.current()!.t('youtube.channelSharedCannotDelete'),
          );
        }
        // Videos, daily analytics and this user's connection cascade from the channel.
        await tx.youTubeChannel.delete({ where: { id: channelId } });
        return { deleted: true, channelId };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async accessTokenForChannel(userId: string, channelId: string) {
    const connection = await this.prisma.youTubeConnection.findUnique({
      where: { userId_channelId: { userId, channelId } },
      select: { refreshTokenEncrypted: true, revokedAt: true },
    });
    if (!connection || connection.revokedAt) return null;
    const { clientId, clientSecret } = this.settings();
    let response: Response;
    try {
      response = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: this.encryption.decrypt(
            connection.refreshTokenEncrypted,
          ),
          grant_type: 'refresh_token',
        }),
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BadGatewayException(
        'Không kết nối được Google OAuth để tải video.',
      );
    }
    const data = (await response.json()) as {
      access_token?: string;
      error?: string;
    };
    if (!response.ok || !data.access_token) {
      throw new BadGatewayException(
        data.error === 'invalid_grant'
          ? 'Quyền kết nối YouTube đã hết hạn hoặc bị thu hồi. Hãy kết nối lại.'
          : 'Không làm mới được quyền kết nối YouTube.',
      );
    }
    return data.access_token;
  }

  async createAuthorizationUrl(userId: string) {
    const { clientId, redirectUri } = this.settings();
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user)
      throw new UnauthorizedException(
        I18nContext.current()!.t('youtube.invalidSession'),
      );

    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(48).toString('base64url');
    await this.prisma.youTubeOAuthState.deleteMany({
      where: { userId, expiresAt: { lt: new Date() } },
    });
    await this.prisma.youTubeOAuthState.create({
      data: {
        stateHash: hash(state),
        userId,
        codeVerifierEncrypted: this.encryption.encrypt(verifier),
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', SCOPES.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('state', state);
    url.searchParams.set(
      'code_challenge',
      createHash('sha256').update(verifier).digest('base64url'),
    );
    url.searchParams.set('code_challenge_method', 'S256');
    return { url: url.toString() };
  }

  private async consumeState(state: string) {
    if (!state || state.length > 512) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.invalidOauthState'),
      );
    }
    const stateHash = hash(state);
    const row = await this.prisma.youTubeOAuthState.findUnique({
      where: { stateHash },
    });
    if (!row || row.expiresAt <= new Date()) {
      throw new UnauthorizedException(
        I18nContext.current()!.t('youtube.connectionRequestExpired'),
      );
    }
    const deleted = await this.prisma.youTubeOAuthState.deleteMany({
      where: { id: row.id, stateHash, expiresAt: { gt: new Date() } },
    });
    if (deleted.count !== 1) {
      throw new UnauthorizedException(
        I18nContext.current()!.t('youtube.connectionRequestAlreadyUsed'),
      );
    }
    return row;
  }

  async handleDenied(state: string) {
    await this.consumeState(state);
  }

  async handleCallback(code: string, state: string) {
    if (!code || code.length > 2048) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.googleNoValidAuthCode'),
      );
    }
    const row = await this.consumeState(state);
    const { clientId, clientSecret, redirectUri } = this.settings();
    const form = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: this.encryption.decrypt(row.codeVerifierEncrypted),
    });
    let tokenResponse: Response;
    try {
      tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BadGatewayException('Không kết nối được Google OAuth.');
    }
    const token = (await tokenResponse.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!tokenResponse.ok || !token.access_token || !token.refresh_token) {
      throw new BadGatewayException(
        'Google không cấp refresh token; hãy thử kết nối lại và chấp thuận quyền.',
      );
    }
    const granted = new Set((token.scope ?? '').split(' '));
    if (!SCOPES.every((scope) => granted.has(scope))) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.insufficientAdminScope'),
      );
    }

    let channelsResponse: Response;
    try {
      const url = new URL('https://www.googleapis.com/youtube/v3/channels');
      url.searchParams.set('part', 'snippet,statistics,contentDetails');
      url.searchParams.set('mine', 'true');
      url.searchParams.set('maxResults', '50');
      channelsResponse = await fetch(url, {
        headers: { Authorization: `Bearer ${token.access_token}` },
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new BadGatewayException('Không xác minh được kênh YouTube.');
    }
    const channelsPayload = (await channelsResponse.json()) as {
      items?: GoogleChannel[];
      nextPageToken?: string;
    };
    if (!channelsResponse.ok || channelsPayload.nextPageToken) {
      throw new BadGatewayException('Không xác minh đầy đủ danh sách kênh.');
    }
    const channels = channelsPayload.items ?? [];
    if (channels.length === 0) {
      throw new BadRequestException(
        I18nContext.current()!.t('youtube.googleAccountNoChannelGranted'),
      );
    }

    const encrypted = this.encryption.encrypt(token.refresh_token);
    const expiresAt = token.expires_in
      ? new Date(Date.now() + token.expires_in * 1000)
      : null;
    for (const channel of channels) {
      const data = {
        title: channel.snippet?.title ?? channel.id,
        description: channel.snippet?.description ?? null,
        handle: channel.snippet?.customUrl ?? null,
        thumbnailUrl:
          channel.snippet?.thumbnails?.high?.url ??
          channel.snippet?.thumbnails?.default?.url ??
          null,
        uploadsPlaylistId:
          channel.contentDetails?.relatedPlaylists?.uploads ?? null,
        subscriberCount:
          !channel.statistics?.hiddenSubscriberCount &&
          channel.statistics?.subscriberCount
            ? BigInt(channel.statistics.subscriberCount)
            : null,
        viewCount: channel.statistics?.viewCount
          ? BigInt(channel.statistics.viewCount)
          : null,
        videoCount: channel.statistics?.videoCount
          ? BigInt(channel.statistics.videoCount)
          : null,
      };
      await this.prisma.$transaction(async (tx) => {
        await tx.youTubeChannel.upsert({
          where: { id: channel.id },
          create: { id: channel.id, ...data },
          update: data,
        });
        await tx.youTubeConnection.upsert({
          where: {
            userId_channelId: { userId: row.userId, channelId: channel.id },
          },
          create: {
            userId: row.userId,
            channelId: channel.id,
            refreshTokenEncrypted: encrypted,
            scopes: token.scope ?? SCOPES.join(' '),
            expiresAt,
          },
          update: {
            refreshTokenEncrypted: encrypted,
            scopes: token.scope ?? SCOPES.join(' '),
            expiresAt,
            revokedAt: null,
          },
        });
      });
      try {
        await this.channelConnectedWebhook.emit(row.userId, {
          channelId: channel.id,
          title: data.title,
        });
      } catch (error) {
        this.logger.warn(`YouTube connect webhook failed for ${channel.id}: ${String(error)}`);
      }
    }
    return channels.map((channel) => channel.id);
  }

  resultUrl(result: 'connected' | 'error', code?: string) {
    const url = new URL(
      process.env.YOUTUBE_OAUTH_RESULT_REDIRECT_URI ??
        'http://localhost:3000/youtube',
    );
    url.searchParams.set('youtube', result);
    if (code) url.searchParams.set('error', code);
    return url.toString();
  }
}
