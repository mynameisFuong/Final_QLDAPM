import { NextResponse } from "next/server";
import { requestFacebookBackend } from "@/lib/facebook-backend";
import {
  BackendError,
  backendFetch,
  isBackendConfigured,
} from "@/lib/backend-api";

export const dynamic = "force-dynamic";

type SafeFacebookPage = {
  id: string;
  name: string;
  category?: string;
  pictureUrl?: string;
};

type StoredPage = {
  pageId: string;
  pageName: string;
  category?: string;
  avatarUrl?: string;
  isActive: boolean;
};

function getRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getString(
  record: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
    if (typeof value === "number") return String(value);
  }
  return undefined;
}

function getPictureUrl(record: Record<string, unknown>): string | undefined {
  const direct = getString(record, [
    "pictureUrl",
    "picture_url",
    "avatarUrl",
    "avatar_url",
  ]);
  if (direct) return direct;

  if (typeof record.picture === "string" && record.picture.trim()) {
    return record.picture;
  }

  const picture = getRecord(record.picture);
  const pictureData = getRecord(picture?.data);
  return pictureData ? getString(pictureData, ["url"]) : undefined;
}

function normalizePage(value: unknown): SafeFacebookPage | null {
  const record = getRecord(value);
  if (!record) return null;

  const id = getString(record, [
    "id",
    "pageId",
    "page_id",
    "facebookPageId",
    "facebook_page_id",
  ]);
  const name = getString(record, ["name", "pageName", "page_name"]);
  if (!id || !name) return null;

  return {
    id,
    name,
    category: getString(record, ["category", "categoryName", "category_name"]),
    pictureUrl: getPictureUrl(record),
  };
}

function getPages(data: unknown): SafeFacebookPage[] | null {
  let values: unknown = data;
  const root = getRecord(data);
  if (root) {
    const nested = getRecord(root.data);
    const pagesRecord = getRecord(root.pages);
    values = root.pages ?? nested?.pages ?? root.data;
    if (!Array.isArray(values) && pagesRecord) values = pagesRecord.data;
  }

  if (!Array.isArray(values)) return null;
  return values
    .map(normalizePage)
    .filter((page): page is SafeFacebookPage => page !== null);
}

// Fallback from main: active pages already stored in the database.
async function getStoredPages(): Promise<SafeFacebookPage[] | null> {
  if (!isBackendConfigured()) return null;
  try {
    const stored = await backendFetch<StoredPage[]>("insights/pages");
    return stored
      .filter((page) => page.isActive)
      .map((page) => ({
        id: page.pageId,
        name: page.pageName,
        category: page.category,
        pictureUrl: page.avatarUrl,
      }));
  } catch (error) {
    console.warn("[facebook/pages] Database fallback failed", {
      error: error instanceof BackendError ? error.message : String(error),
    });
    return null;
  }
}

function storedPagesResponse(pages: SafeFacebookPage[]) {
  return NextResponse.json(
    { source: "database", pages, paging: { hasPrevious: false, hasNext: false } },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function GET() {
  const result = await requestFacebookBackend(
    "/api/v1/facebook/available-pages",
    "GET",
  );

  if (!result.ok) {
    console.warn("[facebook/pages] Backend request failed", {
      status: result.status,
      error: result.error,
    });
    if (result.status !== 401) {
      const storedPages = await getStoredPages();
      if (storedPages) return storedPagesResponse(storedPages);
    }
    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status, headers: { "Cache-Control": "no-store" } },
    );
  }

  const pages = getPages(result.data);
  if (!pages) {
    console.warn("[facebook/pages] Backend returned an invalid payload", {
      status: result.status,
    });
    const storedPages = await getStoredPages();
    if (storedPages) return storedPagesResponse(storedPages);
    return NextResponse.json(
      {
        error: "INVALID_BACKEND_RESPONSE",
        message: "Backend trả về danh sách Page không hợp lệ.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  console.info("[facebook/pages] Backend response", {
    status: result.status,
    pageCount: pages.length,
  });

  return NextResponse.json(
    { source: "facebook", pages, paging: { hasPrevious: false, hasNext: false } },
    { headers: { "Cache-Control": "no-store" } },
  );
}
