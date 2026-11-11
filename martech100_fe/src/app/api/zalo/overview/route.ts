import { NextResponse, type NextRequest } from "next/server";
import { apiErrorResponse, ApiAuthError, fetchFromApi } from "@/lib/api-server";
import { validRange, uniqueConversations, type OverviewAccount, type OverviewConversation, type OverviewResult, type PerformanceEmployee } from "@/app/workspace/zalo/overview/overview-data";

export async function GET(request: NextRequest) {
  const range = { from: request.nextUrl.searchParams.get("from") ?? "", to: request.nextUrl.searchParams.get("to") ?? "" };
  if (!validRange(range)) {
    return NextResponse.json({ error: "Khoảng ngày phải hợp lệ, theo thứ tự và không vượt quá 366 ngày." }, { status: 400 });
  }
  const rankingQuery = new URLSearchParams({ period: "custom", ...range, timezone: "Asia/Ho_Chi_Minh", channel: "ZALO", page: "1", limit: "100" });
  const results = await Promise.allSettled([
    fetchFromApi<{ conversations: OverviewConversation[] }>("/inbox/zalo/conversations", { signal: request.signal }),
    fetchFromApi<{ accounts: OverviewAccount[] }>("/inbox/zalo/accounts", { signal: request.signal }),
    fetchFromApi<{ customersByChannel: { ZALO: number } }>("/crm/profiles/stats", { signal: request.signal }),
    fetchFromApi<{ items: PerformanceEmployee[]; total: number }>(`/crm/employee-performance/ranking?${rankingQuery}`, { signal: request.signal }),
  ]);
  // Never turn an expired session or denied resource into an empty dataset.
  for (const result of results) {
    if (result.status === "rejected" && result.reason instanceof ApiAuthError && [401, 403].includes(result.reason.status)) {
      return apiErrorResponse(result.reason)!;
    }
  }
  const [inbox, accounts, customers, ranking] = results;
  const errors: OverviewResult["errors"] = {};
  const keys = ["inbox", "accounts", "customers", "ranking"] as const;
  results.forEach((result, index) => {
    if (result.status === "rejected") errors[keys[index]] = result.reason instanceof Error ? result.reason.message : "Không tải được dữ liệu. Vui lòng thử lại.";
  });
  const result: OverviewResult = {
    range,
    conversations: inbox.status === "fulfilled" && Array.isArray(inbox.value.conversations) ? uniqueConversations(inbox.value.conversations) : null,
    accounts: accounts.status === "fulfilled" && Array.isArray(accounts.value.accounts) ? accounts.value.accounts : null,
    customers: customers.status === "fulfilled" && Number.isFinite(customers.value.customersByChannel?.ZALO) ? customers.value.customersByChannel.ZALO : null,
    ranking: ranking.status === "fulfilled" && Array.isArray(ranking.value.items) ? ranking.value.items : null,
    rankingTotal: ranking.status === "fulfilled" ? ranking.value.total : null,
    errors,
  };
  return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
}
