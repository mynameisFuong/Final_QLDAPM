import { NextRequest } from "next/server";

export const runtime = "nodejs";

const imageHosts = new Set(["yt3.ggpht.com", "i.ytimg.com", "img.youtube.com"]);
const maxImageBytes = 5 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url");
  if (!rawUrl || rawUrl.length > 2048) {
    return new Response("Invalid image URL", { status: 400 });
  }

  let imageUrl: URL;
  try {
    imageUrl = new URL(rawUrl);
  } catch {
    return new Response("Invalid image URL", { status: 400 });
  }

  if (
    imageUrl.protocol !== "https:" ||
    !imageHosts.has(imageUrl.hostname) ||
    imageUrl.port ||
    imageUrl.username ||
    imageUrl.password
  ) {
    return new Response("Image host is not allowed", { status: 400 });
  }

  try {
    const upstream = await fetch(imageUrl, { cache: "no-store", redirect: "error" });
    const contentType = upstream.headers.get("content-type") ?? "";
    const contentLength = Number(upstream.headers.get("content-length") ?? 0);
    if (!upstream.ok || !contentType.startsWith("image/") || contentLength > maxImageBytes) {
      return new Response("Image unavailable", { status: 502 });
    }

    const image = await upstream.arrayBuffer();
    if (image.byteLength > maxImageBytes) {
      return new Response("Image too large", { status: 502 });
    }
    return new Response(image, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Image unavailable", { status: 502 });
  }
}
