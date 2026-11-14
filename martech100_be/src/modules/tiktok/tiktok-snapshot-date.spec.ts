import { vietnamSnapshotDate } from './tiktok-snapshot-date';

describe('vietnamSnapshotDate', () => {
  it('uses the Vietnam calendar day around UTC midnight', () => {
    expect(
      vietnamSnapshotDate(new Date('2026-10-14T18:30:00.000Z')).toISOString(),
    ).toBe('2026-10-15T00:00:00.000Z');
  });
});
