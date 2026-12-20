import "server-only";

/** The ingress proxy must overwrite client-supplied forwarding headers. */
export function getClientIp(incomingHeaders: Headers): string | null {
  const forwarded = incomingHeaders.get("x-forwarded-for")
    ?.split(",").map((value) => value.trim()).find(Boolean);
  return forwarded || incomingHeaders.get("x-real-ip")?.trim() || null;
}

/** Copy browser attribution only; never copy cookies or other credentials. */
export function getClientAttributionHeaders(incomingHeaders: Headers): Record<string, string> {
  const ip = getClientIp(incomingHeaders);
  const userAgent = incomingHeaders.get("user-agent");
  return {
    ...(ip ? { "X-Forwarded-For": ip } : {}),
    ...(userAgent ? { "User-Agent": userAgent } : {}),
  };
}
