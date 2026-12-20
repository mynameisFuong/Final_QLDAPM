import { plainToInstance } from 'class-transformer';
import {
  IsBooleanString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
  validateSync,
} from 'class-validator';

enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

class EnvironmentVariables {
  @IsEnum(Environment)
  NODE_ENV: Environment = Environment.Development;

  @IsInt()
  @Min(0)
  @Max(65535)
  PORT: number = 3000;

  @IsString()
  @IsNotEmpty()
  API_PREFIX: string = 'api/v1';

  @IsString()
  @IsNotEmpty()
  @Matches(/^mysql:\/\//, { message: 'DATABASE_URL must use MySQL' })
  DATABASE_URL: string;

  @IsString()
  @IsNotEmpty()
  JWT_SECRET: string;

  @IsString()
  @IsNotEmpty()
  JWT_EXPIRES_IN: string = '1h';

  @IsInt()
  @Min(1)
  REFRESH_TOKEN_EXPIRES_IN_DAYS: number = 7;

  @IsString()
  @IsNotEmpty()
  FB_APP_ID: string;

  @IsString()
  @IsNotEmpty()
  FB_APP_SECRET: string;

  @IsString()
  @IsNotEmpty()
  FB_GRAPH_API_VERSION: string = 'v26.0';

  @IsInt()
  @Min(1)
  FB_TOKEN_EXPIRY_WARNING_DAYS: number = 7;

  @IsString()
  @IsNotEmpty()
  ADMIN_COOKIE_SECRET: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_CLIENT_KEY?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_CLIENT_SECRET?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: false })
  TIKTOK_REDIRECT_URI?: string;

  @IsOptional()
  @IsBooleanString()
  TIKTOK_SYNC_ENABLED?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_SYNC_CRON?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_CRON_TIMEZONE?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  TIKTOK_SYNC_MAX_PAGES?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_BUSINESS_APP_ID?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_BUSINESS_SECRET?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: false })
  TIKTOK_BUSINESS_AUTHORIZATION_URL?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: false })
  TIKTOK_BUSINESS_REDIRECT_URI?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  TIKTOK_BUSINESS_MAX_PAGES?: number;

  @IsOptional()
  @IsBooleanString()
  TIKTOK_PUBLIC_COMMENTS_ENABLED?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_PUBLIC_COMMENTS_PYTHON?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_PUBLIC_COMMENTS_SCRIPT?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_PUBLIC_COMMENTS_BROWSER?: string;

  @IsOptional()
  @IsBooleanString()
  TIKTOK_PUBLIC_COMMENTS_HEADLESS?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  TIKTOK_PUBLIC_COMMENTS_MAX_COMMENTS?: number;

  @IsOptional()
  @IsInt()
  @Min(10_000)
  @Max(600_000)
  TIKTOK_PUBLIC_COMMENTS_TIMEOUT_MS?: number;

  @IsOptional()
  @IsString()
  TIKTOK_MS_TOKEN?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
    require_tld: false,
  })
  TIKTOK_SESSION_WORKER_URL?: string;

  @IsOptional()
  @ValidateIf((_, value) => value !== '')
  @IsString()
  @Length(16, 512)
  TIKTOK_SESSION_WORKER_API_KEY?: string;

  @IsOptional()
  @IsInt()
  @Min(1_000)
  @Max(60_000)
  TIKTOK_SESSION_WORKER_TIMEOUT_MS?: number;

  @IsOptional()
  @IsInt()
  @Min(1_000)
  @Max(3_600_000)
  TIKTOK_SESSION_WORKER_CACHE_TTL_MS?: number;

  @IsOptional()
  @IsString()
  TIKTOK_PUBLIC_COMMENTS_PROXY?: string;

  @IsOptional()
  @IsString()
  TIKTOK_PUBLIC_COMMENTS_BROWSER_PATH?: string;

  @IsOptional()
  @IsBooleanString()
  TIKTOK_PUBLIC_CHANNELS_ENABLED?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  TIKTOK_PUBLIC_CHANNELS_SCRIPT?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  TIKTOK_PUBLIC_CHANNELS_MAX_VIDEOS?: number;

  @IsOptional()
  @IsInt()
  @Min(10_000)
  @Max(600_000)
  TIKTOK_PUBLIC_CHANNELS_TIMEOUT_MS?: number;

  // --- Page Insights ------------------------------------------------------
  // Everything here has a working default; see config/configuration.ts.
  @IsOptional()
  @IsBooleanString()
  FB_INSIGHTS_ENABLED?: string;

  @IsOptional()
  @IsBooleanString()
  FB_INSIGHTS_ADS_ENABLED?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  FB_INSIGHTS_SYNC_CRON?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  FB_INSIGHTS_ADS_CRON?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  FB_INSIGHTS_CRON_TIMEZONE?: string;

  // How far back a brand-new page's one-time full history pull reaches.
  @IsOptional()
  @IsInt()
  @Min(1)
  FB_INSIGHTS_INITIAL_LOOKBACK_DAYS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  FB_INSIGHTS_DAILY_LOOKBACK_DAYS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  FB_INSIGHTS_ADS_LOOKBACK_DAYS?: number;

  // Facebook itself caps a since/until insights window at 90 days.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(90)
  FB_INSIGHTS_MAX_RANGE_DAYS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  FB_INSIGHTS_METRIC_BATCH_SIZE?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  FB_INSIGHTS_UNSUPPORTED_TTL_HOURS?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  FB_INSIGHTS_CONCURRENCY?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  FB_INSIGHTS_POSTS_PER_SYNC?: number;

  @IsOptional()
  @IsIn(['reach', 'impressions', 'followers'])
  FB_INSIGHTS_ER_BASIS?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1)
  FB_INSIGHTS_END_TIME_SHIFT_DAYS?: number;

  // JSON object, validated when the registry parses it.
  @IsOptional()
  @IsString()
  FB_INSIGHTS_METRIC_OVERRIDES?: string;

  @IsOptional()
  @IsString()
  FB_INSIGHTS_ADS_ACTION_TYPES?: string;

  // --- Inbox sync cron ------------------------------------------------------
  @IsOptional()
  @IsBooleanString()
  FB_INBOX_SYNC_ENABLED?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  FB_INBOX_SYNC_CRON?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  FB_INBOX_CRON_TIMEZONE?: string;

  @IsUrl(
    { require_tld: false },
    { message: 'FB_REDIRECT_URI must be a valid URL' },
  )
  FB_REDIRECT_URI: string;

  // /me/accounts is paginated (25 per response by default), so this caps how
  // many pages the sync walks, not the per-request page size.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5000)
  FB_PAGES_SYNC_LIMIT?: number;

  // Shared secret for the Messenger webhook subscribe handshake. Optional:
  // the webhook endpoint simply refuses verification until this is set.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  FB_WEBHOOK_VERIFY_TOKEN?: string;

  @IsString()
  @IsNotEmpty()
  CORS_ALLOWED_ORIGINS: string;

  @IsUrl({ require_tld: false })
  FB_OAUTH_RESULT_REDIRECT_URI: string;

  @IsString()
  @IsNotEmpty()
  FB_OAUTH_SCOPES: string =
    'public_profile,pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging,pages_manage_metadata';

  @IsInt()
  @Min(60)
  @Max(3600)
  FB_OAUTH_STATE_TTL_SECONDS: number = 600;

  @IsIn(['true', 'false'])
  FB_LEGACY_TOKEN_FALLBACK_ENABLED: string = 'false';

  @IsIn(['true', 'false'])
  ZALO_PERSONAL_CONNECTOR_ENABLED: string = 'false';

  /// Each live nick holds its own websocket and Zalo login slot, so this is a
  /// resource budget rather than a product limit.
  @IsInt()
  @Min(1)
  ZALO_PERSONAL_MAX_ACCOUNTS: number = 6;

  @IsIn(['true', 'false'])
  ZALO_BULK_WORKER_ENABLED: string = 'true';

  // --- Zalo Social API OAuth (official, v4/PKCE) -----------------------------
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  ZALO_APP_ID?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  ZALO_APP_SECRET?: string;

  @IsOptional()
  @IsUrl(
    { require_tld: false },
    { message: 'ZALO_REDIRECT_URI must be a valid URL' },
  )
  ZALO_REDIRECT_URI?: string;

  @IsOptional()
  @IsUrl(
    { require_tld: false },
    { message: 'ZALO_OAUTH_RESULT_REDIRECT_URI must be a valid URL' },
  )
  ZALO_OAUTH_RESULT_REDIRECT_URI?: string;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(3600)
  ZALO_OAUTH_STATE_TTL_SECONDS: number = 1800;

  // AES-256 key: exactly 64 hex chars (32 bytes). Generate with:
  // node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  @IsString()
  @Length(64, 64)
  @Matches(/^[0-9a-fA-F]+$/, {
    message:
      'TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes)',
  })
  TOKEN_ENCRYPTION_KEY: string;

  // Powers the "Gợi ý AI" post-suggestion feature only — left unset, that
  // feature just returns a clear "not configured" error.
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENAI_API_KEY?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  OPENAI_MODEL?: string;

  @IsOptional()
  @IsString()
  SMTP_HOST?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  SMTP_PORT: number = 587;

  @IsOptional()
  @IsBooleanString()
  SMTP_SECURE?: string;

  @IsOptional()
  @IsString()
  SMTP_USER?: string;

  @IsOptional()
  @IsString()
  SMTP_PASS?: string;

  @IsOptional()
  @IsString()
  MAIL_FROM?: string;

  @IsOptional()
  @IsString()
  OTP_SECRET?: string;
}

