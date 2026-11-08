"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { LuChevronLeft, LuChevronRight, LuDownload, LuX } from "react-icons/lu";

export type LightboxImage = {
  url: string;
  name?: string;
};

/**
 * Fullscreen image viewer opened by clicking a photo/sticker in the chat.
 * Arrow keys step through every image attachment in the same conversation,
 * not just the ones in the clicked message — matching how Messenger's own
 * lightbox treats a thread as one shared gallery.
 */
export function ImageLightbox({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: LightboxImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("inbox.lightbox");
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<Element | null>(null);
  const image = images[index];

  useEffect(() => {
    previouslyFocused.current = document.activeElement;
    dialogRef.current?.focus();
    return () => {
      if (previouslyFocused.current instanceof HTMLElement) {
        previouslyFocused.current.focus();
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      } else if (event.key === "ArrowLeft" && index > 0) {
        onIndexChange(index - 1);
      } else if (event.key === "ArrowRight" && index < images.length - 1) {
        onIndexChange(index + 1);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [index, images.length, onIndexChange, onClose]);

  if (!image) return null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("ariaLabel")}
      tabIndex={-1}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 outline-none"
    >
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
        aria-label={t("close")}
        title={t("close")}
        className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <LuX className="h-5 w-5" aria-hidden="true" />
      </button>

      <a
        href={image.url}
        download={image.name ?? true}
        onClick={(event) => event.stopPropagation()}
        aria-label={t("download")}
        title={t("download")}
        className="absolute right-16 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <LuDownload className="h-5 w-5" aria-hidden="true" />
      </a>

      {index > 0 && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onIndexChange(index - 1);
          }}
          aria-label={t("previous")}
          title={t("previous")}
          className="absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:left-4"
        >
          <LuChevronLeft className="h-6 w-6" aria-hidden="true" />
        </button>
      )}
      {index < images.length - 1 && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onIndexChange(index + 1);
          }}
          aria-label={t("next")}
          title={t("next")}
          className="absolute right-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:right-4"
        >
          <LuChevronRight className="h-6 w-6" aria-hidden="true" />
        </button>
      )}

      {/* eslint-disable-next-line @next/next/no-img-element -- remote Facebook/local attachment url, unknown dimensions */}
      <img
        src={image.url}
        alt={image.name ?? ""}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
      />

      {images.length > 1 && (
        <p className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-3 py-1 text-[12px] font-medium text-white">
          {index + 1} / {images.length}
        </p>
      )}
    </div>
  );
}
