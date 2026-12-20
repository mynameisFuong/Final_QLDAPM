import { redirectToConnections, type ConnectionQuery } from "@/app/platforms/connections/connection-route";

/**
 * Backward-compatible redirect shim.
 *
 * The backend's Facebook OAuth flow (`martech100_be` config
 * `facebook.resultRedirectUri`) redirects the user's browser back to
 * `/settings/facebook?connected=true|error=...` after completing the OAuth
 * handshake. That URL is an external integration contract baked into backend
 * env config, so this route forwards directly to the unified Social Connections
 * manager.
 */
export default async function FacebookSettingsRedirectPage({
  searchParams,
}: {
  searchParams: Promise<ConnectionQuery>;
}) {
  redirectToConnections("facebook", await searchParams);
}
