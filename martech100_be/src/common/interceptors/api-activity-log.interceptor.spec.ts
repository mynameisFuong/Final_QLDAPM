import { CallHandler, ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { ActivityLogService } from '../../modules/activity-log/activity-log.service';
import { ApiActivityLogInterceptor } from './api-activity-log.interceptor';

describe('ApiActivityLogInterceptor', () => {
  const activityLog = { record: jest.fn() };
  const interceptor = new ApiActivityLogInterceptor(
    activityLog as unknown as ActivityLogService,
  );

  const contextFor = (request: Record<string, unknown>, statusCode = 200) =>
    ({
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ statusCode }),
      }),
    }) as ExecutionContext;

  const handlerThatReturns = (value: unknown): CallHandler => ({
    handle: () => of(value),
  });

  const handlerThatThrows = (error: unknown): CallHandler => ({
    handle: () => throwError(() => error),
  });

  beforeEach(() => jest.clearAllMocks());

  it('logs method, path, user and ip for a successful request', async () => {
    const request = {
      originalUrl: '/api/v1/crm/contacts?page=2',
      method: 'GET',
      ip: '1.2.3.4',
      headers: { 'user-agent': 'jest-agent' },
      user: { id: 'user-a', username: 'khuong' },
    };

    await lastValueFrom(
      interceptor.intercept(contextFor(request, 200), handlerThatReturns({})),
    );

    expect(activityLog.record).toHaveBeenCalledWith(
      'API_CALL',
      expect.objectContaining({
        userId: 'user-a',
        path: '/api/v1/crm/contacts?page=2',
        ip: '1.2.3.4',
        userAgent: 'jest-agent',
        metadata: expect.objectContaining({
          method: 'GET',
          statusCode: 200,
          username: 'khuong',
        }),
      }),
    );
  });

  it('logs userId null for an unauthenticated request', async () => {
    const request = {
      originalUrl: '/api/v1/auth/login',
      method: 'POST',
      ip: '5.6.7.8',
      headers: {},
    };

    await lastValueFrom(
      interceptor.intercept(contextFor(request, 201), handlerThatReturns({})),
    );

    expect(activityLog.record).toHaveBeenCalledWith(
      'API_CALL',
      expect.objectContaining({ userId: null }),
    );
  });

  it('still logs the failing status code when the handler throws', async () => {
    const request = {
      originalUrl: '/api/v1/crm/contacts/999',
      method: 'DELETE',
      ip: '1.1.1.1',
      headers: {},
      user: { id: 'user-a', username: 'khuong' },
    };

    await expect(
      lastValueFrom(
        interceptor.intercept(
          contextFor(request, 200),
          handlerThatThrows({ status: 404 }),
        ),
      ),
    ).rejects.toEqual({ status: 404 });

    expect(activityLog.record).toHaveBeenCalledWith(
      'API_CALL',
      expect.objectContaining({
        metadata: expect.objectContaining({ statusCode: 404 }),
      }),
    );
  });

  it('skips the Docker healthcheck endpoint', async () => {
    const request = {
      originalUrl: '/api/v1/health/ready',
      method: 'GET',
      headers: {},
    };

    await lastValueFrom(
      interceptor.intercept(contextFor(request, 200), handlerThatReturns({})),
    );

    expect(activityLog.record).not.toHaveBeenCalled();
  });
});
