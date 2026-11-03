import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { I18nMiddleware } from 'nestjs-i18n';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { i18nValidationExceptionFactory } from './common/validation/i18n-validation-exception-factory';
import { setupAdminJS } from './modules/admin/admin.setup';

async function bootstrap() {
  // rawBody: true keeps the unparsed request buffer on `req.rawBody` —
  // needed to verify Facebook's X-Hub-Signature-256 webhook header, which is
  // computed over the exact bytes Facebook sent, not a re-serialized body.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.enableShutdownHooks();
  // Trust the X-Forwarded-For set by the frontend's server-side proxy (and,
  // behind it, any reverse proxy in front of that) so `request.ip` in
  // ApiActivityLogInterceptor is the end user's real IP, not the proxy's.
  app.getHttpAdapter().getInstance().set('trust proxy', true);
  const configService = app.get(ConfigService);
  // nestjs-i18n uses a named wildcard for Express 5; this Nest 10 app uses
  // Express 4. Mount directly so language context exists before auth guards.
  const i18nMiddleware = app.get(I18nMiddleware);
  app.use(i18nMiddleware.use.bind(i18nMiddleware));

  // Mounted separately via setupAdminJS() as raw Express middleware, so the
  // global "api/v1" prefix (which only applies to Nest-routed controllers)
  // does not affect it.
  // Keep the health/root landing endpoint outside the API prefix. The
  // Facebook webhook remains under `/api/v1/webhooks/facebook` because only
  // the empty root path is excluded here.
  app.setGlobalPrefix(configService.get<string>('apiPrefix')!, {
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
    allowedHeaders: ['Authorization', 'Content-Type'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await setupAdminJS(app);

  const port = configService.get<number>('port')!;
  await app.listen(port);
}

bootstrap();
