import { NextResponse } from "next/server";
import { requestFacebookBackend } from "@/lib/facebook-backend";

export type WorkspaceFacebookConnection = {
  userId: string;
  username: string;
  email: string;
  facebookUserId: string;
  facebookName: string;
  expiresAt: string | null;
};

function normalizeConnections(data: unknown): WorkspaceFacebookConnection[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as Record<string, unknown>;
    const userId = record.userId;
    const facebookUserId = record.facebookUserId;
    const facebookName = record.facebookName;
    if (
      typeof userId !== "string" ||
      typeof facebookUserId !== "string" ||
      typeof facebookName !== "string"
    ) {
      return [];
    }
    return [
      {
        userId,
        username: typeof record.username === "string" ? record.username : "",
        email: typeof record.email === "string" ? record.email : "",
        facebookUserId,
        facebookName,
        expiresAt:
          typeof record.expiresAt === "string" ? record.expiresAt : null,
      },
    ];
  });
}

export async function GET() {
  const result = await requestFacebookBackend(
    "/api/v1/facebook/connections",
    "GET",
  );

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    { connections: normalizeConnections(result.data) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
