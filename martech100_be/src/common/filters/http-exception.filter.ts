import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { I18nContext } from 'nestjs-i18n';

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;

    // I18nContext.current() can be undefined outside a request's
    // lifecycle (e.g. during bootstrap), so fall back to the English
    // literal rather than throwing from inside an exception filter.
    const exceptionResponse = isHttpException
      ? exception.getResponse()
      : {
          message:
            I18nContext.current()?.t('errors.internalServerError') ??
            'Internal server error',
        };

    const body: Record<string, unknown> =
      typeof exceptionResponse === 'string'
        ? { message: exceptionResponse }
        : (exceptionResponse as Record<string, unknown>);

    if (!isHttpException) {
      const error =
        exception instanceof Error
          ? exception
          : new Error(String(exception ?? 'Unknown error'));
      this.logger.error(
        `Unhandled ${request.method} ${request.originalUrl || request.path}`,
        error.stack,
      );
    }

    // Domain exceptions carry a machine-readable `error` code (and sometimes
    // a `reason`) that clients branch on — e.g. FACEBOOK_TOKEN_EXPIRED must be
    // distinguishable from an ordinary 401 caused by an expired login JWT.
    // Preserve those instead of flattening every error down to `message`.
    response.status(status).json({
      statusCode: status,
      path: request.path,
      timestamp: new Date().toISOString(),
      message: body.message,
      ...(body.error !== undefined ? { error: body.error } : {}),
      ...(body.reason !== undefined ? { reason: body.reason } : {}),
      ...(body.details !== undefined ? { details: body.details } : {}),
    });
  }
}
