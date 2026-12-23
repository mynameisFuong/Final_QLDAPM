import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { Express } from 'express';
import { I18nMiddleware } from 'nestjs-i18n';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { i18nValidationExceptionFactory } from './common/validation/i18n-validation-exception-factory';
import { setupAdminJS } from './modules/admin/admin.setup';

export interface CreateBackendAppOptions {
  enableShutdownHooks?: boolean;
  expectedApiPrefix?: string;
}

function normalizeApiPrefix(prefix: string | undefined): string {
  const cleaned = String(prefix ?? 'api/v1').replace(/^\/+|\/+$/g, '');
  return `/${cleaned || 'api/v1'}`;
}

export interface BackendRuntime {
  app: INestApplication;
  expressApp: Express;
  configService: ConfigService;
  apiPrefix: string;
  port: number;
}

/**
 * Builds and initializes the NestJS + AdminJS Express application without
 * binding a TCP port yet, allowing either standalone `main.ts` or the unified
 * single-process root `server.js` to host it.
 */
export async function createBackendApp(
  options: CreateBackendAppOptions = {},
): Promise<BackendRuntime> {
  // rawBody: true keeps the unparsed request buffer on `req.rawBody` —
  // needed to verify Facebook's X-Hub-Signature-256 webhook header, which is
  // computed over the exact bytes Facebook sent, not a re-serialized body.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  if (options.enableShutdownHooks !== false) {
    app.enableShutdownHooks();
  }
  const expressApp = app.getHttpAdapter().getInstance() as Express;
  // Trust the X-Forwarded-For set by the frontend's server-side proxy (and,
  // behind it, any reverse proxy in front of that) so `request.ip` in
  // ApiActivityLogInterceptor is the end user's real IP, not the proxy's.
  expressApp.set('trust proxy', true);
  const configService = app.get(ConfigService);
  // nestjs-i18n uses a named wildcard for Express 5; this Nest 10 app uses
  // Express 4. Mount directly so language context exists before auth guards.
  const i18nMiddleware = app.get(I18nMiddleware);
  app.use(i18nMiddleware.use.bind(i18nMiddleware));

  const apiPrefix = configService.get<string>('apiPrefix')!;
  if (
    options.expectedApiPrefix &&
    normalizeApiPrefix(apiPrefix) !== normalizeApiPrefix(options.expectedApiPrefix)
  ) {
    await app.close().catch(() => undefined);
    throw new Error(
      `Unsupported API_PREFIX="${apiPrefix}" (expected "${options.expectedApiPrefix}").`,
    );
  }
  // Mounted separately via setupAdminJS() as raw Express middleware, so the
  // global "api/v1" prefix (which only applies to Nest-routed controllers)
  // does not affect it.
  // Keep the health/root landing endpoint outside the API prefix. The
  // Facebook webhook remains under `/api/v1/webhooks/facebook` because only
  // the empty root path is excluded here.
  app.setGlobalPrefix(apiPrefix, {
    exclude: [{ path: '', method: RequestMethod.GET }],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
      exceptionFactory: i18nValidationExceptionFactory,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.enableCors({
    origin: configService.getOrThrow<string[]>('cors.allowedOrigins'),
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Channel-Context', 'X-Zalo-Org'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await setupAdminJS(app);
  await app.init();

  const port = configService.get<number>('port')!;
  return { app, expressApp, configService, apiPrefix, port };
}
