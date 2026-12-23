import { getToken } from "@/lib/auth-token-store";

export type ZaloPersonalStatus =
  | "disconnected"
  | "connecting"
  | "waiting_for_qr_scan"
  | "connected"
  | "reconnecting"
  | "expired"
  | "error"
  // The backend's more specific status for an EXPIRED nick that still has a
  // stored credential worth retrying — the common case. Missing this from
  // the allow-list used to make the whole accounts list request throw
  // (`unwrapAccount` rejects any status it doesn't recognize), which hid
  // the nick (and its "Kết nối lại" button) entirely.
  | "auth_required";

export interface ZaloPersonalConnection {
  connected: boolean;
  status: ZaloPersonalStatus;
  displayName?: string;
  avatarUrl?: string;
  externalUserId?: string;
}

/**
 * The official Zalo Social API connection (OAuth v4 + PKCE).
 *
 * `configured` is false when this deployment has no Zalo app credentials, in
 * which case there is nothing for the user to do and the card says so rather
 * than offering a button that fails.
 */
export interface ZaloOAuthConnection {
  connected: boolean;
  configured: boolean;
  zaloUserId?: string;
  zaloName?: string;
  avatarUrl?: string;
  expiresAt?: string;
}

/** One linked Zalo nick. A user may hold several. */
export interface ZaloPersonalAccount {
  ownerId?: string;
  ownerName?: string;
  accountId: string;
  statusCheckError?: "TIMEOUT" | "UNAVAILABLE";
  connected: boolean;
  status: ZaloPersonalStatus;
  displayName?: string;
  avatarUrl?: string;
  externalUserId?: string;
  connectedAt?: string;
  lastSeenAt?: string;
  lastSyncedAt?: string;
}

export interface ZaloPersonalAccountList {
  accounts: ZaloPersonalAccount[];
  /** How many nicks this user may keep linked at once. */
  limit: number;
}

export interface ZaloPersonalConnectChallenge {
  /** The nick row this challenge is linking — what the QR flow then polls. */
  accountId: string;
  connectionId: string;
  status: "waiting_for_qr_scan";
  qrCode: string;
  expiresAt: string;
}

const ZALO_PERSONAL_PATH = "integrations/zalo-personal";
const ZALO_OAUTH_PATH = "integrations/zalo-oauth";
const INVALID_RESPONSE_MESSAGE =
  "Dữ liệu kết nối Zalo cá nhân không hợp lệ.";
const CONNECTION_ERROR_MESSAGE =
  "Không thể kết nối Zalo. Vui lòng thử lại.";

const ZALO_PERSONAL_STATUSES = new Set<ZaloPersonalStatus>([
  "disconnected",
  "connecting",
  "waiting_for_qr_scan",
  "connected",
  "reconnecting",
  "expired",
  "error",
  "auth_required",
]);

class ZaloPersonalConnectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZaloPersonalConnectionError";
  }
}

