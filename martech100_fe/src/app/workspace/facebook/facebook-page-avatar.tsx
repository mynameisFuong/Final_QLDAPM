"use client";

import { useState } from "react";
import { avatarTone, initials } from "@/app/workspace/inbox-shared/inbox-tokens";

/**
 * Builds the stable backend avatar proxy URL for a Facebook Page so avatars
 * never break when Facebook's signed `scontent` CDN URLs expire.
 */
export function getFacebookPageAvatarUrl(
  pageId?: string | null,
  fallbackUrl?: string | null,
): string | null {
  const id = pageId?.trim();
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
  if (id) {
    return `${base}/api/v1/facebook/pages/${encodeURIComponent(id)}/avatar`;
  }
  return fallbackUrl?.trim() || null;
}

/**
 * Builds the stable backend media proxy URL for a synced Facebook post so
 * post thumbnails keep rendering even after Facebook's signed `scontent`
 * URLs expire in the database.
 */
export function getFacebookPostMediaUrl(
  postId?: string | null,
  fallbackUrl?: string | null,
): string | null {
  const id = postId?.trim();
  const base = process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";
  if (id) {
    return `${base}/api/v1/facebook/posts/${encodeURIComponent(id)}/media`;
  }
  return fallbackUrl?.trim() || null;
}

export function FacebookPageAvatar({
  pageId,
  name,
  pictureUrl,
  alt = "",
  className = "h-9 w-9 text-sm",
  roundedClass = "rounded-full",
}: {
  pageId?: string | null;
  name: string;
  pictureUrl?: string | null;
  alt?: string;
  className?: string;
  roundedClass?: string;
}) {
  const primarySrc = getFacebookPageAvatarUrl(pageId, pictureUrl);
  const fallbackSrc =
    pictureUrl?.trim() && pictureUrl.trim() !== primarySrc
      ? pictureUrl.trim()
      : null;

  const [stage, setStage] = useState<"primary" | "fallback" | "initials">(
    primarySrc ? "primary" : "initials",
  );
  const [prevPrimary, setPrevPrimary] = useState(primarySrc);
  if (prevPrimary !== primarySrc) {
    setPrevPrimary(primarySrc);
    setStage(primarySrc ? "primary" : "initials");
  }

  const currentSrc =
    stage === "primary"
      ? primarySrc
      : stage === "fallback"
        ? fallbackSrc
        : null;

  if (currentSrc) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- served by our cached Graph API avatar proxy
      <img
        src={currentSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => {
          if (stage === "primary" && fallbackSrc) {
            setStage("fallback");
          } else {
            setStage("initials");
          }
        }}
        className={`shrink-0 bg-slate-100 object-cover ring-1 ring-slate-200/80 dark:bg-slate-800 dark:ring-slate-700 ${roundedClass} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center font-semibold ring-1 ${roundedClass} ${avatarTone(name || "F")} ${className}`}
    >
      {initials(name || "F")}
    </span>
  );
}
