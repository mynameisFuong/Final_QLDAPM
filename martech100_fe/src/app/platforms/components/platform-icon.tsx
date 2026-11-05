import type { PlatformIconName } from "../platforms.config";
import { FaPlay } from "react-icons/fa6";
import { LuGlobe } from "react-icons/lu";
import { SiFacebook, SiTiktok, SiYoutube, SiZalo } from "react-icons/si";

export function PlatformIcon({
  icon,
  className = "h-6 w-6",
  daylight = false,
}: {
  icon: PlatformIconName;
  className?: string;
  daylight?: boolean;
}) {
  if (icon === "facebook") {
    return (
      <span className={`${className} relative inline-flex shrink-0 items-center justify-center`} aria-hidden="true">
        <span className="absolute inset-[8%] rounded-full bg-white" />
        <SiFacebook className="relative h-full w-full text-[#1877F2]" />
      </span>
    );
  }

  if (icon === "zalo") {
    return (
      <span className={`${className} inline-flex shrink-0 items-center justify-center rounded-[22%] bg-white p-[8%]`} aria-hidden="true">
        <SiZalo className="h-full w-full text-[#0068FF]" />
      </span>
    );
  }

  if (icon === "tiktok") {
    return (
      <span className={`${className} relative inline-flex shrink-0 items-center justify-center`} aria-hidden="true">
        <SiTiktok className="absolute h-[88%] w-[88%] -translate-x-[1.5px] translate-y-[1.5px] text-[#25F4EE]" />
        <SiTiktok className="absolute h-[88%] w-[88%] translate-x-[1.5px] -translate-y-[1.5px] text-[#FE2C55]" />
        <SiTiktok className={`absolute h-[88%] w-[88%] ${daylight ? "text-[#18263B]" : "text-white"}`} />
      </span>
    );
  }

  if (icon === "youtube") {
    return (
      <span className={`${className} relative inline-flex shrink-0 items-center justify-center`} aria-hidden="true">
        <SiYoutube className="h-full w-full text-[#FF0000]" />
        <FaPlay className="absolute left-[51%] top-1/2 h-[28%] w-[28%] -translate-x-1/2 -translate-y-1/2 text-white" />
      </span>
    );
  }

  if (icon === "web") {
    return <LuGlobe className={`${className} shrink-0 ${daylight ? "text-[#6C54A3]" : "text-[#38BDF8]"}`} strokeWidth={2.2} aria-hidden="true" />;
  }

  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="m12 3 7 4-7 4-7-4 7-4Z" />
      <path d="m5 11 7 4 7-4M5 15l7 4 7-4" />
    </svg>
  );
}
