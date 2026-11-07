"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `callback` on an interval, paused while the tab isn't visible so a
 * background tab doesn't poll forever — catches up immediately on refocus.
 * Extracted from the Facebook inbox dashboard's original polling effect,
 * which other screens (Zalo inbox, the unified inbox, notifications) now
 * share instead of re-implementing it.
 */
export function useVisibilityAwarePolling(
  callback: () => void,
  intervalMs: number,
  enabled = true,
) {
  const callbackRef = useRef(callback);
  useEffect(() => {
    callbackRef.current = callback;
  });

  useEffect(() => {
    if (!enabled) return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = () => {
      if (document.visibilityState !== "visible") return;
      callbackRef.current();
    };

    const start = () => {
      if (timer) return;
      timer = setInterval(poll, intervalMs);
    };
    const stop = () => {
      if (!timer) return;
      clearInterval(timer);
      timer = null;
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        poll(); // catch up immediately on returning to the tab
        start();
      } else {
        stop();
      }
    };

    start();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [intervalMs, enabled]);
}
