import { NextResponse } from "next/server";
import { apiErrorResponse, fetchFromApi } from "@/lib/api-server";

type FacebookLinkStatus = {
  connected: boolean;
  fbUserId: string | null;
  name: string | null;
  email: string | null;
  expiresAt: string | null;
  isValid: boolean;
  isExpired: boolean;
  daysUntilExpiry: number | null;
};

/**
 * Backs the legacy /channels/tokens screen.
 *
 * Tokens are no longer read from env vars, so there is nothing to mask or
 * probe here any more — this reports the link status the backend holds in the
 * database. The Settings page (/settings) is the richer replacement for this
 * screen; this route stays so the old page keeps working.
 */
export async function GET() {
  try {
    const status = await fetchFromApi<FacebookLinkStatus>("/settings/facebook");

    if (!status.connected) {
      return NextResponse.json({
        tokens: [
          {
            id: "user",
            label: "Facebook của bạn",
            source: "database",
            maskedToken: null,
            valid: false,
            error: "Chưa liên kết tài khoản Facebook. Vào Cài đặt để kết nối.",
          },
        ],
      });
    }

    return NextResponse.json({
      tokens: [
        {
          id: "user",
          label: "Facebook của bạn",
          source: "database",
          // The token itself never leaves the backend, so there is nothing to mask.
          maskedToken: null,
          valid: status.isValid,
          accountName: status.name ?? undefined,
          expiresAt: status.expiresAt,
          daysUntilExpiry: status.daysUntilExpiry,
          error: status.isExpired
            ? "Token đã hết hạn. Vào Cài đặt để kết nối lại."
            : undefined,
        },
      ],
    });
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json(
        { error: "Không lấy được trạng thái token." },
        { status: 500 },
      )
    );
  }
}
