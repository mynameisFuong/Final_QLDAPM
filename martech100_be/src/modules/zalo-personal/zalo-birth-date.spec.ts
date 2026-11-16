import { normalizeZaloBirthDate } from './zalo-birth-date';

describe('normalizeZaloBirthDate', () => {
  it('normalizes a full public birthday and identifies Unix seconds', () => {
    expect(normalizeZaloBirthDate(946684800, '1/1/2000')).toEqual({
      dateOfBirth: '2000-01-01',
      dateOfBirthText: '01/01/2000',
      dateOfBirthPrecision: 'FULL_DATE',
      dateOfBirthTimestamp: 946684800,
      dateOfBirthTimestampUnit: 'UNIX_SECONDS',
    });
  });

  it('preserves a private year instead of deriving it from the timestamp', () => {
    expect(normalizeZaloBirthDate(946684800, '29/2')).toEqual({
      dateOfBirth: '29/02',
      dateOfBirthText: '29/02',
      dateOfBirthPrecision: 'DAY_MONTH',
      dateOfBirthTimestamp: 946684800,
      dateOfBirthTimestampUnit: 'UNIX_SECONDS',
    });
  });

  it('returns unavailable for empty or invalid provider values', () => {
    expect(normalizeZaloBirthDate(0, '')).toEqual({
      dateOfBirth: null,
      dateOfBirthText: null,
      dateOfBirthPrecision: 'UNAVAILABLE',
      dateOfBirthTimestamp: null,
      dateOfBirthTimestampUnit: null,
    });
    expect(normalizeZaloBirthDate(null, '31/2/2000').dateOfBirth).toBeNull();
    expect(normalizeZaloBirthDate(946684800, '').dateOfBirth).toBeNull();
    expect(
      normalizeZaloBirthDate(946684800, '1/1/9999').dateOfBirth,
    ).toBeNull();
  });
});
