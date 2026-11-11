import { BadRequestException } from '@nestjs/common';
import { I18nContext } from 'nestjs-i18n';

export interface NormalizedVietnameseMobile {
  /** Format accepted by zca-js; it converts the leading 0 to country code 84. */
  local: string;
  /** Stable public representation returned to the frontend. */
  e164: string;
}

/**
 * Accepts common Vietnamese mobile-number formatting without accepting
 * arbitrary international numbers. This function performs no I/O; callers
 * decide whether normalized values need to be persisted.
 */
export function normalizeVietnameseMobile(
  input: string,
): NormalizedVietnameseMobile {
  const compact = input.trim().replace(/[\s().-]/g, '');
  let local: string;

  if (/^\+84\d+$/.test(compact)) {
    local = `0${compact.slice(3)}`;
  } else if (/^84\d+$/.test(compact)) {
    local = `0${compact.slice(2)}`;
  } else {
    local = compact;
  }

  // Vietnamese mobile numbers have 10 digits and use the 03/05/07/08/09
  // ranges. Landlines are intentionally rejected for person lookup.
  if (!/^0(?:3|5|7|8|9)\d{8}$/.test(local)) {
    throw new BadRequestException({
      message:
        I18nContext.current()?.t('zalo.invalidVietnamesePhone') ??
        'Invalid Vietnamese mobile number',
      error: 'INVALID_VIETNAMESE_PHONE',
    });
  }

  return { local, e164: `+84${local.slice(1)}` };
}
