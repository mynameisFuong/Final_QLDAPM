import { checkedZaloFetch, ZaloUpstreamHttpError } from './zalo-http-transport';

describe('Zalo HTTP transport (mock upstream, no real sends)', () => {
  it('preserves successful response, body, headers, abort signal and proxy transport options', async () => {
    const response = new Response('payload', { status: 200 });
    const transport = jest.fn().mockResolvedValue(response);
    const options = {
      method: 'POST',
      body: 'encrypted',
      headers: { Cookie: 'private' },
      signal: new AbortController().signal,
      agent: { proxy: 'private' },
    };
    expect(
      await checkedZaloFetch(transport)('https://fixture.invalid', options),
    ).toBe(response);
    expect(transport).toHaveBeenCalledWith('https://fixture.invalid', options);
    expect(await response.text()).toBe('payload');
  });
  it.each([400, 401, 403, 407, 408, 429, 500, 502, 503, 504])(
    'rejects HTTP %s even if the body contains a success-looking message id',
    async (status) => {
      const transport = jest.fn().mockResolvedValue(
        new Response('{"msgId":"fake-success","token":"private"}', {
          status,
        }),
      );
      try {
        await checkedZaloFetch(transport)(
          'https://fixture.invalid?token=private',
        );
        throw new Error('Expected rejection');
      } catch (error) {
        expect(error).toBeInstanceOf(ZaloUpstreamHttpError);
        expect((error as ZaloUpstreamHttpError).upstreamStatus).toBe(status);
        expect(
          JSON.stringify((error as ZaloUpstreamHttpError).getResponse()),
        ).not.toContain('private');
      }
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
  it('preserves the manual redirect used by QR login', async () => {
    const response = new Response(null, {
      status: 302,
      headers: { Location: 'https://fixture.invalid/redirect' },
    });
    expect(
      await checkedZaloFetch(jest.fn().mockResolvedValue(response))(
        'https://fixture.invalid',
        { redirect: 'manual' },
      ),
    ).toBe(response);
  });
  it('propagates network/abort errors once without retry or fabricated success', async () => {
    const failure = new Error('network failure');
    const transport = jest.fn().mockRejectedValue(failure);
    await expect(
      checkedZaloFetch(transport)('https://fixture.invalid'),
    ).rejects.toBe(failure);
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
