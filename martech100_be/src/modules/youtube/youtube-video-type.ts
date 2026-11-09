/** Data API does not expose a reliable Shorts flag or public aspect ratio. */
export function videoTypeFromDuration(duration?: string | null): 'VIDEO' | 'UNKNOWN' {
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(duration ?? '');
  if (!match) return 'UNKNOWN';
  const seconds = Number(match[1] ?? 0) * 86400 + Number(match[2] ?? 0) * 3600 + Number(match[3] ?? 0) * 60 + Number(match[4] ?? 0);
  return seconds > 180 ? 'VIDEO' : 'UNKNOWN';
}
