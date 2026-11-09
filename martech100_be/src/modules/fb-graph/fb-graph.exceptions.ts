import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Raised when the Graph API rejects a call with error code 190
 * (OAuthException: invalid/expired access token).
 */
export class FacebookTokenInvalidException extends HttpException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.UNAUTHORIZED,
        error: 'FACEBOOK_TOKEN_INVALID',
        message:
          'Facebook access token is invalid or expired. Please reconnect your Facebook account.',
      },
      HttpStatus.UNAUTHORIZED,
    );
  }
}

/**
 * Raised before we even reach Facebook: the user has no Facebook account
 * linked, or the stored token's `expiresAt` has passed / it was marked
 * invalid. Carries the same 401 + machine-readable `error` contract as
 * FacebookTokenInvalidException so the frontend has exactly one case to
 * handle: "send the user to Settings to reconnect".
 */
export class FacebookTokenExpiredException extends HttpException {
  constructor(
    public readonly reason: 'NOT_CONNECTED' | 'EXPIRED' | 'INVALIDATED',
  ) {
    super(
      {
        statusCode: HttpStatus.UNAUTHORIZED,
        error: 'FACEBOOK_TOKEN_EXPIRED',
        reason,
        message:
          reason === 'NOT_CONNECTED'
            ? 'No Facebook account is linked. Please connect one in Settings.'
            : 'Facebook access token has expired. Please reconnect your Facebook account in Settings.',
      },
      HttpStatus.UNAUTHORIZED,
    );
  }
}

/**
 * Raised when the Graph API rejects a call with a rate-limit error code
 * (4 = app-level, 17 = user-level, 32 = page-level).
 */
export class FacebookRateLimitException extends HttpException {
  constructor() {
    super(
      {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: 'FACEBOOK_RATE_LIMITED',
        message: 'Facebook Graph API rate limit reached. Please retry later.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

export class FacebookGraphApiException extends HttpException {
  constructor(
    public readonly fbErrorCode: number | undefined,
    message: string,
  ) {
    super(
      {
        statusCode: HttpStatus.BAD_GATEWAY,
        error: 'FACEBOOK_GRAPH_API_ERROR',
        fbErrorCode,
        message,
      },
      HttpStatus.BAD_GATEWAY,
    );
  }
}

/**
 * Raised when the Graph API rejects a requested Page Insights metric
 * (error code 100 with a message about `metric`). Meta retires metric names
 * on its own schedule — the `impressions` family was replaced by `views` in
 * November 2025 and a further batch was retired in June 2026 — so the
 * insights sync catches this, drops the offending name and retries the rest
 * of the batch rather than losing a whole day of data.
 *
 * `metricIndex` is the position Facebook named in its error message
 * (`metric[2] must be one of ...`), when it named one.
 */
export class FacebookInvalidMetricException extends HttpException {
  constructor(
    public readonly rawMessage: string,
    public readonly metricIndex?: number,
  ) {
    super(
      {
        statusCode: HttpStatus.BAD_REQUEST,
        error: 'FACEBOOK_INVALID_METRIC',
        message: 'Facebook rejected one of the requested insight metrics.',
        details: rawMessage,
        metricIndex,
      },
      HttpStatus.BAD_REQUEST,
    );
  }
}
