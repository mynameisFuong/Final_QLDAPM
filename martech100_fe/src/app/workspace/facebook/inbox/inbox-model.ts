// Shared types, derived helpers and visual tokens for the Facebook "Tin nhắn"
// module. Everything here is derived from what /api/facebook/inbox returns —
// no field is invented.

export {
  avatarTone,
  formatDateTime,
  formatListTime,
  formatMessageTime,
  formatRelative,
  inboxUi as ui,
  initials,
  type TimeLabelFn,
} from "@/app/workspace/inbox-shared";

export type FacebookPage = {
  id: string;
  name: string;
  pictureUrl?: string;
};

export type MessageAttachmentType = "image" | "video" | "file" | "sticker" | "audio";

export type MessageAttachment = {
  id: string;
  type: MessageAttachmentType;
  url: string;
  thumbnailUrl?: string;
  name?: string;
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
};

export type InboxMessage = {
  id: string;
  /** Null for an attachment-only message (no caption). */
  message: string | null;
  attachments?: MessageAttachment[];
  createdTime?: string;
  from: { id?: string; name: string };
  isFromPage: boolean;
};

export type CustomerTag = {
  id: string;
  name: string;
  color: string;
  /** Present on tags from the catalogue; absent on a customer's own chips. */
  pageId?: string;
};

export type InboxConversation = {
  /** Facebook's thread id — null for a thread only ever seen via webhook. */
  id: string | null;
  /** Our own row id: always present, so it keys the list and addresses pins. */
  threadId: string;
  updatedTime?: string;
  link?: string;
  messageCount: number;
  unreadCount: number;
  markedUnreadAt?: string | null;
  pinnedAt?: string | null;
  customer: { id?: string; customerId?: string; name: string; tags?: CustomerTag[] };
  page: FacebookPage & { rowId?: string };
  messages: InboxMessage[];
};

export type PageWarning = {
  pageId: string;
  pageName: string;
  message: string;
};

export type InboxResponse = {
  conversations?: InboxConversation[];
  pages?: FacebookPage[];
  warnings?: PageWarning[];
  error?: string;
};

/** "important" is a per-browser flag (localStorage), not a backend field. */
export type InboxTab = "all" | "unread" | "important";

export type InboxStats = {
  /** Number of loaded conversations. */
  total: number;
  /** Conversations with unread messages that were not opened in this session. */
  unread: number;
  /** Conversations whose latest message was sent by the Page. */
  replied: number;
};

/* ------------------------------------------------------------------ */
/* Derived helpers                                                     */
/* ------------------------------------------------------------------ */

import { groupItemsByDay, type TimeLabelFn } from "@/app/workspace/inbox-shared";

export type MessageDayGroup = {
  key: string;
  label: string;
  messages: InboxMessage[];
};

/** Split messages into day buckets labelled "Hôm nay", "Hôm qua" or a date. */
export function groupMessagesByDay(
  messages: InboxMessage[],
  now = new Date(),
  t?: TimeLabelFn,
): MessageDayGroup[] {
  return groupItemsByDay(messages, (message) => message.createdTime, now, t).map(
    (group) => ({
      key: group.key,
      label: group.label,
      messages: group.items,
    }),
  );
}

const URL_PATTERN = /https?:\/\/[^\s<>"')]+/gi;

/** Links found in a message body (for rendering link preview cards). */
export function extractLinks(text: string | null | undefined) {
  const links: Array<{ url: string; host: string }> = [];
  for (const match of text?.match(URL_PATTERN) ?? []) {
    try {
      const url = new URL(match);
      if (url.protocol === "http:" || url.protocol === "https:") {
        links.push({ url: url.toString(), host: url.hostname.replace(/^www\./, "") });
      }
    } catch {
      // ignore malformed candidates
    }
  }
  return links;
}

export function latestMessage(conversation: InboxConversation) {
  return conversation.messages.at(-1);
}

/** True when the Page sent the latest message. */
export function hasPageReplied(conversation: InboxConversation) {
  return latestMessage(conversation)?.isFromPage === true;
}

/** Most recent message written by the customer, if any. */
export function lastCustomerMessage(conversation: InboxConversation) {
  for (let index = conversation.messages.length - 1; index >= 0; index -= 1) {
    if (!conversation.messages[index].isFromPage) return conversation.messages[index];
  }
  return undefined;
}

export function facebookPageUrl(page: FacebookPage) {
  return `https://www.facebook.com/${encodeURIComponent(page.id)}`;
}
