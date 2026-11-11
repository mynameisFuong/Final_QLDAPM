import { ApiError } from "@/lib/api-client";
import { EventStreamError } from "@/lib/sse-client";
import type { BulkCampaign } from "@/services/zaloBulkMessaging";

export const errorMessage = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Không thể thực hiện yêu cầu. Vui lòng thử lại.";

export const isFinished = (status: string) =>
  status === "COMPLETED" || status === "CANCELLED";

export const isSettled = (campaign: BulkCampaign) =>
  isFinished(campaign.status) && !campaign.inFlight;

export const isAuthFailure = (error: unknown) =>
  (error instanceof ApiError || error instanceof EventStreamError) &&
  [401, 403, 404].includes(error.status ?? 0);
