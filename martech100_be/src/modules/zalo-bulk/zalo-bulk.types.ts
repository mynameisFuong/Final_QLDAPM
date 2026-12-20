export const BULK_MAX_ROWS = 5_000;
export const BULK_MAX_LANES = 50;
export const BULK_MAX_CONCURRENT_LANES = 16;
export const BULK_MAX_UPLOAD = 5 * 1024 * 1024;
export const BULK_INLINE_PARSE_BYTES = 400 * 1024;
export const BULK_MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const BULK_MAX_IMAGES = 5_000;
export const BULK_IMAGE_TIMEOUT_MS = 60_000;
export const BULK_ASSET_INSERT_BYTES = 4 * 1024 * 1024;
export const BULK_ASSET_CACHE_BYTES = 24 * 1024 * 1024;
export const BULK_LEASE_MS = 120_000;
export const BULK_PROVIDER_TIMEOUT_MS = 30_000;
export const BULK_LOOKUP_TIMEOUT_MS = 10_000;
export const BULK_READY_TIMEOUT_MS = 5_000;
export const BULK_LOOKUP_RETRY_MS = [7_000, 15_000];
export const BULK_LOOKUP_MAX_ATTEMPTS = BULK_LOOKUP_RETRY_MS.length + 1;
export const BULK_TICK_MS = 1_000;
export const BULK_SAME_THREAD_MIN_GAP_MS = 2_500;
export const BULK_SAME_THREAD_RATIO = 0.25;
export const BULK_MAX_SENDS_PER_MINUTE = 8;
export const BULK_SEND_WINDOW_MS = 60_000;
export const BULK_DEFAULT_INTERVAL_MS = 30_000;
export const BULK_DEFAULT_MAX_LOOKUPS_PER_HOUR = 15;
export const BULK_DEFAULT_MAX_LOOKUPS_PER_DAY = 35;
export const BULK_DEFAULT_BATCH_SIZE = 15;
export const BULK_DEFAULT_BATCH_COOLDOWN_MS = 3 * 60_000;
export const BULK_JITTER_RATIO = 0.35;
export const BULK_LOOKUP_HOURLY_COOLDOWN_MS = 65 * 60_000;

export const BULK_CACHE_TTL_MS = {
  RESOLVED: 7 * 24 * 3_600_000,
  NOT_FOUND: 12 * 3_600_000,
  SEARCH_RESTRICTED: 24 * 3_600_000,
  CANNOT_MESSAGE: 7 * 24 * 3_600_000,
} as const;

export const bulkSameThreadGap = (intervalMs: number) =>
  Math.max(
    BULK_SAME_THREAD_MIN_GAP_MS,
    Math.round(intervalMs * BULK_SAME_THREAD_RATIO),
  );

export const bulkJitter = (
  baseMs: number,
  ratio = BULK_JITTER_RATIO,
  random: () => number = Math.random,
) =>
  baseMs <= 0 || ratio <= 0
    ? Math.max(0, baseMs)
    : Math.round(baseMs * (1 + random() * ratio));

export type LookupVerdict =
  | { kind: 'RESOLVED'; userId: string; displayName: string | null }
  | { kind: 'NOT_FOUND' }
  | {
      kind: 'SEARCH_RESTRICTED';
      code: string;
      providerCode: string | null;
      detail: string | null;
    }
  | {
      kind: 'CANNOT_MESSAGE';
      code: string;
      providerCode: string | null;
      detail: string | null;
    };
export const BULK_LOOKUP_GAP_MS = 20_000;
export const BULK_LOOKAHEAD = 1;
export const BULK_BACKOFF_BASE_MS = 30_000;
export const BULK_BACKOFF_MAX_MS = 600_000;
export const BULK_BACKOFF_MAX_LEVEL = 6;

export const bulkBackoffDelay = (level: number) =>
  Math.min(
    BULK_BACKOFF_BASE_MS * 2 ** Math.max(level - 1, 0),
    BULK_BACKOFF_MAX_MS,
  );

export type BulkMessageKind = 'TEXT' | 'IMAGE';

