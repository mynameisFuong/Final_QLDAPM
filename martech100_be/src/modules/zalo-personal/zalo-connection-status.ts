import type { ZaloPersonalConnectionState } from './zalo-personal.connector';

/**
 * ONE RULE, SHARED BY EVERY ZALO SURFACE: `RECONNECTING` IS NOT AN ERROR.
 *
 * A nick sits in `RECONNECTING` while a login is in flight — after a process
 * restart, after a dropped socket, or while the connector's recovery policy
 * is retrying. Nothing is broken and nothing needs the user: the state
 * resolves on its own, usually within a few seconds.
 *
 * So no request may be failed *because* a nick is `RECONNECTING`:
 *
 *  - Read paths (lists, conversations, dashboards, state) serve what is
 *    stored and report the status; they never throw.
 *  - Write paths (send, react, recall, group mutations, friend requests,
 *    bulk dispatch) wait out the reconnect — see `ZALO_RECONNECT_GRACE_MS`
 *    and `ZaloPersonalConnectionManager.awaitConnectedRuntime` — and then
 *    run normally. The wait happens at the one choke point where a live
 *    `api` handle is actually needed, so every caller inherits it.
 *
 * A request still fails when the nick is genuinely unusable — `EXPIRED`,
 * `ERROR`, `AUTH_REQUIRED`, `DISCONNECTED`, or a reconnect that has not
 * finished by the end of the grace window. In that last case the failure
 * reports the real underlying state, not "reconnecting".
 *
 * Treat this module as the only place that decides what "usable" means; do
 * not re-spell `status === 'CONNECTED'` inline anywhere in Zalo code.
 */
export const ZALO_USABLE_STATUSES = ['CONNECTED', 'RECONNECTING'] as const;

/** Transient states that resolve by themselves and must never read as a failure. */
export const ZALO_TRANSIENT_STATUSES = ['RECONNECTING'] as const;

/**
 * How long a write path waits for an in-flight reconnect before giving up.
 * Matching the connector's own 20s login timeout would leave HTTP requests
 * hanging, so this is deliberately shorter: a reconnect slower than this is
 * reported on its real state by the next request instead.
 */
export const ZALO_RECONNECT_GRACE_MS = 20_000;

/** Poll interval while waiting out a reconnect. */
export const ZALO_RECONNECT_POLL_MS = 250;

/**
 * True when a nick may be used for work — connected, or reconnecting and
 * therefore about to be connected. The single predicate every Zalo guard
 * should call instead of comparing against `'CONNECTED'`.
 */
export function isZaloStatusUsable(status: string | null | undefined): boolean {
  return (
    typeof status === 'string' &&
    (ZALO_USABLE_STATUSES as readonly string[]).includes(status.toUpperCase())
  );
}

/** True while a login is in flight — the caller should wait, not fail. */
export function isZaloStatusReconnecting(
  status: string | null | undefined,
): boolean {
  return (
    typeof status === 'string' &&
    (ZALO_TRANSIENT_STATUSES as readonly string[]).includes(
      status.toUpperCase(),
    )
  );
}

/** Narrowing helper for runtime states held in memory. */
export function isZaloStateUsable(
  state: ZaloPersonalConnectionState | undefined,
): boolean {
  return isZaloStatusUsable(state);
}

export const zaloReconnectDelay = (ms = ZALO_RECONNECT_POLL_MS) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
