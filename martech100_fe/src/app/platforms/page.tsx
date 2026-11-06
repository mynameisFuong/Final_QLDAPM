import type { Metadata } from "next";
import { PlatformHubLoader } from "./platform-hub-loader";

export const metadata: Metadata = {
  title: "Platform Hub | Martech100",
  description: "Chọn không gian marketing để bắt đầu làm việc.",
};

export default function PlatformsPage() {
  return <PlatformHubLoader />;
}
