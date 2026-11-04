import { apiFetch } from "@/lib/api-client";

export type WebhookApp = {
  id: string;
  name: string;
  appId: string;
  appSecret: string;
  createdAt: string;
  updatedAt: string;
  /** Null for a personal app; set when the app is shared with an organization. */
  orgId: string | null;
  organization: { id: string; name: string } | null;
};

export type WebhookAppSummary = WebhookApp & { _count: { webhooks: number } };

export type Webhook = {
  id: string;
  appId: string;
  url: string;
  events: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export type WebhookAppDetail = WebhookApp & { webhooks: Webhook[] };

/** `group` is the heading the backend wants this event listed under. */
export type WebhookEventType = { name: string; group: string; label: string };

export function listWebhookEventTypes() {
  return apiFetch<WebhookEventType[]>("webhook-apps/event-types");
}

export function listMyWebhookApps() {
  return apiFetch<WebhookAppSummary[]>("webhook-apps");
}

/** Pass `orgId` to share the app with an organization the user administers. */
export function createWebhookApp(name: string, orgId?: string) {
  return apiFetch<WebhookApp>("webhook-apps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(orgId ? { name, orgId } : { name }),
  });
}

export function getWebhookApp(appId: string) {
  return apiFetch<WebhookAppDetail>(`webhook-apps/${encodeURIComponent(appId)}`);
}

export function renameWebhookApp(appId: string, name: string) {
  return apiFetch<WebhookApp>(`webhook-apps/${encodeURIComponent(appId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

export function regenerateWebhookAppSecret(appId: string) {
  return apiFetch<WebhookApp>(
    `webhook-apps/${encodeURIComponent(appId)}/regenerate-secret`,
    { method: "POST" },
  );
}

export function deleteWebhookApp(appId: string) {
  return apiFetch<{ id: string; deleted: true }>(
    `webhook-apps/${encodeURIComponent(appId)}`,
    { method: "DELETE" },
  );
}

export function createWebhook(
  appId: string,
  payload: { url: string; events: string[]; isActive?: boolean },
) {
  return apiFetch<Webhook>(`webhook-apps/${encodeURIComponent(appId)}/webhooks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateWebhook(
  appId: string,
  webhookId: string,
  payload: Partial<{ url: string; events: string[]; isActive: boolean }>,
) {
  return apiFetch<Webhook>(
    `webhook-apps/${encodeURIComponent(appId)}/webhooks/${encodeURIComponent(webhookId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

export function deleteWebhook(appId: string, webhookId: string) {
  return apiFetch<{ id: string; deleted: true }>(
    `webhook-apps/${encodeURIComponent(appId)}/webhooks/${encodeURIComponent(webhookId)}`,
    { method: "DELETE" },
  );
}
