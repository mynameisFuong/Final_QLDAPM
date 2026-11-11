import { decodeRouteParam } from "@/lib/route-params";
import { TikTokVideosPageLoader } from "./tiktok-videos-page-loader";

export default async function TikTokVideosPage({
  params,
}: {
  params: Promise<{ openId: string }>;
}) {
  const routeParams = await params;
  const openId = decodeRouteParam(routeParams.openId);
  return <TikTokVideosPageLoader openId={openId} />;
}