export interface BulkImportMessage {
  sourceColumn: number;
  content: string;
  position: number;
  kind?: 'IMAGE';
  sha256?: string;
}

export interface BulkImportRow {
  rowNumber: number;
  phone: string;
  messages: BulkImportMessage[];
}

export interface BulkParsedImage {
  sha256: string;
  contentType: string;
  filename: string;
  size: number;
  width: number | null;
  height: number | null;
  data: Buffer;
}

export type BulkImageWarning = {
  rowNumber: number;
  cell: string;
  sourceColumn: number;
  reason: 'UNSUPPORTED_IMAGE' | 'IMAGE_TOO_LARGE' | 'TOO_MANY_IMAGES';
};

export type BulkImageReport = {
  unique: number;
  references: number;
  ignored: number;
  failed: number;
};

export class BulkImageRejection extends Error {
  constructor(readonly reason: BulkImageWarning['reason']) {
    super(reason);
  }
}

export type BulkSkippedRow = {
  rowNumber: number;
  phone: string;
  reason: 'DUPLICATE_PHONE' | 'INVALID_PHONE';
  keptRowNumber?: number;
};

export interface BulkParsedWorkbook {
  rows: BulkImportRow[];
  messageOrder: number[];
  skipped: BulkSkippedRow[];
  images: BulkParsedImage[];
  imageReport: BulkImageReport;
  imageWarnings: BulkImageWarning[];
}

export const BULK_TERMINAL_RECIPIENTS = [
  'SUCCESS',
  'NOT_FOUND',
  'SEARCH_RESTRICTED',
  'CANNOT_MESSAGE',
  'SELF_SEND',
  'UNVERIFIED',
  'CONNECTION_ERROR',
  'UNKNOWN_ERROR',
  'CANCELLED',
  'SKIPPED',
] as const;

export type BulkOutcome =
  | 'NOT_FOUND'
  | 'SEARCH_RESTRICTED'
  | 'CANNOT_MESSAGE'
  | 'SELF_SEND'
  | 'UNVERIFIED'
  | 'CONNECTION_ERROR'
  | 'UNKNOWN_ERROR';

export const BULK_FAILURE_STREAK_LIMIT = 5;
export const BULK_UNEXPLAINED_OUTCOMES: readonly string[] = [
  'UNKNOWN_ERROR',
  'CONNECTION_ERROR',
  'UNVERIFIED',
];
export const BULK_EXPLICIT_OUTCOMES: readonly string[] = [
  'NOT_FOUND',
  'SEARCH_RESTRICTED',
  'CANNOT_MESSAGE',
  'SELF_SEND',
];
export const BULK_PERMANENT_CUSTOMER_FAILURES: Record<string, string> = {
  ZALO_USER_NOT_FOUND: 'NOT_FOUND',
  ZALO_SEARCH_RESTRICTED: 'SEARCH_RESTRICTED',
  RECIPIENT_CANNOT_MESSAGE: 'CANNOT_MESSAGE',
  RECIPIENT_ACCOUNT_BLOCKED: 'CANNOT_MESSAGE',
  SELF_SEND: 'SELF_SEND',
  INVALID_PROVIDER_USER_ID: 'UNVERIFIED',
  THREAD_TYPE_CONFLICT: 'UNVERIFIED',
  DUPLICATE_ZALO_USER: 'SKIPPED',
};
export const BULK_EXHAUSTIBLE_CUSTOMER_FAILURES: Record<string, string> = {
  LOOKUP_CONNECTION_ERROR: 'CONNECTION_ERROR',
  LOOKUP_TIMEOUT: 'CONNECTION_ERROR',
  PROVIDER_UNKNOWN_ERROR: 'UNVERIFIED',
};

export class BulkProviderError extends Error {
  constructor(
    readonly code: string,
    readonly outcome: BulkOutcome,
    readonly pause: boolean,
    readonly providerCode: string | null = null,
    readonly safeToRetry: boolean = false,
    readonly backoff: boolean = false,
    readonly detail: string | null = null,
    readonly retryAfterMs: number | null = null,
  ) {
    super(code);
  }
}
