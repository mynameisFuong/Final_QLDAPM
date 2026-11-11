import { decodeRouteParam } from "@/lib/route-params";
import { TikTokCommentsPageLoader } from "./tiktok-comments-page-loader";

export default async function TikTokCommentsPage({ params }: { params: Promise<{ openId: string; videoId: string }> }) {
  const routeParams = await params;
  const openId = decodeRouteParam(routeParams.openId);
  const videoId = decodeRouteParam(routeParams.videoId);
  return <TikTokCommentsPageLoader openId={openId} videoId={videoId} />;
}
