/**
 * The backend serves attachments we hosted ourselves (a file the Page sent
 * out — see InboxAttachmentStorageService) as a path relative to ITS OWN
 * origin, e.g. `/api/v1/inbox/attachments/<id>.png` — never relative to this
 * Next.js app. Left alone, the browser would resolve that against our own
 * origin instead and 404. A customer's incoming attachment, by contrast,
 * already comes back as Facebook's own absolute CDN url and needs no help.
 */
const BACKEND_PUBLIC_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL?.trim().replace(/\/$/, "") ?? "";

export function resolveAttachmentUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `${BACKEND_PUBLIC_BASE_URL}${url}`;
}

/** Facebook's own Send API classification for an attachment, derived from its mime type. */
export function attachmentKindFromMime(
  contentType: string,
): "image" | "video" | "audio" | "file" {
  if (contentType.startsWith("image/")) return "image";
  if (contentType.startsWith("video/")) return "video";
  if (contentType.startsWith("audio/")) return "audio";
  return "file";
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * A small curated "sticker" set — sent the instant it's clicked, like a real
 * Messenger sticker. There's no sticker asset pipeline, so each is rendered
 * on a canvas at send time (see `emojiToStickerFile`) into a real PNG, which
 * is what the Send API actually needs (an uploaded image, not a glyph).
 */
export const STICKERS = [
  "👍", "❤️", "😂", "😮", "😢", "🙏", "🔥", "🎉",
  "👏", "😍", "🤔", "😅", "💯", "✨", "🥳", "😎",
];

const STICKER_CANVAS_SIZE = 160;

/** Renders an emoji onto a transparent canvas and returns it as a PNG File. */
export function emojiToStickerFile(emoji: string): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = STICKER_CANVAS_SIZE;
  canvas.height = STICKER_CANVAS_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas not supported"));

  ctx.clearRect(0, 0, STICKER_CANVAS_SIZE, STICKER_CANVAS_SIZE);
  ctx.font = `${STICKER_CANVAS_SIZE * 0.72}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(emoji, STICKER_CANVAS_SIZE / 2, STICKER_CANVAS_SIZE / 2 + STICKER_CANVAS_SIZE * 0.05);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("Could not render sticker"));
        return;
      }
      resolve(new File([blob], "sticker.png", { type: "image/png" }));
    }, "image/png");
  });
}
