"use client";

import { useLayoutEffect, type RefObject } from "react";

/** Also resize when a hidden mobile panel is opened or its width changes. */
export function useAutosizeTextarea(ref: RefObject<HTMLTextAreaElement | null>, value: string, maxHeight: number) {
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!textarea) return;
    const resize = () => {
      if (textarea.getBoundingClientRect().width === 0) return;
      textarea.style.height = "auto";
      textarea.style.height = `${Math.min(textarea.scrollHeight, maxHeight)}px`;
      textarea.style.overflowY = textarea.scrollHeight > maxHeight ? "auto" : "hidden";
    };
    let previousWidth = textarea.getBoundingClientRect().width;
    resize();
    const observer = new ResizeObserver(() => {
      const width = textarea.getBoundingClientRect().width;
      if (width === previousWidth) return;
      previousWidth = width;
      resize();
    });
    observer.observe(textarea);
    return () => observer.disconnect();
  }, [ref, value, maxHeight]);
}
