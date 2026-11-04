/**
 * Inbox DTOs expose status; account-list DTOs also expose connected.
 * "reconnecting" counts as connected here: actions must keep working while the
 * socket is reconnecting, only truly offline/disconnected accounts should block them.
 */
export function resolveZaloConnected(account: { connected?: boolean; status?: string | null }): boolean {
  if (typeof account.connected === "boolean") return account.connected;
  if (typeof account.status !== "string") return false;
  const status = account.status.toLowerCase();
  return status === "connected" || status === "reconnecting";
}
