import { ChannelInterceptor, channelOperation } from './channel.interceptor';
import { channelScope, scopeChannelQuery } from '../channel-scope';
import { ForbiddenException } from '@nestjs/common';
import { firstValueFrom, of } from 'rxjs';
import { PATH_METADATA } from '@nestjs/common/constants';

function fixture(orgs = ['A', 'B'], role = 'ADMIN') {
  const sources = [
    { sourceId: 'a', orgId: 'A' },
    { sourceId: 'b', orgId: 'B' },
  ];
  const rows = ['a', 'b', 'c'].map((id) => ({
    id,
    channelId: id,
    orgId: null,
    pageId: id,
    facebookPageId: id,
  }));
  const data = { findMany: async () => rows };
  return new ChannelInterceptor({
    organizationMember: {
      findUnique: async () => ({ orgId: 'A', role }),
      findMany: async () => orgs.map((orgId) => ({ orgId, userId: 'member' })),
    },
    mcpOrganizationSource: { findMany: async () => sources },
    zaloPersonalConnection: data,
    youTubeConnection: data,
    tikTokAccount: data,
    facebookPageResource: data,
    facebookPage: data,
  } as any);
}
it.each(['youtube', 'zalo', 'facebook', 'tiktok'])(
  'isolates %s sources',
  async (platform) => {
    expect(
      (await fixture().resolve(platform, 'admin', 'A', 'member')).ids,
    ).toEqual(['a']);
    expect(
      (await fixture(['A']).resolve(platform, 'admin', 'A', 'member')).ids,
    ).toEqual(['a', 'c']);
  },
);
it('denies revoked admin and departed member', async () => {
  for (const interceptor of [fixture(['B']), fixture(['A'], 'MEMBER')])
    await expect(
      interceptor.resolve('zalo', 'admin', 'A', 'member'),
    ).rejects.toThrow(ForbiddenException);
});
it('never delegates identity, tokens or disconnect', () => {
  expect(
    channelOperation('facebook', 'facebook/token', 'access-token', 'GET'),
  ).toBe(false);
  expect(
    channelOperation('youtube', 'youtube', 'oauth/authorize-url', 'GET'),
  ).toBe(false);
  expect(
    channelOperation(
      'zalo',
      'integrations/zalo-personal',
      'accounts/:accountId',
      'DELETE',
    ),
  ).toBe(false);
  expect(channelOperation('zalo', 'inbox/zalo', 'messages', 'POST')).toBe(true);
  expect(channelOperation('zalo', 'users', 'me', 'GET')).toBe(false);
});
it('intersects unique selectors without changing the authenticated actor', async () => {
  const request = {
    user: { id: 'admin' },
    method: 'POST',
    headers: { 'x-channel-context': 'zalo:admin:A:member' },
  };
  class Controller {}
  function handler() {}
  Reflect.defineMetadata(PATH_METADATA, 'inbox/zalo', Controller);
  Reflect.defineMetadata(PATH_METADATA, 'messages', handler);
  const ctx = {
    switchToHttp: () => ({ getRequest: () => request }),
    getClass: () => Controller,
    getHandler: () => handler,
  };
  const result = await fixture().intercept(ctx as any, {
    handle: () => of(channelScope.getStore()),
  });
  const scope = await firstValueFrom(result);
  expect(scope).toMatchObject({ owner: 'member', ids: ['a'] });
  expect(request.user.id).toBe('admin');
  expect(channelScope.getStore()).toBeUndefined();
  const query = await channelScope.run(scope as any, () =>
    scopeChannelQuery(
      {
        model: 'ZaloConversation',
        action: 'findUnique',
        args: { where: { id: 'thread' } },
      } as any,
      async (x) => x.args,
    ),
  );
  expect(query.where).toEqual({
    id: 'thread',
    AND: [{ accountId: { in: ['a'] } }],
  });
});
