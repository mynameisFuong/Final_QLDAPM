import type { TopContent } from "./report-filters";

export type ChartChannel = {
  id: string;
  name: string;
  platform: TopContent["platform"];
  value: number;
  contentCount: number;
};

export function summarizeChannels(
  content: TopContent[],
  connectedTikTokAccounts: Array<{ openId: string; displayName: string }>,
): ChartChannel[] {
  const channels = new Map<string, ChartChannel>();

  for (const account of connectedTikTokAccounts) {
    const id = `TikTok:${account.openId}`;
    channels.set(id, { id, name: account.displayName, platform: "TikTok", value: 0, contentCount: 0 });
  }

  for (const item of content) {
    const id = `${item.platform}:${item.accountId}`;
    const channel = channels.get(id) ?? {
      id,
      name: item.channel,
      platform: item.platform,
      value: 0,
      contentCount: 0,
    };
    channel.value += item.interactions;
    channel.contentCount += 1;
    channels.set(id, channel);
  }

  return [...channels.values()].sort((left, right) =>
    right.value - left.value || left.name.localeCompare(right.name, "vi") || left.id.localeCompare(right.id),
  );
}
