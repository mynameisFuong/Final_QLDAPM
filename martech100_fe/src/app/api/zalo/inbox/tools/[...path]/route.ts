import { apiErrorResponse, fetchFromApi } from "@/lib/api-server";
import { isZaloToolRoute } from "@/lib/zalo-tool-routes";

export const runtime = "nodejs";

async function handle(
  request: Request,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const endpoint = path.join("/");
  if (!isZaloToolRoute(request.method, endpoint)) {
    return Response.json(
      { error: "Thao tác không được hỗ trợ." },
      { status: 404 },
    );
  }
  const contentType = request.headers.get("content-type") ?? "";
  const multipart = contentType.startsWith("multipart/form-data;");
  try {
    const init: RequestInit & { duplex?: "half" } = {
      method: request.method,
      signal: AbortSignal.timeout(
        endpoint.endsWith("/voice") ? 70_000 : 30_000,
      ),
    };
    if (request.method !== "GET") {
      if (multipart) {
        // Stream uploads; Nest enforces file signatures, sizes and permissions.
        init.body = request.body;
        init.headers = { "Content-Type": contentType };
        init.duplex = "half";
      } else {
        init.body = JSON.stringify(await request.json());
      }
    }
    return Response.json(
      await fetchFromApi(
        `/inbox/zalo/${endpoint}${new URL(request.url).search}`,
        init,
      ),
    );
  } catch (error) {
    if (error instanceof SyntaxError)
      return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 });
    return (
      apiErrorResponse(error) ??
      Response.json(
        {
          error:
            "Chưa xác nhận được kết quả. Hãy kiểm tra trạng thái trước khi thử lại.",
        },
        { status: 503 },
      )
    );
  }
}

export { handle as GET, handle as POST, handle as PATCH };
