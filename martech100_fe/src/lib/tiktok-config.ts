import "server-only";

export function getTikTokAppUrl(pathname: string, requestUrl: string) {
  const configuredRedirectUri = process.env.TIKTOK_REDIRECT_URI?.trim();
  if (configuredRedirectUri) {
    try {
      return new URL(pathname, new URL(configuredRedirectUri).origin);
    } catch {
      // Backend validates OAuth settings; fall back to the current frontend origin.
    }
  }
  return new URL(pathname, requestUrl);
}
