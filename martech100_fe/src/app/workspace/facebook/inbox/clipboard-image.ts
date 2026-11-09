"use client";

import { useEffect, useMemo } from "react";

/** Extension to give a pasted image, keyed by its MIME subtype. */
const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

function timestampName(contentType: string) {
  const extension = IMAGE_EXTENSIONS[contentType.toLowerCase()] ?? "png";
  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  return `anh-dan-${stamp}.${extension}`;
}

/**
 * The image in a clipboard paste, or null for anything else.
 *
 * A screenshot paste arrives as a file named `image.png` at best and often
 * with no name at all, so it gets a timestamped name — both so the recipient
 * sees something meaningful and because Zalo picks its upload endpoint from
 * the file extension.
 *
 * Returning null for a text paste matters: the caller must then leave the
 * paste alone so typing-by-paste keeps working.
 */
export function imageFromPaste(clipboard: DataTransfer | null): File | null {
  if (!clipboard) return null;

  // Most browsers populate `files` for an image paste, but some only expose
  // it through `items`, so both are checked.
  const candidates = [
    ...Array.from(clipboard.files ?? []),
    ...Array.from(clipboard.items ?? [])
      .filter((item) => item.kind === "file")
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null),
  ];

  const image = candidates.find((file) => file.type.startsWith("image/"));
  if (!image) return null;
  if (image.name && !/^image\.[a-z]+$/i.test(image.name)) return image;

  return new File([image], timestampName(image.type), { type: image.type });
}

/**
 * Marks the message composer so a paste landing in it is treated as an image
 * attachment rather than left to the text field.
 */
export const COMPOSER_PASTE_ATTRIBUTE = "data-inbox-composer";

/**
 * Accepts an image pasted anywhere on the page while a conversation is open.
 *
 * Listens on the document rather than on the composer: the paste usually
 * follows a click in the conversation list, so the composer has never had
 * focus and would never see the event. A paste aimed at some *other* text
 * field (the header search, the tag input) is left alone so those keep
 * working.
 */
export function usePasteImage(
  enabled: boolean,
  onImage: (file: File) => void,
): void {
  useEffect(() => {
    if (!enabled) return;

    const handlePaste = (event: ClipboardEvent) => {
      const target = event.target as Element | null;
      const textField = target?.closest?.(
        "input, textarea, [contenteditable='true']",
      );
      if (textField && !textField.hasAttribute(COMPOSER_PASTE_ATTRIBUTE)) {
        return;
      }

      const image = imageFromPaste(event.clipboardData);
      // No image means a normal text paste, which must be left alone.
      if (!image) return;
      event.preventDefault();
      onImage(image);
    };

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [enabled, onImage]);
}

/**
 * A preview url for an image file, revoked when the file changes or the
 * component unmounts — an object url pins the blob in memory until released.
 */
export function useImagePreview(file: File | null): string | null {
  const url = useMemo(
    () =>
      file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null,
    [file],
  );

  useEffect(() => {
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [url]);

  return url;
}

/** Same as `useImagePreview`, for several staged files at once (index-aligned). */
export function useImagePreviews(files: File[]): Array<string | null> {
  const urls = useMemo(
    () => files.map((file) => (file.type.startsWith("image/") ? URL.createObjectURL(file) : null)),
    [files],
  );

  useEffect(() => {
    return () => {
      for (const url of urls) if (url) URL.revokeObjectURL(url);
    };
  }, [urls]);

  return urls;
}
