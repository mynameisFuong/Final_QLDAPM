const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Prisma maps MySQL DATE to a UTC-midnight Date object. */
export function vietnamSnapshotDate(capturedAt: Date): Date {
  const vietnamTime = new Date(capturedAt.getTime() + VIETNAM_OFFSET_MS);
  return new Date(vietnamTime.toISOString().slice(0, 10));
}
