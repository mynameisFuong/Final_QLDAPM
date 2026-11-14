import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SendZaloMessageDto, ZaloMentionDto } from './send-zalo-message.dto';

describe('Zalo send DTO after merge', () => {
  const payload = {
    accountId: '00000000-0000-4000-8000-000000000001',
    requestId: '00000000-0000-4000-8000-000000000002',
    threadId: 'group',
    message: '@peer hello',
    origin: 'HUMAN',
    mentions: [{ pos: 0, uid: 'peer', len: 5 }],
  };
  const options = { whitelist: true, forbidNonWhitelisted: true };
  it('accepts origin, idempotency and typed nested mentions together', async () => {
    const dto = plainToInstance(SendZaloMessageDto, payload);
    expect(await validate(dto, options)).toEqual([]);
    expect(dto.origin).toBe('HUMAN');
    expect(dto.mentions?.[0]).toBeInstanceOf(ZaloMentionDto);
  });
  it.each([
    { origin: 'INVALID' },
    { mentions: [{ pos: -1, uid: 'peer', len: 0 }] },
    { mentions: [{ pos: 0, uid: '', len: 1 }] },
    { mentions: 'invalid' },
    { requestId: 'invalid' },
  ])('rejects invalid combined input %j', async (change) => {
    expect(
      (
        await validate(
          plainToInstance(SendZaloMessageDto, { ...payload, ...change }),
          options,
        )
      ).length,
    ).toBeGreaterThan(0);
  });
});
