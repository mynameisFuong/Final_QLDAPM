import { useId } from "react";
import type { PlatformIconName } from "../platforms.config";
import { FaPlay } from "react-icons/fa6";
import { LuGlobe } from "react-icons/lu";
import { SiFacebook, SiTiktok, SiYoutube } from "react-icons/si";

const ZALO_WORDMARK_PATH =
  "M12.49 10.2722v-.4496h1.3467v6.3218h-.7704a.576.576 0 01-.5763-.5729l-.0006.0005a3.273 3.273 0 01-1.9372.6321c-1.8138 0-3.2844-1.4697-3.2844-3.2823 0-1.8125 1.4706-3.2822 3.2844-3.2822a3.273 3.273 0 011.9372.6321l.0006.0005zM6.9188 7.7896v.205c0 .3823-.051.6944-.2995 1.0605l-.03.0343c-.0542.0615-.1815.206-.2421.2843L2.024 14.8h4.8948v.7682a.5764.5764 0 01-.5767.5761H0v-.3622c0-.4436.1102-.6414.2495-.8476L4.8582 9.23H.1922V7.7896h6.7266zm8.5513 8.3548a.4805.4805 0 01-.4803-.4798v-7.875h1.4416v8.3548H15.47zM20.6934 9.6C22.52 9.6 24 11.0807 24 12.9044c0 1.8252-1.4801 3.306-3.3066 3.306-1.8264 0-3.3066-1.4808-3.3066-3.306 0-1.8237 1.4802-3.3044 3.3066-3.3044zm-10.1412 5.253c1.0675 0 1.9324-.8645 1.9324-1.9312 0-1.065-.865-1.9295-1.9324-1.9295s-1.9324.8644-1.9324 1.9295c0 1.0667.865 1.9312 1.9324 1.9312zm10.1412-.0033c1.0737 0 1.945-.8707 1.945-1.9453 0-1.073-.8713-1.9436-1.945-1.9436-1.0753 0-1.945.8706-1.945 1.9436 0 1.0746.8697 1.9453 1.945 1.9453z";

export function PlatformIcon({
  icon,
  className = "h-6 w-6",
  daylight = false,
}: {
  icon: PlatformIconName;
  className?: string;
  daylight?: boolean;
}) {
  const zaloClipId = useId();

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
      <svg
        viewBox="0 0 48 48"
        className={`${className} shrink-0`}
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <clipPath id={zaloClipId}>
            <path d="M24 0C38.5 0 48 9.5 48 24C48 38.5 38.5 48 24 48C9.5 48 0 38.5 0 24C0 9.5 9.5 0 24 0Z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${zaloClipId})`}>
          <rect width="48" height="48" fill="#0068FF" />
          <path
            d="M12.2 1.5C7.6 6.8 5.2 13.7 5.4 21.1C5.6 26.9 7.2 31.6 10.1 35.4C10.9 36.5 10.5 38.9 7.6 41.3C10.9 41.7 13.7 41.1 15.6 40.3C19.5 42.6 24.4 44.1 29.8 44.1C36.6 44.1 42.1 42.1 45.6 38.6L49 38.6V-1H12.2V1.5Z"
            fill="#FFFFFF"
          />
          <g transform="translate(11.4 6.6) scale(1.31)">
            <path d={ZALO_WORDMARK_PATH} fill="#0068FF" />
          </g>
        </g>
      </svg>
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