export function validate(config: Record<string, unknown>) {
  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    {
      ...config,
      FB_OAUTH_RESULT_REDIRECT_URI:
        config.FB_OAUTH_RESULT_REDIRECT_URI ?? config.FB_OAUTH_SUCCESS_REDIRECT,
    },
    {
      enableImplicitConversion: true,
    },
  );
  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    throw new Error(
      `Invalid environment configuration: ${errors.map((error) => error.property).join(', ')}`,
    );
  }
  for (const name of [
    'FB_REDIRECT_URI',
    'FB_OAUTH_RESULT_REDIRECT_URI',
  ] as const) {
    const url = new URL(validatedConfig[name]);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    ) {
      throw new Error(
        `Invalid environment configuration: ${name} must be an HTTPS URL (local HTTP allowed) without credentials, query or fragment`,
      );
    }
  }
  for (const name of [
    'ZALO_REDIRECT_URI',
    'ZALO_OAUTH_RESULT_REDIRECT_URI',
  ] as const) {
    const value = validatedConfig[name] as string | undefined;
    if (!value) continue;
    const url = new URL(value);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) ||
      url.username ||
      url.password ||
      url.hash ||
      url.search
    ) {
      throw new Error(
        `Invalid environment configuration: ${name} must be an HTTPS URL (local HTTP allowed) without credentials, query or fragment`,
      );
    }
  }
  for (const value of validatedConfig.CORS_ALLOWED_ORIGINS.split(',')) {
    let origin: URL;
    try {
      origin = new URL(value.trim());
    } catch {
      throw new Error('Invalid CORS_ALLOWED_ORIGINS');
    }
    if (
      !['http:', 'https:'].includes(origin.protocol) ||
      origin.origin !== value.trim()
    )
      throw new Error('Invalid CORS_ALLOWED_ORIGINS');
  }
  return validatedConfig;
}
