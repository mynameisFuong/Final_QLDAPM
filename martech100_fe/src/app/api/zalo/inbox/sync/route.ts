import { NextResponse, type NextRequest } from "next/server";
import {
  apiErrorResponse,
  fetchFromApi,
  isBackendRouteMissing,
} from "@/lib/api-server";

/**
 * Re-pulls each nick's conversations and history from Zalo — 1-1 chats and
 * groups both, by walking the same websocket sync channel the Zalo client
 * uses.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    accountId?: unknown;
  };
  const accountId =
    typeof body.accountId === "string" && body.accountId.trim()
      ? body.accountId.trim()
      : undefined;

  try {
    const result = await fetchFromApi("/inbox/zalo/sync", {
      method: "POST",
      body: JSON.stringify(accountId ? { accountId } : {}),
    });
    return NextResponse.json(result);
  } catch (error) {
    if (isBackendRouteMissing(error)) {
      return NextResponse.json(
        {
          error:
            "Máy chủ chưa có API đồng bộ Zalo. Hãy build lại và khởi động lại backend.",
        },
        { status: 503 },
      );
    }
    return (
      apiErrorResponse(error) ??
      NextResponse.json(
        { error: "Không đồng bộ được tin nhắn Zalo." },
        { status: 500 },
      )
    );
  }
}
