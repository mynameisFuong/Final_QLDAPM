import type { Response } from 'express';
import { ZaloGraphApiException } from './zalo-graph.exceptions';
import { ZaloOAuthController } from './zalo-oauth.controller';
import { ZaloOAuthService } from './zalo-oauth.service';

describe('Zalo OAuth callback', () => {
  it.each([
    [-501, 'zalo_api_501'],
    [452, 'zalo_oauth_failed'],
  ] as const)(
    'returns a safe notice for Zalo error %i',
    async (code, expected) => {
      const oauth = {
        handleCallback: jest
          .fn()
          .mockRejectedValue(
            new ZaloGraphApiException(code, 'private provider detail'),
          ),
        buildResultRedirect: jest.fn().mockReturnValue('/connections'),
      };
      const response = { redirect: jest.fn() };
      const controller = new ZaloOAuthController(
        oauth as unknown as ZaloOAuthService,
      );
      await controller.oauthCallback(
        { code: 'code', state: 'state' },
        response as unknown as Response,
      );
      expect(oauth.buildResultRedirect).toHaveBeenCalledWith('error', expected);
      expect(response.redirect).toHaveBeenCalledWith(302, '/connections');
    },
  );
});
