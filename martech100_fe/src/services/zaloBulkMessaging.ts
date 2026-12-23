"use client";

import type { ZaloPersonalAccount } from "@/services/integrations";
import { apiFetch } from "@/lib/api-client";
import { appendAccessToken, getToken } from "@/lib/auth-token-store";

export const ZALO_BULK_PATH = "/api/zalo/bulk-campaigns";
export type CampaignStatus =
  | "DRAFT"
  | "SCHEDULED"
  | "RUNNING"
  | "PAUSED"
  | "CANCELLING"
  | "COMPLETED"
  | "CANCELLED";
export type RecipientStatus =
  | "PENDING"
  | "PROCESSING"
  | "SUCCESS"
  | "NOT_FOUND"
  | "SEARCH_RESTRICTED"
  | "CANNOT_MESSAGE"
  | "SELF_SEND"
  | "UNVERIFIED"
  | "CONNECTION_ERROR"
  | "UNKNOWN_ERROR"
  | "SKIPPED"
  | "CANCELLED";
export type MessageStatus =
  "PENDING" | "SENDING" | "SENT" | "REJECTED" | "UNKNOWN" | "SKIPPED";

export type BulkAction = "start" | "pause" | "resume" | "cancel";

export const RECIPIENT_PAGE_SIZE = 50;
export const MESSAGE_PAGE_SIZE = 50;
export const CAMPAIGN_PAGE_SIZE = 50;

export type MessageKind = "TEXT" | "IMAGE";

export interface BulkLane {
  id: string;
  accountId: string;
  accountName: string | null;
  status: CampaignStatus;
  pauseReason: string | null;
  lastErrorCode: string | null;
  inFlight: boolean;
  total: number;
  counts: Partial<Record<RecipientStatus, number>>;
  messageCounts: Partial<Record<MessageStatus, number>>;
  imageCounts: Partial<Record<MessageStatus, number>>;
  progress: {
    processed: number;
    remaining: number;
    percent: number;
    sentMessages: number;
  };
}

export interface BulkCampaignItem {
  id: string;
  /** The campaign's first nick; kept for responses that predate lanes. */
  accountId: string;
  /** Every nick the campaign runs on — one lane each. */
  accountIds?: string[];
  name: string;
  status: CampaignStatus;
  total: number;
  pauseReason: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface BulkCampaign extends BulkCampaignItem {
  counts: Partial<Record<RecipientStatus, number>>;
  messageCounts: Partial<Record<MessageStatus, number>>;
  imageCounts?: Partial<Record<MessageStatus, number>>;
  accountIds?: string[];
  lanes?: BulkLane[];
  messageOrder: number[];
  intervalMs: number;
  inFlight: boolean;
  workerEnabled: boolean;
  nextActionAt: string;
  lastEventId: string;
  revision: number;
  progress: {
    processed: number;
    remaining: number;
    percent: number;
    sentMessages: number;
    sentImages?: number;
    totalMessages: number;
  };
}

export interface BulkRecipient {
  id: string;
  laneId?: string;
  rowNumber: number;
  phone: string;
  displayName: string | null;
  status: RecipientStatus;
  errorCode: string | null;
  providerCode: string | null;
  errorDetail: string | null;
  lookupAttempts: number;
  totalMessages: number;
  sentMessages: number;
}

export interface BulkMessage {
  id: string;
  position: number;
  sourceColumn: number;
  kind?: MessageKind;
  assetId?: string | null;
  content: string;
  status: MessageStatus;
  providerMessageId: string | null;
  errorCode: string | null;
  errorDetail: string | null;
}

export interface BulkPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const timeout = AbortSignal.timeout(
    path === "" && init?.method === "POST" ? 120_000 : 15_000,
  );
  const response = await apiFetch<T | { data: T }>(`${ZALO_BULK_PATH}${path}`, {
    ...init,
    signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
  });
  if (response && typeof response === "object" && "data" in response)
    return response.data;
  return response as T;
}

export const listBulkAccounts = (signal?: AbortSignal, orgId?: string) => request<{ accounts: ZaloPersonalAccount[]; limit: number }>("/accounts", { signal, headers: orgId ? { "X-Zalo-Org": orgId } : undefined });

export const listBulkCampaigns = (page: number, signal?: AbortSignal) =>
  request<BulkPage<BulkCampaignItem>>(
    `?page=${page}&limit=${CAMPAIGN_PAGE_SIZE}`,
    { signal },
  );
export const getBulkCampaign = (id: string, signal?: AbortSignal) =>
  request<BulkCampaign>(`/${encodeURIComponent(id)}`, { signal });
export const getBulkRecipients = (
  id: string,
  page: number,
  signal?: AbortSignal,
) =>
  request<BulkPage<BulkRecipient>>(
    `/${encodeURIComponent(id)}/recipients?page=${page}&limit=${RECIPIENT_PAGE_SIZE}&includeMessages=false`,
    { signal },
  );
export const getBulkMessages = (
  id: string,
  recipientId: string,
  page: number,
  signal?: AbortSignal,
) =>
  request<BulkPage<BulkMessage>>(
    `/${encodeURIComponent(id)}/recipients/${encodeURIComponent(recipientId)}/messages?page=${page}&limit=${MESSAGE_PAGE_SIZE}`,
    { signal },
  );
export interface ImportSkipped {
  count: number;
  duplicates: number;
  invalid: number;
}

export interface ImportImages {
  unique: number;
  references: number;
  ignored: number;
}

export interface ImportResult {
  campaign: BulkCampaign;
  deduplicated: boolean;
  skipped?: ImportSkipped;
  images?: ImportImages;
}

export const bulkAssetUrl = (campaignId: string, assetId: string) =>
  appendAccessToken(
    `${ZALO_BULK_PATH}/${encodeURIComponent(campaignId)}/assets/${encodeURIComponent(assetId)}`,
  );

export const importBulkCampaign = (body: FormData, signal?: AbortSignal, orgId?: string) =>
  request<ImportResult>("", {
    headers: orgId ? { "X-Zalo-Org": orgId } : undefined,
    method: "POST",
    body,
    signal,
  });
export const updateBulkCampaign = (
  id: string,
  action: BulkAction,
  signal?: AbortSignal,
) =>
  request<BulkCampaign>(`/${encodeURIComponent(id)}/${action}`, {
    method: "POST",
    signal,
  });

export async function downloadBulkWorkbook(
  path: string,
  filename: string,
  signal?: AbortSignal,
) {
  const token = getToken();
  const response = await fetch(`${ZALO_BULK_PATH}${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(180_000)])
      : AbortSignal.timeout(180_000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const detail = payload?.message ?? payload?.error;
    throw new Error(
      Array.isArray(detail)
        ? detail.join(" ")
        : typeof detail === "string"
          ? detail
          : "Không thể tải tệp Excel.",
    );
  }
  const blob = await response.blob();
  if (signal?.aborted) return;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
