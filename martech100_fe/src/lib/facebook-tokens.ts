import "server-only";

import { fetchFromApi } from "@/lib/api-server";

/**
 * Resolves the Facebook access token for the signed-in user.
 *
 * This used to read the FACEBOOK_GRAPH_API_TOKEN env var, which meant every
 * user of the app shared one hardcoded Facebook identity. Tokens now live in
 * the backend database (encrypted, one row per user), so this asks the
 * backend for the caller's own token instead.
 *
 * Throws ApiAuthError with code FACEBOOK_TOKEN_EXPIRED when the user has no
 * linked account or their token has expired — route handlers surface that as
 * a 401 so the UI can prompt a reconnect.
 */
export async function getFacebookAccessToken(): Promise<string> {
  const { accessToken } = await fetchFromApi<{ accessToken: string }>(
    "/facebook/token/access-token",
  );
  return accessToken;
}

/**
 * Resolves the PAGE's own access token (distinct from the user token above)
 * — what the Send API's `/me/messages` actually needs to act as that page.
 * Backend gates this behind the same `canReplyMessage` permission check as
 * actually sending, so a caller without that permission gets a 403 here
 * rather than being handed the token.
 */
export async function getFacebookPageAccessToken(pageId: string): Promise<string> {
  const { accessToken } = await fetchFromApi<{ accessToken: string }>(
    `/facebook/token/pages/${encodeURIComponent(pageId)}/access-token`,
  );
  return accessToken;
}
