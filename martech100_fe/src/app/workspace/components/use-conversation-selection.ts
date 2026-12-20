"use client";

import { useCallback, type SetStateAction } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** URL changes from notifications and Back/Forward select the thread too. */
export function useConversationSelection() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const selectedId = params.get("conversation");
  const setSelectedId = useCallback((update: SetStateAction<string | null>) => {
    const query = new URLSearchParams(window.location.search);
    const current = query.get("conversation");
    const next = typeof update === "function" ? update(current) : update;
    if (current === next) return;
    if (next) query.set("conversation", next);
    else query.delete("conversation");
    const suffix = query.toString();
    router.replace(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  }, [pathname, router]);
  return [selectedId, setSelectedId] as const;
}