function getSafeErrorMessage(status: number) {
  if (status === 401 || status === 403) {
    return "Phiên đăng nhập không hợp lệ. Vui lòng đăng nhập lại.";
  }

  return CONNECTION_ERROR_MESSAGE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function unwrapData(response: unknown) {
  return isRecord(response) && "data" in response ? response.data : response;
}

function getOptionalString(value: Record<string, unknown>, key: string) {
  const candidate = value[key];
  return typeof candidate === "string" && candidate.trim()
    ? candidate
    : undefined;
}

function isZaloPersonalStatus(value: unknown): value is ZaloPersonalStatus {
  return (
    typeof value === "string" &&
    ZALO_PERSONAL_STATUSES.has(value as ZaloPersonalStatus)
  );
}

function unwrapConnection(response: unknown): ZaloPersonalConnection {
  const connection = unwrapData(response);

  if (
    !isRecord(connection) ||
    typeof connection.connected !== "boolean" ||
    !isZaloPersonalStatus(connection.status)
  ) {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }

  return {
    connected: connection.connected,
    status: connection.status,
    displayName: getOptionalString(connection, "displayName"),
    avatarUrl: getOptionalString(connection, "avatarUrl"),
    externalUserId: getOptionalString(connection, "externalUserId"),
  };
}

function unwrapAccount(response: unknown): ZaloPersonalAccount {
  const account = unwrapData(response);

  if (
    !isRecord(account) ||
    typeof account.accountId !== "string" ||
    typeof account.connected !== "boolean" ||
    !isZaloPersonalStatus(account.status)
  ) {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }

  return {
    accountId: account.accountId,
    ownerId: getOptionalString(account, "ownerId"),
    ownerName: getOptionalString(account, "ownerName"),
    ...(account.statusCheckError === "TIMEOUT" || account.statusCheckError === "UNAVAILABLE"
      ? { statusCheckError: account.statusCheckError }
      : {}),
    connected: account.connected,
    status: account.status,
    displayName: getOptionalString(account, "displayName"),
    avatarUrl: getOptionalString(account, "avatarUrl"),
    externalUserId: getOptionalString(account, "externalUserId"),
    connectedAt: getOptionalString(account, "connectedAt"),
    lastSeenAt: getOptionalString(account, "lastSeenAt"),
    lastSyncedAt: getOptionalString(account, "lastSyncedAt"),
  };
}

function unwrapAccountList(response: unknown): ZaloPersonalAccountList {
  const payload = unwrapData(response);

  if (
    !isRecord(payload) ||
    !Array.isArray(payload.accounts) ||
    typeof payload.limit !== "number"
  ) {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }

  return {
    accounts: payload.accounts.map(unwrapAccount),
    limit: payload.limit,
  };
}

function unwrapConnectChallenge(response: unknown): ZaloPersonalConnectChallenge {
  const challenge = unwrapData(response);

  if (
    !isRecord(challenge) ||
    typeof challenge.accountId !== "string" ||
    typeof challenge.connectionId !== "string" ||
    challenge.status !== "waiting_for_qr_scan" ||
    typeof challenge.qrCode !== "string" ||
    !challenge.qrCode.startsWith("data:image/") ||
    typeof challenge.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(challenge.expiresAt))
  ) {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }

  return {
    accountId: challenge.accountId,
    connectionId: challenge.connectionId,
    status: challenge.status,
    qrCode: challenge.qrCode,
    expiresAt: challenge.expiresAt,
  };
}

