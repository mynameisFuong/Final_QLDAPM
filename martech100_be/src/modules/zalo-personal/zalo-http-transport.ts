import { HttpException, HttpStatus } from '@nestjs/common';

/** No upstream URL/body is exposed: either can include Zalo credentials. */
export class ZaloUpstreamHttpError extends HttpException {
  constructor(readonly upstreamStatus: number) {
    super(
      {
        error: 'ZALO_UPSTREAM_HTTP_ERROR',
        message: 'Zalo HTTP request failed',
        details: { upstreamStatus },
      },
      upstreamStatus === HttpStatus.TOO_MANY_REQUESTS
        ? HttpStatus.TOO_MANY_REQUESTS
        : HttpStatus.BAD_GATEWAY,
    );
  }
}

/** Preserve fetch options (including a supplied transport's proxy options).
 * Never retry a send here, or decode an HTTP error body as a successful API response.
 */
export function checkedZaloFetch(transport: typeof fetch): typeof fetch {
  return async (input, init) => {
    const response = await transport(input, init);
    // QR login deliberately inspects manual redirect responses and cookies.
    const manualRedirect =
      init?.redirect === 'manual' &&
      response.status >= 300 &&
      response.status < 400;
    if (!response.ok && !manualRedirect) {
      // Release the response connection without exposing its content.
      try {
        await response.body?.cancel();
      } catch {
        /* already consumed/locked */
      }
      throw new ZaloUpstreamHttpError(response.status);
    }
    return response;
  };
}
