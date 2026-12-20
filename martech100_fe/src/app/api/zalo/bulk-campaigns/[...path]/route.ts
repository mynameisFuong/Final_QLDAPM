import { getClientAttributionHeaders } from "@/lib/client-ip";
import { type NextRequest } from "next/server";
import {
  apiErrorResponse,
  fetchFromApi,
  getApiBaseUrl,
  getApiToken,
} from "@/lib/api-server";

const endpoint = "/zalo-personal/bulk-campaigns";
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const privateHeaders = { "Cache-Control": "private, no-store", Vary: "Cookie" };

async function rawProxy(request: NextRequest, path: string[]) {
  const isAsset = path.at(-2) === "assets";
  const isExport = path.at(-1) === "export";
  const token =
    (await getApiToken()) ??
    (isAsset ? request.nextUrl.searchParams.get("access_token") : null);
  if (!token)
    return Response.json(
      { error: "Phiên đăng nhập đã hết hạn." },
      { status: 401 },
    );
  const forwardParams = new URLSearchParams(request.nextUrl.searchParams);
  forwardParams.delete("access_token");
  const query = forwardParams.toString() ? `?${forwardParams.toString()}` : "";
  const controller = new AbortController();
  const handshake = setTimeout(
    () => controller.abort(),
    isExport ? 185_000 : 30_000,
  );
  let response: Response;
  try {
    response = await fetch(
      `${getApiBaseUrl()}/api/v1${endpoint}/${path.join("/")}${query}`,
      {
        headers: {
          ...getClientAttributionHeaders(request.headers),
          Authorization: `Bearer ${token}`,
          Accept: request.headers.get("accept") ?? "*/*",
        },
        cache: "no-store",
        signal: AbortSignal.any([request.signal, controller.signal]),
      },
    );
  } finally {
    clearTimeout(handshake);
  }
  const reader = response.body?.getReader();
  const body = reader
    ? new ReadableStream<Uint8Array>({
        async pull(stream) {
          try {
            const { done, value } = await reader.read();
            if (done) {
              reader.releaseLock();
              stream.close();
            } else stream.enqueue(value);
          } catch (error) {
            controller.abort();
            reader.releaseLock();
            stream.error(error);
          }
        },
        async cancel() {
          controller.abort();
          await reader.cancel().catch(() => undefined);
          reader.releaseLock();
        },
      })
    : null;
  const disposition = response.headers.get("content-disposition");
  return new Response(body, {
    status: response.status,
    headers: {
      "Content-Type":
        response.headers.get("content-type") ?? "application/octet-stream",
      ...(disposition ? { "Content-Disposition": disposition } : {}),
      ...privateHeaders,
      ...(path.at(-1) === "events"
        ? {
            "X-Accel-Buffering": "no",
            "Cache-Control": "private, no-cache, no-store, no-transform",
          }
        : {}),
      ...(isAsset && response.ok
        ? {
            "Cache-Control": "private, max-age=86400, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
          }
        : {}),
    },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const valid =
    (path.length === 1 && (path[0] === "accounts" || path[0] === "template" || uuid.test(path[0]))) ||
    (path.length === 2 &&
      uuid.test(path[0]) &&
      ["events", "export", "recipients"].includes(path[1])) ||
    (path.length === 3 &&
      uuid.test(path[0]) &&
      path[1] === "assets" &&
      uuid.test(path[2])) ||
    (path.length === 4 &&
      uuid.test(path[0]) &&
      path[1] === "recipients" &&
      uuid.test(path[2]) &&
      path[3] === "messages");
  if (!valid)
    return Response.json({ error: "Đường dẫn không hợp lệ." }, { status: 404 });
  if (
    path.at(-1) === "events" ||
    path.at(-1) === "export" ||
    path.at(-1) === "template" ||
    path.at(-2) === "assets"
  ) {
    try {
      return await rawProxy(request, path);
    } catch {
      return Response.json(
        { error: "Không thể kết nối tới backend." },
        { status: 502 },
      );
    }
  }
  try {
    return Response.json(
      await fetchFromApi(
        `${endpoint}/${path.join("/")}${request.nextUrl.search}`,
        { signal: request.signal },
      ),
      { headers: privateHeaders },
    );
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      Response.json(
        { error: "Không thể tải dữ liệu chiến dịch." },
        { status: 500 },
      )
    );
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (
    path.length !== 2 ||
    !uuid.test(path[0]) ||
    !["start", "pause", "resume", "cancel"].includes(path[1])
  ) {
    return Response.json({ error: "Thao tác không hợp lệ." }, { status: 404 });
  }
  try {
    return Response.json(
      await fetchFromApi(`${endpoint}/${path.join("/")}`, {
        method: "POST",
        signal: request.signal,
      }),
      { headers: privateHeaders },
    );
  } catch (error) {
    return (
      apiErrorResponse(error) ??
      Response.json(
        { error: "Không thể cập nhật chiến dịch." },
        { status: 500 },
      )
    );
  }
}
