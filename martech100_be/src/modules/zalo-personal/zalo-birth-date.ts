export type ZaloBirthDatePrecision = 'FULL_DATE' | 'DAY_MONTH' | 'UNAVAILABLE';

export type NormalizedZaloBirthDate = {
  dateOfBirth: string | null;
  dateOfBirthText: string | null;
  dateOfBirthPrecision: ZaloBirthDatePrecision;
  dateOfBirthTimestamp: number | null;
  dateOfBirthTimestampUnit: 'UNIX_SECONDS' | null;
};

/**
 * zca-js 2.2.0 exposes `dob` as Unix seconds and `sdob` as the privacy-aware
 * display value (`DD/MM` or `DD/MM/YYYY`). Prefer `sdob` so a hidden year is
 * never inferred from the numeric field.
 */
export function normalizeZaloBirthDate(
  rawTimestamp: unknown,
  rawText: unknown,
): NormalizedZaloBirthDate {
  const timestamp =
    typeof rawTimestamp === 'number' &&
    Number.isInteger(rawTimestamp) &&
    rawTimestamp > 0
      ? rawTimestamp
      : null;
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  const parsedText = parseDisplayDate(text);
  if (parsedText) {
    return {
      ...parsedText,
      dateOfBirthTimestamp: timestamp,
      dateOfBirthTimestampUnit: timestamp ? 'UNIX_SECONDS' : null,
    };
  }

  // Empty/invalid sdob is unavailable. dob can use local midnight and may
  // contain a placeholder year, so it must not reconstruct private data.
  return {
    dateOfBirth: null,
    dateOfBirthText: null,
    dateOfBirthPrecision: 'UNAVAILABLE',
    dateOfBirthTimestamp: timestamp,
    dateOfBirthTimestampUnit: timestamp ? 'UNIX_SECONDS' : null,
  };
}

function parseDisplayDate(
  text: string,
): Pick<
  NormalizedZaloBirthDate,
  'dateOfBirth' | 'dateOfBirthText' | 'dateOfBirthPrecision'
> | null {
  const match = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(text);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = match[3] ? Number(match[3]) : 2000;
  if (match[3] && (year < 1900 || year > new Date().getUTCFullYear()))
    return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  const normalizedDay = String(day).padStart(2, '0');
  const normalizedMonth = String(month).padStart(2, '0');
  if (!match[3]) {
    const display = `${normalizedDay}/${normalizedMonth}`;
    return {
      dateOfBirth: display,
      dateOfBirthText: display,
      dateOfBirthPrecision: 'DAY_MONTH',
    };
  }
  return {
    dateOfBirth: `${match[3]}-${normalizedMonth}-${normalizedDay}`,
    dateOfBirthText: `${normalizedDay}/${normalizedMonth}/${match[3]}`,
    dateOfBirthPrecision: 'FULL_DATE',
  };
}
