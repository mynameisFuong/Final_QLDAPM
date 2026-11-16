import {
  BULK_TIMEZONE,
  formatBulkLocal,
  parseBulkSchedule,
} from './zalo-bulk-schedule';

describe('bulk schedule time handling', () => {
  const now = new Date('2026-12-24T01:00:00.000Z');

  it('reads a time without an offset as Vietnam local time and stores it as UTC', () => {
    expect(parseBulkSchedule('2026-12-25T09:00', now).toISOString()).toBe(
      '2026-12-25T02:00:00.000Z',
    );
    expect(parseBulkSchedule('2026-12-25 09:30:15', now).toISOString()).toBe(
      '2026-12-25T02:30:15.000Z',
    );
    expect(parseBulkSchedule(' 2026-12-25T00:15 ', now).toISOString()).toBe(
      '2026-12-24T17:15:00.000Z',
    );
  });

  it('respects an explicit zone and treats every spelling of the same instant alike', () => {
    const utc = parseBulkSchedule('2026-12-25T02:00:00Z', now);
    expect(parseBulkSchedule('2026-12-25T09:00:00+07:00', now)).toEqual(utc);
    expect(parseBulkSchedule('2026-12-25T09:00:00+0700', now)).toEqual(utc);
    expect(parseBulkSchedule('2026-12-24T21:00:00-05:00', now)).toEqual(utc);
    expect(parseBulkSchedule('2026-12-25T09:00', now)).toEqual(utc);
  });

  it('formats the stored instant back in Asia/Ho_Chi_Minh, year-round without daylight saving', () => {
    expect(BULK_TIMEZONE).toBe('Asia/Ho_Chi_Minh');
    expect(formatBulkLocal(new Date('2026-12-25T02:00:00Z'))).toBe(
      '2026-12-25T09:00:00+07:00',
    );
    expect(formatBulkLocal(new Date('2026-07-01T17:30:00Z'))).toBe(
      '2026-07-02T00:30:00+07:00',
    );
    expect(formatBulkLocal(new Date('2026-12-31T17:00:00Z'))).toBe(
      '2027-01-01T00:00:00+07:00',
    );
  });

  it.each([
    'tomorrow',
    '',
    '2026-13-01T09:00',
    '2026-02-30T09:00',
    '2026-12-25T25:00',
    '25/12/2026 09:00',
  ])('rejects the malformed time %j', (input) => {
    expect(() => parseBulkSchedule(input, now)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });

  it('rejects a time that is not in the future and one more than a year away', () => {
    expect(() => parseBulkSchedule('2026-12-24T08:00', now)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => parseBulkSchedule('2026-12-24T08:00:00.500', now)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => parseBulkSchedule('2028-01-01T09:00', now)).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(parseBulkSchedule('2026-12-24T08:00:02', now)).toEqual(
      new Date('2026-12-24T01:00:02.000Z'),
    );
  });
});