async function requestZaloIntegration(
  path: string,
  init?: RequestInit,
): Promise<unknown> {
  let response: Response;
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
  const token = getToken();

  try {
    response = await fetch(`${base}/api/v1/${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...init?.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }

    throw new ZaloPersonalConnectionError(CONNECTION_ERROR_MESSAGE);
  }

  if (!response.ok) {
    throw new ZaloPersonalConnectionError(getSafeErrorMessage(response.status));
  }

  try {
    return await response.json();
  } catch {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }
}

export function getZaloPersonalErrorMessage(error: unknown) {
  return error instanceof ZaloPersonalConnectionError
    ? error.message
    : CONNECTION_ERROR_MESSAGE;
}

export async function getZaloPersonalConnection(signal?: AbortSignal) {
  const response = await requestZaloIntegration(ZALO_PERSONAL_PATH, { signal });
  return unwrapConnection(response);
}

function unwrapOAuthConnection(response: unknown): ZaloOAuthConnection {
  const connection = unwrapData(response);

  if (!isRecord(connection) || typeof connection.connected !== "boolean") {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }

  return {
    connected: connection.connected,
    // Older backends predate the flag; assume configured so the card still
    // offers the connect button rather than claiming a misconfiguration.
    configured:
      typeof connection.configured === "boolean" ? connection.configured : true,
    zaloUserId: getOptionalString(connection, "zaloUserId"),
    zaloName: getOptionalString(connection, "zaloName"),
    avatarUrl: getOptionalString(connection, "avatarUrl"),
    expiresAt: getOptionalString(connection, "expiresAt"),
  };
}

export async function getZaloOAuthConnection(signal?: AbortSignal) {
  const response = await requestZaloIntegration(ZALO_OAUTH_PATH, { signal });
  return unwrapOAuthConnection(response);
}

/** Returns the Zalo consent URL the browser should be sent to. */
export async function startZaloOAuth(signal?: AbortSignal) {
  const response = await requestZaloIntegration(`${ZALO_OAUTH_PATH}/oauth/start`, {
    method: "POST",
    signal,
  });
  const payload = unwrapData(response);
  const authorizationUrl =
    isRecord(payload) && typeof payload.authorizationUrl === "string"
      ? payload.authorizationUrl
      : null;
  // Only ever hand the browser a real Zalo consent URL — never a redirect
  // target chosen by whatever the backend happened to return.
  if (!authorizationUrl?.startsWith("https://oauth.zaloapp.com/")) {
    throw new ZaloPersonalConnectionError(INVALID_RESPONSE_MESSAGE);
  }
  return { authorizationUrl };
}

export async function disconnectZaloOAuth(signal?: AbortSignal) {
  await requestZaloIntegration(ZALO_OAUTH_PATH, { method: "DELETE", signal });
}

export async function listZaloPersonalAccounts(signal?: AbortSignal, orgId?: string) {
  const response = await requestZaloIntegration(`${ZALO_PERSONAL_PATH}/accounts`, {
    headers: orgId ? { "X-Zalo-Org": orgId } : undefined,
    signal,
  });
  return unwrapAccountList(response);
}

export async function getZaloPersonalAccount(
  accountId: string,
  signal?: AbortSignal,
) {
  const response = await requestZaloIntegration(
    `${ZALO_PERSONAL_PATH}/accounts/${encodeURIComponent(accountId)}`,
    { signal },
  );
  return unwrapAccount(response);
}

/** Unlinks one nick, leaving the user's other nicks connected. */
export async function disconnectZaloPersonalAccount(
  accountId: string,
  signal?: AbortSignal,
) {
  await requestZaloIntegration(
    `${ZALO_PERSONAL_PATH}/accounts/${encodeURIComponent(accountId)}`,
    { method: "DELETE", signal },
  );
}

/**
 * Forces an immediate reconnect attempt for one nick (shown as "error" or
 * "expired") instead of waiting for the automatic, event-driven recovery to
 * notice on its own. Fails with a clear message if the stored session is
 * actually dead and the nick needs a fresh QR scan.
 */
export async function reconnectZaloPersonalAccount(
  accountId: string,
  signal?: AbortSignal,
) {
  const response = await requestZaloIntegration(
    `${ZALO_PERSONAL_PATH}/accounts/${encodeURIComponent(accountId)}/reconnect`,
    { method: "POST", signal },
  );
  return unwrapAccount(response);
}

/**
 * Re-pulls name/avatar for an already-connected nick straight from Zalo —
 * for a profile that changed since login, which `reconnectZaloPersonalAccount`
 * won't touch (it no-ops once already connected).
 */
export async function refreshZaloPersonalAccount(
  accountId: string,
  signal?: AbortSignal,
) {
  const response = await requestZaloIntegration(
    `${ZALO_PERSONAL_PATH}/accounts/${encodeURIComponent(accountId)}/refresh`,
    { method: "POST", signal },
  );
  return unwrapAccount(response);
}

export async function connectZaloPersonal(signal?: AbortSignal) {
  const response = await requestZaloIntegration(
    `${ZALO_PERSONAL_PATH}/connect`,
    { method: "POST", signal },
  );
  return unwrapConnectChallenge(response);
}

export async function disconnectZaloPersonal(signal?: AbortSignal) {
  const response = await requestZaloIntegration(ZALO_PERSONAL_PATH, {
    method: "DELETE",
    signal,
  });
  return unwrapConnection(response);
}
