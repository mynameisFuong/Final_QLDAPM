import { Zalo } from 'zca-js';
import { DefaultZcaJsClientFactory } from './zca-js-client.factory';
import { ZaloUpstreamHttpError } from './zalo-http-transport';

jest.mock('zca-js', () => ({
  Zalo: jest.fn(() => ({ login: jest.fn(), loginQR: jest.fn() })),
}));

describe('Zalo factory transport wiring', () => {
  afterEach(() => jest.restoreAllMocks());
  it('installs the checked transport while preserving self-listen and disabled SDK logging/update checks', async () => {
    const fetch = jest
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('private', { status: 403 }));
    new DefaultZcaJsClientFactory().create();
    const options = jest.mocked(Zalo).mock.calls[0][0]!;
    expect(options).toMatchObject({
      selfListen: true,
      logging: false,
      checkUpdate: false,
    });
    await expect(
      options.polyfill!('https://fixture.invalid'),
    ).rejects.toBeInstanceOf(ZaloUpstreamHttpError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
