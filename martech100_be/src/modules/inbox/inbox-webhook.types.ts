/**
 * Messenger Platform webhook payload (the `page` object, `messages`
 * subscription field). https://developers.facebook.com/docs/messenger-platform/webhooks
 */
export interface FbWebhookPayload {
  object?: string;
  entry?: FbWebhookEntry[];
}

export interface FbWebhookEntry {
  /** The Page this entry is about. */
  id?: string;
  time?: number;
  messaging?: FbWebhookMessagingEvent[];
}

export interface FbWebhookMessagingEvent {
  sender?: { id?: string };
  recipient?: { id?: string };
  /** Unix ms. */
  timestamp?: number;
  message?: {
    mid?: string;
    text?: string;
    /** True when this event just echoes a message the Page itself sent (via our app or Facebook's native Inbox UI). */
    is_echo?: boolean;
    attachments?: FbWebhookAttachment[];
  };
}

export interface FbWebhookAttachment {
  /** 'image' also covers stickers — a sticker carries `sticker_id` in its payload. */
  type?: 'image' | 'video' | 'audio' | 'file' | 'template' | 'fallback';
  payload?: {
    url?: string;
    sticker_id?: number;
    title?: string;
  };
}
