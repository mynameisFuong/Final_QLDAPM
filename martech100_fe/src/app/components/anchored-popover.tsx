"use client";

import { useLayoutEffect, useRef, useState, type HTMLAttributes, type RefObject } from "react";
import { createPortal } from "react-dom";

type Props = HTMLAttributes<HTMLDivElement> & {
  anchorRef: RefObject<HTMLElement | null>;
  width?: number;
  placement?: "top" | "bottom";
  align?: "start" | "end";
};

/** Render outside scrolling panels; keep every edge inside the visual viewport. */
export function AnchoredPopover({
  anchorRef, width = 240, placement = "bottom", align = "start", children, style, ...props
}: Props) {
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const positioned = position !== null;

  useLayoutEffect(() => {
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const box = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const margin = 8;
      const popupWidth = Math.min(width, viewportWidth - margin * 2);
      const above = Math.max(0, box.top - viewportTop - margin * 2);
      const below = Math.max(0, viewportTop + viewportHeight - box.bottom - margin * 2);
      const desiredHeight = popupRef.current?.scrollHeight ?? 240;
      const onTop = placement === "top" ? above >= Math.min(desiredHeight, below) : below < Math.min(desiredHeight, above);
      const maxHeight = Math.min(viewportHeight - margin * 2, onTop ? above : below);
      const height = Math.min(desiredHeight, maxHeight);
      const left = Math.max(viewportLeft + margin, Math.min(
        align === "end" ? box.right - popupWidth : box.left,
        viewportLeft + viewportWidth - popupWidth - margin,
      ));
      const top = Math.max(viewportTop + margin, Math.min(
        onTop ? box.top - height - margin : box.bottom + margin,
        viewportTop + viewportHeight - height - margin,
      ));
      setPosition(current => current && current.left === left && current.top === top && current.width === popupWidth && current.maxHeight === maxHeight
        ? current : { left, top, width: popupWidth, maxHeight });
    };
    update();
    const observer = new ResizeObserver(update);
    if (anchorRef.current) observer.observe(anchorRef.current);
    if (popupRef.current) observer.observe(popupRef.current);
    window.addEventListener("resize", update);
    document.addEventListener("scroll", update, true);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
      document.removeEventListener("scroll", update, true);
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, [anchorRef, width, placement, align, positioned]);

  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!positioned || !popup || props.role !== "menu") return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    popup.querySelector<HTMLElement>('button:not(:disabled), a[href]')?.focus({ preventScroll: true });
    return () => {
      if (popup.contains(document.activeElement) && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [positioned, props.role]);

  if (!position) return null;
  return createPortal(
    <div {...props} ref={popupRef} data-anchored-popover="true"
      onPointerDown={event => { event.stopPropagation(); props.onPointerDown?.(event); }}
      onMouseDown={event => { event.stopPropagation(); props.onMouseDown?.(event); }}
      style={{ ...style, position: "fixed", zIndex: 70, ...position, overflowY: "auto", overscrollBehavior: "contain" }}>
      {children}
    </div>, document.body,
  );
}
