import type { NextRequest } from "next/server";
import { forwardZaloIntegrationRequest } from "@/lib/zalo-integration-backend";

type RouteContext = { params: Promise<{ accountId: string }> };

export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { accountId } = await params;
  return forwardZaloIntegrationRequest(
    `/integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}`,
    "GET",
  );
}

export async function DELETE(_request: NextRequest, { params }: RouteContext) {
  const { accountId } = await params;
  return forwardZaloIntegrationRequest(
    `/integrations/zalo-personal/accounts/${encodeURIComponent(accountId)}`,
    "DELETE",
  );
}
