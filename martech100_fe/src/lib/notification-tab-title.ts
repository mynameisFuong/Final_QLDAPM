export const DEFAULT_TAB_TITLE = "Martech100 Social Hub";
export const MAX_TAB_BADGE_COUNT = 5;

const TAB_BADGE_PREFIX_RE = /^(?:\(\d+\+?\)\s*)+/;

export function formatTabBadge(unreadCount: number): string | null {
  const count = Number.isFinite(unreadCount) ? Math.max(0, Math.floor(unreadCount)) : 0;
  if (count <= 0) return null;
  if (count > MAX_TAB_BADGE_COUNT) return `${MAX_TAB_BADGE_COUNT}+`;
  return String(count);
}

export function stripTabBadge(title: string): string {
  const cleaned = title.replace(TAB_BADGE_PREFIX_RE, "").trim();
  return cleaned || DEFAULT_TAB_TITLE;
}

export function formatTabTitle(unreadCount: number, currentTitle?: string): string {
  const base = stripTabBadge(currentTitle ?? DEFAULT_TAB_TITLE);
  const badge = formatTabBadge(unreadCount);
  return badge ? `(${badge}) ${base}` : base;
}
