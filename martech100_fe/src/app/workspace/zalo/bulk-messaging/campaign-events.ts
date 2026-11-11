import type {
  BulkMessage,
  BulkRecipient,
  MessageStatus,
  RecipientStatus,
} from "@/services/zaloBulkMessaging";

export type CampaignEvent = {
  type: string;
  data: Record<string, unknown>;
};

export type Activity =
  | { kind: "LOOKUP"; rowNumber: number; attempt?: number }
  | { kind: "SEND"; rowNumber: number; sourceColumn?: number; image?: boolean }
  | {
      kind: "RETRY";
      rowNumber: number;
      attempt: number;
      maxAttempts: number;
      retryAt: string;
    }
  | { kind: "BACKOFF"; retryAt: string; code: string };

const text = (value: unknown) => (typeof value === "string" ? value : null);
const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

export const asEventData = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export function patchRecipients(
  rows: BulkRecipient[],
  event: CampaignEvent,
  counted: Set<string>,
): BulkRecipient[] | null {
  const recipientId = text(event.data.recipientId);
  if (!recipientId) return null;
  const index = rows.findIndex((row) => row.id === recipientId);
  if (index < 0) return null;
  const row = rows[index];
  let next: BulkRecipient | null = null;
  switch (event.type) {
    case "LOOKUP_STARTED":
    case "MESSAGE_SENDING":
      if (row.status === "PENDING") next = { ...row, status: "PROCESSING" };
      break;
    case "LOOKUP_RETRY":
      next = {
        ...row,
        status: "PROCESSING",
        errorCode: text(event.data.errorCode),
        providerCode: text(event.data.providerCode),
        errorDetail: text(event.data.errorDetail),
        lookupAttempts: count(event.data.attempt) ?? row.lookupAttempts,
      };
      break;
    case "RECIPIENT_RESOLVED":
      if (row.errorCode || row.errorDetail)
        next = { ...row, errorCode: null, providerCode: null, errorDetail: null };
      break;
    case "MESSAGE_SENT": {
      const messageId = text(event.data.messageId);
      if (messageId && !counted.has(messageId)) {
        counted.add(messageId);
        next = { ...row, sentMessages: row.sentMessages + 1 };
      }
      break;
    }
    case "RECIPIENT_RESULT": {
      const status = text(event.data.status) as RecipientStatus | null;
      if (status)
        next = {
          ...row,
          status,
          errorCode: text(event.data.errorCode),
          providerCode: text(event.data.providerCode),
          errorDetail: text(event.data.errorDetail),
        };
      break;
    }
  }
  if (!next) return null;
  const copy = rows.slice();
  copy[index] = next;
  return copy;
}

export function patchMessages(
  rows: BulkMessage[],
  recipientId: string,
  event: CampaignEvent,
): BulkMessage[] | null {
  if (event.type === "RECIPIENT_RESULT") {
    if (
      text(event.data.recipientId) !== recipientId ||
      text(event.data.status) === "SUCCESS" ||
      !rows.some((row) => row.status === "PENDING")
    )
      return null;
    return rows.map((row) =>
      row.status === "PENDING"
        ? {
            ...row,
            status: "SKIPPED",
            errorCode: "PREVIOUS_STEP_NOT_CONFIRMED",
            errorDetail: null,
          }
        : row,
    );
  }
  const messageId = text(event.data.messageId);
  if (!messageId || !rows.some((row) => row.id === messageId)) return null;
  let patch: Partial<BulkMessage> | null = null;
  switch (event.type) {
    case "MESSAGE_SENDING":
      patch = { status: "SENDING", errorCode: null, errorDetail: null };
      break;
    case "MESSAGE_RESULT": {
      const status = text(event.data.status) as MessageStatus | null;
      if (status)
        patch = {
          status,
          errorCode: text(event.data.errorCode),
          errorDetail: text(event.data.errorDetail),
        };
      break;
    }
    case "MESSAGE_SENT":
      patch = {
        status: "SENT",
        providerMessageId: text(event.data.providerMessageId),
        errorCode: text(event.data.warning),
        errorDetail: null,
      };
      break;
  }
  if (!patch) return null;
  const applied = patch;
  return rows.map((row) => (row.id === messageId ? { ...row, ...applied } : row));
}

export function activityOf(event: CampaignEvent): Activity | null | undefined {
  const rowNumber = count(event.data.rowNumber);
  switch (event.type) {
    case "LOOKUP_STARTED":
      return rowNumber === undefined
        ? undefined
        : { kind: "LOOKUP", rowNumber, attempt: count(event.data.attempt) };
    case "LOOKUP_RETRY": {
      const retryAt = text(event.data.retryAt);
      const attempt = count(event.data.attempt);
      const maxAttempts = count(event.data.maxAttempts);
      return rowNumber === undefined ||
        !retryAt ||
        attempt === undefined ||
        maxAttempts === undefined
        ? undefined
        : { kind: "RETRY", rowNumber, attempt, maxAttempts, retryAt };
    }
    case "BACKOFF": {
      const retryAt = text(event.data.retryAt);
      const code = text(event.data.code);
      return retryAt && code ? { kind: "BACKOFF", retryAt, code } : undefined;
    }
    case "MESSAGE_SENDING":
      return rowNumber === undefined
        ? undefined
        : {
            kind: "SEND",
            rowNumber,
            sourceColumn: count(event.data.sourceColumn),
            image: event.data.kind === "IMAGE",
          };
    case "MESSAGE_SENT":
    case "MESSAGE_RESULT":
    case "RECIPIENT_RESULT":
    case "RECIPIENT_RESOLVED":
    case "PAUSED":
    case "CANCEL_REQUESTED":
    case "CANCELLED":
    case "COMPLETED":
      return null;
    default:
      return undefined;
  }
}

const RECONCILE_EVENTS = new Set([
  "RECIPIENT_RESOLVED",
  "RECIPIENT_RESULT",
  "MESSAGE_SENT",
  "MESSAGE_RESULT",
  "PAUSED",
  "RUNNING",
  "CANCELLED",
  "COMPLETED",
]);

export const needsReconcile = (event: CampaignEvent) =>
  RECONCILE_EVENTS.has(event.type);

export const isTerminalEvent = (event: CampaignEvent) =>
  event.type === "CANCELLED" || event.type === "COMPLETED";

export const compareEventIds = (left: string, right: string) =>
  left.length === right.length
    ? left < right
      ? -1
      : left > right
        ? 1
        : 0
    : left.length < right.length
      ? -1
      : 1;

export const normalizeEventId = (id: string | undefined) =>
  id && /^\d+$/.test(id) ? id.replace(/^0+(?=\d)/, "") : null;

export function sameRecipients(left: BulkRecipient[], right: BulkRecipient[]) {
  return (
    left.length === right.length &&
    left.every((row, index) => {
      const other = right[index];
      return (
        row.id === other.id &&
        row.status === other.status &&
        row.displayName === other.displayName &&
        row.errorCode === other.errorCode &&
        row.providerCode === other.providerCode &&
        row.errorDetail === other.errorDetail &&
        row.lookupAttempts === other.lookupAttempts &&
        row.sentMessages === other.sentMessages &&
        row.totalMessages === other.totalMessages
      );
    })
  );
}

export function sameMessages(left: BulkMessage[], right: BulkMessage[]) {
  return (
    left.length === right.length &&
    left.every((row, index) => {
      const other = right[index];
      return (
        row.id === other.id &&
        row.status === other.status &&
        row.errorCode === other.errorCode &&
        row.errorDetail === other.errorDetail &&
        row.providerMessageId === other.providerMessageId
      );
    })
  );
}
