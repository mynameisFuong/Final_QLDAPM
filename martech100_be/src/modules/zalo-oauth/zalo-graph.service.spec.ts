import { HttpService } from '@nestjs/axios';
import { of } from 'rxjs';
import { ZaloGraphService } from './zalo-graph.service';

describe('Zalo Social API', () => {
  const graph = (data: unknown) => {
    const request = () => of({ status: 200, data });
    return new ZaloGraphService({
      get: request,
      post: request,
    } as unknown as HttpService);
  };

  it('detects profile errors even on HTTP 200', async () => {
    await expect(
      graph({ error: 100 }).getProfile('test'),
    ).rejects.toMatchObject({ zaloErrorCode: 100 });
    await expect(
      graph({ id: '42', error: 0 }).getProfile('test'),
    ).resolves.toMatchObject({ id: '42' });
  });

  it('preserves the token error code', async () => {
    await expect(
      graph({ error: -1 }).exchangeCodeForToken('c', 'i', 's', 'v'),
    ).rejects.toMatchObject({ zaloErrorCode: -1 });
  });
});
