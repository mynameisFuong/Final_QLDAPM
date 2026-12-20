export default () => ({
  nodeEnv: process.env.NODE_ENV,
  port: parseInt(process.env.PORT ?? '3000', 10),
  apiPrefix: process.env.API_PREFIX ?? 'api/v1',
  cors: {
    allowedOrigins: (process.env.CORS_ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim()),
  },
  database: {
    url: process.env.DATABASE_URL,
  },
  jwt: {
    secret: process.env.JWT_SECRET,
    expiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
    refreshTokenExpiresInDays: parseInt(
      process.env.REFRESH_TOKEN_EXPIRES_IN_DAYS ?? '7',
      10,
    ),
  },
  facebook: {
    appId: process.env.FB_APP_ID,
    appSecret: process.env.FB_APP_SECRET,
    graphApiVersion: process.env.FB_GRAPH_API_VERSION ?? 'v26.0',
    tokenExpiryWarningDays: parseInt(
      process.env.FB_TOKEN_EXPIRY_WARNING_DAYS ?? '7',
      10,
    ),
    redirectUri: process.env.FB_REDIRECT_URI,
    // Upper bound on how many managed pages are pulled from /me/accounts.
    // That edge is paginated with a default of 25 per response, so this has
    // to be raised — not just the per-request `limit` — for an account that
    // manages a lot of pages.
    pagesSyncLimit: parseInt(process.env.FB_PAGES_SYNC_LIMIT ?? '500', 10),
    // Optional: if set, GET /facebook/oauth/callback 302-redirects here
    // (?connected=1 or ?connected=0&error=...) instead of returning JSON.
    oauthSuccessRedirect: process.env.FB_OAUTH_SUCCESS_REDIRECT,
    // Shared secret Meta echoes back on GET /webhooks/facebook to prove the
    // subscribe request is really from the App Dashboard's Webhooks config.
    webhookVerifyToken: process.env.FB_WEBHOOK_VERIFY_TOKEN,
    resultRedirectUri:
      process.env.FB_OAUTH_RESULT_REDIRECT_URI ??
      process.env.FB_OAUTH_SUCCESS_REDIRECT,
    oauthScopes: (
      process.env.FB_OAUTH_SCOPES ??
      'public_profile,pages_show_list,pages_read_engagement,pages_manage_posts,pages_messaging,pages_manage_metadata'
    )
      .split(',')
      .map((scope) => scope.trim())
      .filter(Boolean),
    oauthStateTtlSeconds: parseInt(
      process.env.FB_OAUTH_STATE_TTL_SECONDS ?? '600',
      10,
    ),
    legacyTokenFallbackEnabled:
      process.env.FB_LEGACY_TOKEN_FALLBACK_ENABLED === 'true',
    legacyGraphApiToken: process.env.FB_GRAPH_API_TOKEN,
  },
  admin: {
    cookieSecret: process.env.ADMIN_COOKIE_SECRET,
  },
  insights: {
    // Master switch for the whole Page Insights pipeline (cron included).
    enabled: process.env.FB_INSIGHTS_ENABLED !== 'false',
    // Ads numbers (CPC, cost per message) need the `ads_read` permission, so
    // they stay opt-in.
    adsEnabled: process.env.FB_INSIGHTS_ADS_ENABLED === 'true',

    // One cron, once a day: a page either still owes its one-time full
    // history pull ("initial" sync, gated by FacebookPage.initialSyncedAt)
    // or just gets yesterday's data ("daily" sync). This replaces the old
    // three-cadence schedule (an every-3-hours pass plus nightly 7/30-day
    // rescans), which multiplied Graph API calls for no benefit once a page
    // has already been fully synced once.
    syncCron: process.env.FB_INSIGHTS_SYNC_CRON ?? '20 3 * * *',
    adsCron: process.env.FB_INSIGHTS_ADS_CRON ?? '50 4 * * *',
    cronTimezone: process.env.FB_INSIGHTS_CRON_TIMEZONE ?? 'Asia/Ho_Chi_Minh',

    // How far back the ONE-TIME initial sync reaches for a brand-new page.
    initialLookbackDays: parseInt(
      process.env.FB_INSIGHTS_INITIAL_LOOKBACK_DAYS ?? '365',
      10,
    ),
    // How far back the daily sync re-reads for a page that already had its
    // initial pull — "from yesterday" per spec, with one extra day of slack
    // because Facebook restates the most recent day's numbers during it.
    dailyLookbackDays: parseInt(
      process.env.FB_INSIGHTS_DAILY_LOOKBACK_DAYS ?? '2',
      10,
    ),
    adsLookbackDays: parseInt(
      process.env.FB_INSIGHTS_ADS_LOOKBACK_DAYS ?? '2',
      10,
    ),

    // "Only 90 days of insights can be viewed at one time when using the
    // since and until parameters" — longer ranges are split into windows.
    maxRangeDays: parseInt(process.env.FB_INSIGHTS_MAX_RANGE_DAYS ?? '90', 10),
    // Metrics are requested in batches of this size; a batch that Facebook
    // rejects is bisected to find the retired metric.
    metricBatchSize: parseInt(
      process.env.FB_INSIGHTS_METRIC_BATCH_SIZE ?? '20',
      10,
    ),
    // How long a metric Facebook rejected is remembered as unsupported before
    // the catalog tries it again.
    unsupportedMetricTtlHours: parseInt(
      process.env.FB_INSIGHTS_UNSUPPORTED_TTL_HOURS ?? '24',
      10,
    ),
    // How many pages/posts are synced in parallel.
    concurrency: parseInt(process.env.FB_INSIGHTS_CONCURRENCY ?? '3', 10),
    // Posts fetched per page sync run (newest first).
    postsPerSync: parseInt(process.env.FB_INSIGHTS_POSTS_PER_SYNC ?? '100', 10),

    // Denominator for the engagement rate: reach | impressions | followers.
    engagementRateBasis: process.env.FB_INSIGHTS_ER_BASIS ?? 'reach',
    // A `day` datapoint's end_time is the start of the NEXT day in the page's
    // timezone, so the value belongs to end_time minus this many days.
    endTimeShiftDays: parseInt(
      process.env.FB_INSIGHTS_END_TIME_SHIFT_DAYS ?? '1',
      10,
    ),
    // JSON object keyed by "<level>.<kpiKey>" that patches the KPI catalog at
    // runtime — the escape hatch for a Meta metric rename, no deploy needed.
    metricOverrides: process.env.FB_INSIGHTS_METRIC_OVERRIDES ?? '',
    // JSON object patching DEFAULT_ADS_ACTION_TYPES, e.g.
    // {"messagingConversationStarted":["onsite_conversion.messaging_conversation_started_7d"]}
    adsActionTypes: process.env.FB_INSIGHTS_ADS_ACTION_TYPES ?? '',
  },

  inbox: {
    // Master switch for the inbox sync cron (the webhook keeps working
    // either way — this only gates the periodic safety-net pull).
    syncEnabled: process.env.FB_INBOX_SYNC_ENABLED !== 'false',
    // Every 30 minutes by default: a safety net under the realtime webhook
    // (Facebook pushes a message the moment it's sent — this cron is for
    // whatever that misses, e.g. a dropped delivery or a lapsed per-Page
    // subscription) and under the on-demand refresh a stale thread gets
    // when an agent opens it (see InboxSyncService.refreshConversation,
    // gated to threads quiet 24h+). Cheap to run often: it reads each
    // Page's `/conversations` edge once, not per-conversation.
    syncCron: process.env.FB_INBOX_SYNC_CRON ?? '*/30 * * * *',
    cronTimezone: process.env.FB_INBOX_CRON_TIMEZONE ?? 'Asia/Ho_Chi_Minh',
  },

  encryption: {
    tokenKey: process.env.TOKEN_ENCRYPTION_KEY,
  },
  tiktok: {
    clientKey: process.env.TIKTOK_CLIENT_KEY,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET,
    redirectUri: process.env.TIKTOK_REDIRECT_URI,
    postingEnabled: process.env.TIKTOK_POSTING_ENABLED === 'true',
    syncEnabled: process.env.TIKTOK_SYNC_ENABLED !== 'false',
    syncCron: process.env.TIKTOK_SYNC_CRON ?? '10 */6 * * *',
    cronTimezone: process.env.TIKTOK_CRON_TIMEZONE ?? 'Asia/Ho_Chi_Minh',
    maxPages: parseInt(process.env.TIKTOK_SYNC_MAX_PAGES ?? '100', 10),
    businessAppId: process.env.TIKTOK_BUSINESS_APP_ID,
    businessSecret: process.env.TIKTOK_BUSINESS_SECRET,
    businessAuthorizationUrl: process.env.TIKTOK_BUSINESS_AUTHORIZATION_URL,
    businessRedirectUri: process.env.TIKTOK_BUSINESS_REDIRECT_URI,
    businessMaxPages: parseInt(
      process.env.TIKTOK_BUSINESS_MAX_PAGES ?? '100',
      10,
    ),
    publicCommentsEnabled:
      process.env.TIKTOK_PUBLIC_COMMENTS_ENABLED !== 'false',
    publicCommentsPython:
      process.env.TIKTOK_PUBLIC_COMMENTS_PYTHON ?? 'python3',
    publicCommentsScript:
      process.env.TIKTOK_PUBLIC_COMMENTS_SCRIPT ?? 'python/tiktok_comments.py',
    publicCommentsBrowser:
      process.env.TIKTOK_PUBLIC_COMMENTS_BROWSER ?? 'chromium',
    publicCommentsHeadless:
      process.env.TIKTOK_PUBLIC_COMMENTS_HEADLESS !== 'false',
    publicCommentsMaxComments: parseInt(
      process.env.TIKTOK_PUBLIC_COMMENTS_MAX_COMMENTS ?? '100',
      10,
    ),
    publicCommentsTimeoutMs: parseInt(
      process.env.TIKTOK_PUBLIC_COMMENTS_TIMEOUT_MS ?? '120000',
      10,
    ),
    publicChannelsEnabled:
      process.env.TIKTOK_PUBLIC_CHANNELS_ENABLED !== 'false',
    publicChannelsScript:
      process.env.TIKTOK_PUBLIC_CHANNELS_SCRIPT ?? 'python/tiktok_channel.py',
    publicChannelsMaxVideos: parseInt(
      process.env.TIKTOK_PUBLIC_CHANNELS_MAX_VIDEOS ?? '100',
      10,
    ),
    publicChannelsTimeoutMs: parseInt(
      process.env.TIKTOK_PUBLIC_CHANNELS_TIMEOUT_MS ?? '180000',
      10,
    ),
    msToken: process.env.TIKTOK_MS_TOKEN,
    sessionWorkerUrl: process.env.TIKTOK_SESSION_WORKER_URL,
    sessionWorkerApiKey: process.env.TIKTOK_SESSION_WORKER_API_KEY,
    sessionWorkerTimeoutMs: parseInt(
      process.env.TIKTOK_SESSION_WORKER_TIMEOUT_MS ?? '10000',
      10,
    ),
    sessionWorkerCacheTtlMs: parseInt(
      process.env.TIKTOK_SESSION_WORKER_CACHE_TTL_MS ?? '60000',
      10,
    ),
  },
  zaloPersonal: {
    connectorEnabled: process.env.ZALO_PERSONAL_CONNECTOR_ENABLED === 'true',
    // How many nicks one user may keep linked. Each live nick holds its own
    // zca-js websocket and Zalo login slot, so this is a resource budget
    // rather than a product limit.
    maxAccounts: parseInt(process.env.ZALO_PERSONAL_MAX_ACCOUNTS ?? '6', 10),
    // Safety-net retry for a nick stuck on EXPIRED/ERROR with nobody viewing
    // the integrations page to trigger a status poll — see ZaloInboxCron for
    // why the event-driven recovery alone cannot reach this case.
    restoreCron: process.env.ZALO_PERSONAL_RESTORE_CRON ?? '*/10 * * * *',
  },
  // Official Zalo Social API OAuth (v4, PKCE) — separate from the unofficial
  // QR-based zaloPersonal connector above. Links a user's real Zalo account
  // via https://developers.zalo.me/docs/social-api.
  zalo: {
    appId: process.env.ZALO_APP_ID,
    appSecret: process.env.ZALO_APP_SECRET,
    redirectUri: process.env.ZALO_REDIRECT_URI,
    // Optional: if set, GET /zalo/oauth/callback 302-redirects here
    // (?connected=true or ?error=...) instead of returning JSON.
    resultRedirectUri: process.env.ZALO_OAUTH_RESULT_REDIRECT_URI,
    // How long the CSRF state + PKCE verifier survive while the user is on
    // Zalo's own login page (phone/password, OTP, app confirmation). 600s
    // (10 min) was too tight for that flow and expired mid-login; 1800s
    // (30 min) gives real headroom. This can only be raised, never
    // "refreshed" mid-flow — the state is one-time and already baked into
    // the authorization URL the user is on.
    oauthStateTtlSeconds: parseInt(
      process.env.ZALO_OAUTH_STATE_TTL_SECONDS ?? '1800',
      10,
    ),
    // Zalo access tokens live ~1h; this job refreshes any connection whose
    // token is due to expire within `refreshThresholdSeconds`, using the
    // (much longer-lived, ~90 day) refresh_token, so users never see the
    // integration silently drop because nothing renewed it.
    refreshCron: process.env.ZALO_OAUTH_REFRESH_CRON ?? '*/15 * * * *',
    refreshThresholdSeconds: parseInt(
      process.env.ZALO_OAUTH_REFRESH_THRESHOLD_SECONDS ?? '900',
      10,
    ),
  },
  // Powers the "Gợi ý AI" post-suggestion feature on `channels/posts`.
  // Optional: the feature degrades to a clear error if unset, nothing else
  // depends on it.
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_MODEL ?? 'gpt-4o-mini',
  },
  mail: {
    host: process.env.SMTP_HOST?.trim() || undefined,
    port: parseInt(process.env.SMTP_PORT ?? '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER?.trim() || undefined,
    pass: process.env.SMTP_PASS || undefined,
    from:
      process.env.MAIL_FROM?.trim() ||
      'Martech100 <no-reply@martech100.local>',
  },
  otp: {
    secret: process.env.OTP_SECRET?.trim() || undefined,
  },
});
