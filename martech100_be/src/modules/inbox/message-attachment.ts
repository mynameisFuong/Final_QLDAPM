import type { FbWebhookAttachment } from './inbox-webhook.types';

export type MessageAttachmentType =
  'image' | 'video' | 'file' | 'sticker' | 'audio';

/** What a message's `attachments` JSON column holds — one entry per file. */
export interface MessageAttachmentRecord {
  id: string;
  type: MessageAttachmentType;
  url: string;
  thumbnailUrl?: string;
  name?: string;
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
}

/**
 * Normalizes Facebook's webhook `message.attachments` into our own shape.
 * A sticker arrives as `type: "image"` with a `sticker_id` in its payload —
 * that's the only signal distinguishing it from a regular photo.
 */
export function mapFacebookWebhookAttachments(
  messageId: string,
  attachments: FbWebhookAttachment[] | undefined,
): MessageAttachmentRecord[] | null {
  if (!attachments?.length) return null;

  const mapped = attachments
    .map((attachment, index): MessageAttachmentRecord | null => {
      const url = attachment.payload?.url;
      if (!url) return null;
      const isSticker = attachment.payload?.sticker_id != null;
      return {
        id: `${messageId}:${index}`,
        type: isSticker ? 'sticker' : toAttachmentType(attachment.type),
        url,
      };
    })
    .filter(
      (attachment): attachment is MessageAttachmentRecord =>
        attachment !== null,
    );

  return mapped.length > 0 ? mapped : null;
}

function toAttachmentType(
  type: FbWebhookAttachment['type'],
): MessageAttachmentType {
  switch (type) {
    case 'image':
    case 'video':
    case 'audio':
      return type;
    default:
      // 'file', 'template', 'fallback' (and anything Facebook adds later)
      // all land here — a downloadable file card is the safest generic UI.
      return 'file';
  }
}
