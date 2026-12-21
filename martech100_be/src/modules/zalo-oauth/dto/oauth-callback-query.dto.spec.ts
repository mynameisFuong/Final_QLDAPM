import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ZaloOAuthCallbackQueryDto } from './oauth-callback-query.dto';

describe('Zalo OAuth callback query', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });
  const parse = (query: Record<string, unknown>) =>
    pipe.transform(query, {
      type: 'query',
      metatype: ZaloOAuthCallbackQueryDto,
    });

  it('accepts a callback with or without the echoed PKCE challenge', async () => {
    const query = { code: 'test-code', state: 'test-state' };
    await expect(parse(query)).resolves.toMatchObject(query);
    await expect(
      parse({ ...query, code_challenge: 'a'.repeat(43) }),
    ).resolves.toMatchObject(query);
  });

  it('rejects duplicate challenges and unexpected fields', async () => {
    await expect(parse({ code_challenge: ['a', 'b'] })).rejects.toThrow(
      BadRequestException,
    );
    await expect(parse({ unexpected: 'x' })).rejects.toThrow(
      BadRequestException,
    );
  });
});
