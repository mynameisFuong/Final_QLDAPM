import "server-only";

/**
 * `x-forwarded-for` can be a comma-separated chain (one entry per proxy hop);
 * the first entry is the original client. Falls back to `x-real-ip`.
 *
 * When there is no reverse proxy at all (e.g. local dev, or a self-hosted
 * deployment exposed directly), Next.js's own request handling already fills
 * in `x-forwarded-for` from the raw TCP connection before any route code
 * runs, so this still resolves to a real address rather than null.
 */
export function getClientIp(incomingHeaders: Headers): string | null {
  const xForwardedFor = incomingHeaders.get("x-forwarded-for");
  if (xForwardedFor) {
    return xForwardedFor.split(",")[0].trim();
  }
  return incomingHeaders.get("x-real-ip");
}
