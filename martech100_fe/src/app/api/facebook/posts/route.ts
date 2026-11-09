import { type NextRequest } from "next/server";
import { GET as getStoredPosts } from "@/app/api/insights/posts/route";

// Keep the legacy endpoint used by the combined report, backed by the same
// persisted Facebook posts as the team's /api/insights/posts route.
export function GET(request: NextRequest) {
  return getStoredPosts(request);
}
