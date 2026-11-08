import { FbPagePost, FbPostAttachment } from './insights.types';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Pulls a post's media out as plain links — photo URLs for an image (or
 * every photo in an album), the attachment's own permalink for a video.
 * Nothing is downloaded or re-hosted.
 */
export function extractPostMedia(post: FbPagePost): {
  imageUrls: string[];
  videoUrl: string | null;
} {
  const attachment = post.attachments?.data?.[0];
  if (!attachment) {
    return { imageUrls: [], videoUrl: null };
  }

  const items: FbPostAttachment[] = attachment.subattachments?.data?.length
    ? attachment.subattachments.data
    : [attachment];

  const imageUrls = items
    .filter((item) => item.media_type === 'photo')
    .map((item) => item.media?.image?.src)
    .filter((src): src is string => Boolean(src));

  const videoUrl =
    items.find((item) => item.media_type === 'video')?.url ?? null;

  return { imageUrls, videoUrl };
}

/** Strips the time part, keeping the calendar date at UTC midnight. */
export function toUtcDate(value: Date | string): Date {
  const date = typeof value === 'string' ? new Date(value) : value;
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

/** `YYYY-MM-DD`, which is what both the Marketing API and our DTOs use. */
export function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MS_PER_DAY);
}

export function daysBetween(from: Date, to: Date): number {
  return Math.round(
    (toUtcDate(to).getTime() - toUtcDate(from).getTime()) / MS_PER_DAY,
  );
}

export function eachDay(from: Date, to: Date): Date[] {
  const days: Date[] = [];
  for (let day = toUtcDate(from); day <= toUtcDate(to); day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

/** Unix seconds — the unit the Graph API `since`/`until` parameters take. */
export function toUnixSeconds(date: Date): number {
  return Math.floor(date.getTime() / 1000);
}

/**
 * Splits [from, to] into windows of at most `maxDays`.
 *
 * "Only 90 days of insights can be viewed at one time when using the since
 * and until parameters."
 * https://developers.facebook.com/docs/graph-api/reference/v26.0/insights
 */
export function splitRange(
  from: Date,
  to: Date,
  maxDays: number,
): Array<{ since: Date; until: Date }> {
  const windows: Array<{ since: Date; until: Date }> = [];
  let since = toUtcDate(from);
  const end = toUtcDate(to);

  while (since <= end) {
    const until = addDays(since, maxDays - 1);
    windows.push({ since, until: until > end ? end : until });
    since = addDays(until, 1);
  }

  return windows;
}

/**
 * Resolves the calendar day a `period=day` datapoint describes.
 *
 * Facebook stamps such a datapoint with the *start of the next day* in the
 * page's own timezone (`2026-09-30T07:00:00+0000` for a PDT page means the
 * day that just ended, 2026-09-29). The literal date part of the string is
 * therefore already in the page's timezone — take it and step back
 * `shiftDays` days rather than re-deriving an offset we were never told.
 */
export function insightDateFromEndTime(endTime: string, shiftDays = 1): Date {
  const datePart = endTime.slice(0, 10);
  const [year, month, day] = datePart.split('-').map(Number);
  return addDays(new Date(Date.UTC(year, month - 1, day)), -shiftDays);
}

/** Coerces a Graph API value (often a numeric string) to a finite number. */
export function toNumber(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Guards every ratio we store: no NaN, no Infinity, no division by zero. */
export function safeRatio(numerator: number, denominator: number): number {
  if (!denominator) {
    return 0;
  }
  const ratio = numerator / denominator;
  return Number.isFinite(ratio) ? ratio : 0;
}

/** Runs `worker` over `items` with at most `concurrency` in flight. */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;

  const runners = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      while (cursor < items.length) {
        const index = cursor++;
        results[index] = await worker(items[index]);
      }
    },
  );

  await Promise.all(runners);
  return results;
}
