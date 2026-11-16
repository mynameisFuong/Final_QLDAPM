import { BadRequestException } from '@nestjs/common';
import { normalizeVietnameseMobile } from './vietnamese-phone';

describe('normalizeVietnameseMobile', () => {
  it.each([
    ['0867184252', '0867184252', '+84867184252'],
    ['+84 867 184 252', '0867184252', '+84867184252'],
    ['84-867-184-252', '0867184252', '+84867184252'],
  ])('normalizes %s', (input, local, e164) => {
    expect(normalizeVietnameseMobile(input)).toEqual({ local, e164 });
  });

  it.each(['', '1234', '0281234567', '+12025550123', '0867-ABC-252'])(
    'rejects invalid or non-mobile input %s',
    (input) => {
      expect(() => normalizeVietnameseMobile(input)).toThrow(
        BadRequestException,
      );
    },
  );
});
