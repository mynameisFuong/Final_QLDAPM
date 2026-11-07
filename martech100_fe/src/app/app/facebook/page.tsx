import { redirect } from "next/navigation";

/**
 * Backward-compatible redirect shim.
 *
 * The backend's Facebook OAuth flow (`martech100_be` config
 * `facebook.resultRedirectUri`) redirects the user's browser back to
 * `/settings/facebook?connected=true|error=...` after completing the OAuth
 * handshake. That URL is an external integration contract baked into backend
 * env config, so this route must keep existing while forwarding to the new
 * canonical settings location.
 */
export default async function FacebookSettingsRedirectPage({
  searchParams,
}: PageProps<"/settings/facebook">) {
  const query = await searchParams;

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const v of value) params.append(key, v);
    } else {
      params.append(key, value);
    }
  }

  const queryString = params.toString();
  redirect(
    queryString
      ? `/workspace/facebook/settings?${queryString}`
      : "/workspace/facebook/settings"
  );
}
