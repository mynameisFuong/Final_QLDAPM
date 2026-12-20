import { redirect } from "next/navigation";
import type { Platform } from "./connection-sources";

export type ConnectionQuery = Record<string, string | string[] | undefined>;

export function redirectToConnections(platform: Platform, query: ConnectionQuery): never {
  const params = new URLSearchParams({ platform, manage: platform });
  for (const [key, value] of Object.entries(query)) {
    if (key === "platform" || key === "manage" || value === undefined) continue;
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
  }
  redirect(`/platforms/connections?${params}`);
}
