import { NextResponse } from "next/server";
import { ApiAuthError, apiErrorResponse, fetchFromApi } from "@/lib/api-server";
import { matchesCustomerIdentity, type CustomerContext, type CustomerProfile } from "@/app/workspace/zalo/zalo-customer-data";

export async function GET(request: Request, { params }: { params: Promise<{ conversationId: string }> }) {
  const { conversationId } = await params;
  const init = { signal: request.signal };
  try {
    // Resolve the conversation through the existing ACL first, never trust a client account/user pair.
    const conversation = await fetchFromApi<{ threadType: string; threadId: string; account: { accountId: string } }>(`/inbox/zalo/conversations/${encodeURIComponent(conversationId)}`, init);
    if (conversation.threadType !== "USER") return NextResponse.json({ error: "Hồ sơ CRM chỉ dành cho hội thoại cá nhân." }, { status: 400 });
    let profile: CustomerProfile | null = null;
    let completed = false;
    // Existing API has no identity lookup GET. Paginate exact identity matching without creating/linking profiles.
    for (let page = 1; page <= 20; page++) {
      const listing = await fetchFromApi<{ items: CustomerProfile[]; total: number }>(`/crm/profiles?channel=ZALO&limit=100&page=${page}`, init);
      profile = listing.items.find((item) => matchesCustomerIdentity(item, conversation.account.accountId, conversation.threadId)) ?? null;
      if (profile || page * 100 >= listing.total) { completed = true; break; }
    }
    if (!completed) return NextResponse.json({ error: "Phạm vi CRM quá lớn để tra cứu đầy đủ. Cần API tra cứu theo định danh Zalo." }, { status: 503 });
    const result: CustomerContext = { profile, assignee: null, notes: null, interactions: null, errors: [] };
    if (profile) {
      const id = encodeURIComponent(profile.id);
      const reads = await Promise.allSettled([
        fetchFromApi<NonNullable<CustomerContext["notes"]>>(`/crm/profiles/${id}/notes?limit=20&page=1`, init),
        fetchFromApi<NonNullable<CustomerContext["interactions"]>>(`/crm/profiles/${id}/interactions?limit=20`, init),
        fetchFromApi<{ id: string; username: string }[]>("/crm/profiles/assignees", init),
      ]);
      for (const read of reads) {
        if (read.status === "rejected" && read.reason instanceof ApiAuthError && [401, 403].includes(read.reason.status)) throw read.reason;
      }
      const [notes, interactions, assignees] = reads;
      if (notes.status === "fulfilled") result.notes = notes.value;
      if (interactions.status === "fulfilled") result.interactions = interactions.value;
      if (assignees.status === "fulfilled") result.assignee = assignees.value.find((user) => user.id === profile.assignedTo)?.username ?? null;
      reads.forEach((read, index) => { if (read.status === "rejected") result.errors.push(["Chưa tải được ghi chú CRM.", "Chưa tải được lịch sử tương tác.", "Chưa tải được nhân viên phụ trách."][index]); });
    }
    return NextResponse.json(result, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiErrorResponse(error) ?? NextResponse.json({ error: "Không tải được hồ sơ CRM." }, { status: 500 });
  }
}
