import { NextResponse } from "next/server";
import {
  apiErrorResponse,
  fetchFromApi,
  isBackendRouteMissing,
} from "@/lib/api-server";

/** The nicks the inbox can filter by and reply as. */
export async function GET() {
  try {
    const result = await fetchFromApi("/inbox/zalo/accounts");
    return NextResponse.json(result);
  } catch (error) {
    // Same reasoning as the conversation list: this endpoint returns an empty
    // array for a user with no nick, so a 404 can only mean the backend has
    // no Zalo inbox routes yet.
    if (isBackendRouteMissing(error)) {
      return NextResponse.json({
        accounts: [],
        limit: 0,
        inboxUnavailable: true,
      });
    }
    return (
      apiErrorResponse(error) ??
      NextResponse.json(
        { error: "Không lấy được danh sách nick Zalo." },
        { status: 500 },
      )
    );
  }
}
