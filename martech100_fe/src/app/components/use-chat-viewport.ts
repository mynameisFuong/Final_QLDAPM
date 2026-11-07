"use client";

import { useEffect, type RefObject } from "react";

/** iOS keyboards resize visualViewport without necessarily resizing 100dvh. */
export function useChatViewport(
  ref: RefObject<HTMLElement | null>,
  fitToElement = false,
) {
  useEffect(() => {
    const element = ref.current;
    const viewport = window.visualViewport;
    if (!element || !viewport) return;
    let frame = 0;
    const measure = () => {
      if (window.innerWidth < 1024 && viewport.scale === 1) {
        element.style.setProperty(
          "--chat-viewport-height",
          `${viewport.height + viewport.offsetTop}px`,
        );
        if (fitToElement)
          element.style.setProperty(
            "--chat-available-height",
            `${Math.max(80, viewport.height + viewport.offsetTop - element.getBoundingClientRect().top)}px`,
          );
      } else {
        element.style.removeProperty("--chat-viewport-height");
        element.style.removeProperty("--chat-available-height");
      }
    };
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      element.style.removeProperty("--chat-viewport-height");
      element.style.removeProperty("--chat-available-height");
      cancelAnimationFrame(frame);
    };
  }, [ref, fitToElement]);
}
