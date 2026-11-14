import { HttpService } from '@nestjs/axios';
import { HttpStatus, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { of, throwError } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { FacebookGraphApiException } from './fb-graph.exceptions';
import { FbGraphService } from './fb-graph.service';

describe('FbGraphService', () => {
  const http = { get: jest.fn(), post: jest.fn() };
  const prisma = { facebookToken: { updateMany: jest.fn() } };
  const service = new FbGraphService(
    http as unknown as HttpService,
    { get: () => 'v26.0' } as unknown as ConfigService,
    prisma as unknown as PrismaService,
  );
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());
  it('paginates using cursors on the fixed Meta host, never follows arbitrary next URLs', async () => {
    http.get
      .mockReturnValueOnce(
        of({
          data: {
            data: [{ id: 'a' }],
            paging: {
              next: 'https://untrusted.example/?token=secret',
              cursors: { after: 'cursor-a' },
            },
          },
        }),
      )
      .mockReturnValueOnce(
        of({
          data: {
            data: [{ id: 'b' }],
            paging: { cursors: { after: 'last-cursor' } },
          },
        }),
      );
    expect(await service.getManagedPages('secret', 100)).toEqual({
      data: [{ id: 'a' }, { id: 'b' }],
    });
    expect(http.get).toHaveBeenCalledTimes(2);
    expect(http.get.mock.calls[1][0]).toBe(
      'https://graph.facebook.com/v26.0/me/accounts',
    );
    expect(http.get.mock.calls[1][1].params.after).toBe('cursor-a');
  });
  it('rejects repeated cursors instead of silently syncing incomplete Pages', async () => {
    http.get.mockReturnValue(
      of({
        data: {
          data: [],
          paging: { next: 'next', cursors: { after: 'same' } },
        },
      }),
    );
    await expect(service.getManagedPages('secret', 100)).rejects.toThrow(
      'Invalid Facebook pagination',
    );
  });
  it('normalizes Meta errors without raw tokens or app secrets', async () => {
    for (const code of [190, 4, 100]) {
      http.get.mockReturnValueOnce(
        throwError(() => ({
          response: {
            data: {
              error: { code, message: 'access_token=secret app_secret=secret' },
            },
          },
        })),
      );
      await expect(service.getProfile('secret')).rejects.not.toThrow(
        /access_token|app_secret|secret/,
      );
    }
  });
  it('posts a Page message with the configured Graph API version and timeout', async () => {
    http.post.mockReturnValueOnce(of({ data: { id: 'page-a_post-a' } }));

    await expect(
      service.createPagePost('page-a', 'Hello Facebook', 'secret'),
    ).resolves.toEqual({ id: 'page-a_post-a' });
    expect(http.post).toHaveBeenCalledWith(
      'https://graph.facebook.com/v26.0/page-a/feed',
      { message: 'Hello Facebook', access_token: 'secret' },
      { timeout: 15000 },
    );
  });
  it('logs sanitized Meta Page post errors and returns a generic 502', async () => {
    const loggerError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation();
    http.post.mockReturnValueOnce(
      throwError(() => ({
        response: {
          status: 400,
          data: {
            error: {
              message: 'Missing permission for fake-page-token',
              type: 'OAuthException',
              code: 200,
              error_subcode: 123,
              fbtrace_id: 'abc',
            },
          },
        },
      })),
    );

    let thrown: unknown;
    try {
      await service.createPagePost(
        'page-a',
        'Hello Facebook',
        'fake-page-token',
      );
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(FacebookGraphApiException);
    expect((thrown as FacebookGraphApiException).getStatus()).toBe(
      HttpStatus.BAD_GATEWAY,
    );
    expect((thrown as FacebookGraphApiException).getResponse()).toEqual({
      statusCode: HttpStatus.BAD_GATEWAY,
      error: 'FACEBOOK_GRAPH_API_ERROR',
      fbErrorCode: 200,
      message: 'Facebook Graph API request failed',
    });
    expect(loggerError).toHaveBeenCalledWith(
      'Facebook Graph API error {"httpStatus":400,"type":"OAuthException","code":200,"error_subcode":123,"message":"Missing permission for [REDACTED]","fbtrace_id":"abc","endpoint":"/page-a/feed"}',
    );
    expect(JSON.stringify(loggerError.mock.calls)).not.toContain(
      'fake-page-token',
    );
  });
});
