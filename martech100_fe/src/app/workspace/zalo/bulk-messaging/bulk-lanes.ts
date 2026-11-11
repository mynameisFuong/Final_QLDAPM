import type { BulkAction, CampaignStatus } from "@/services/zaloBulkMessaging";

export const optimisticStatus: Record<BulkAction, CampaignStatus> = {
  start: "RUNNING",
  resume: "RUNNING",
  pause: "PAUSED",
  cancel: "CANCELLING",
};
