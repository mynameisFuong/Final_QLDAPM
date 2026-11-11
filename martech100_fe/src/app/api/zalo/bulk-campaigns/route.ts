import { NextResponse, type NextRequest } from "next/server";
import { apiErrorResponse, fetchFromApi } from "@/lib/api-server";

const endpoint = "/zalo-personal/bulk-campaigns";
const importFields = [
  "requestId",
  "accountId",
  "accountIds",
  "name",
  "messageOrder",
  "intervalMs",
] as const;
const optionalFields = new Set<string>([
  "accountId",
  "accountIds",
  "messageOrder",
  "intervalMs",
]);

export async function GET(request: NextRequest) {
  try {
    const query = new URLSearchParams();
    for (const key of ["page", "limit"]) {
      const value = request.nextUrl.searchParams.get(key);
      if (value) query.set(key, value);
    }
    return NextResponse.json(
      await fetchFromApi(`${endpoint}?${query}`, { signal: request.signal }),
      {
        headers: { "Cache-Control": "private, no-store", Vary: "Cookie" },
      },
    );
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json(
        { error: "Không thể tải chiến dịch gửi tin." },
        { status: 500 },
      )
    );
  }
}

export async function POST(request: NextRequest) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "multipart/form-data"
  ) {
    return NextResponse.json(
      { error: "Cần gửi tệp Excel bằng multipart/form-data." },
      { status: 415 },
    );
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Dữ liệu upload không hợp lệ. Vui lòng chọn lại tệp Excel." },
      { status: 400 },
    );
  }
  const allowed = new Set<string>(["file", ...importFields]);
  for (const key of form.keys()) {
    if (!allowed.has(key) || form.getAll(key).length !== 1) {
      return NextResponse.json(
        { error: "Upload chỉ nhận một file và mỗi trường cấu hình một lần." },
        { status: 400 },
      );
    }
  }
  for (const key of importFields) {
    const value = form.get(key);
    if (optionalFields.has(key) && value === null) continue;
    if (typeof value !== "string") {
      return NextResponse.json(
        { error: `Trường ${key} phải là văn bản và không được thiếu.` },
        { status: 400 },
      );
    }
  }
  if (form.get("accountId") === null && form.get("accountIds") === null) {
    return NextResponse.json(
      { error: "Cần chọn ít nhất một nick Zalo để gửi." },
      { status: 400 },
    );
  }
  const file = form.get("file");
  if (
    !file ||
    typeof file === "string" ||
    !/\.xlsx$/i.test(file.name) ||
    !file.size ||
    file.size > 5 * 1024 * 1024
  ) {
    return NextResponse.json(
      { error: "Cần upload một tệp .xlsx, tối đa 5 MB." },
      { status: 400 },
    );
  }
  try {
    return NextResponse.json(
      await fetchFromApi(`${endpoint}/import`, {
        method: "POST",
        // fetch generates a fresh boundary; do not forward the browser's
        // Content-Type/Content-Length or append any proxy metadata.
        body: form,
        signal: request.signal,
      }),
      { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } },
    );
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      NextResponse.json({ error: "Không thể đọc tệp Excel." }, { status: 500 })
    );
  }
}
