import { AsyncLocalStorage } from 'node:async_hooks';
import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export interface ChannelScope {
  orgId: string;
  owner: string;
  platform: string;
  ids: string[];
  external?: string[];
  resources?: string[];
}

export const channelScope = new AsyncLocalStorage<ChannelScope>();

// Keep the unique selector at top level (Prisma extendedWhereUnique).
// Always intersect with existing predicates, including caller-supplied IDs.
export const scopeChannelQuery: Prisma.Middleware = async (params, next) => {
  const scope = channelScope.getStore();
  if (!scope || !params.model) return next(params);
  const id = { in: scope.ids };
  const account = { accountId: id };
  const resource = { in: scope.resources ?? [] };
  const page = { pageId: id };
  const filters: Record<string, object> = {
    ZaloPersonalConnection: { id, userId: scope.owner },
    ZaloConversation: account,
    ZaloFriend: account,
    ZaloFriendSync: account,
    ZaloFriendTag: { friend: account },
    ZaloMessage: { conversation: account },
    ZaloMessagePin: { message: { conversation: account } },
    ZaloMessageSendAttempt: account,
    FacebookSendAttempt: {
      pageId: { in: [...scope.ids, ...(scope.external ?? [])] },
    },
    ZaloConversationTag: { conversation: account },
    ZaloConversationPreference: { conversation: account },
    TikTokAccount: { id, connectedById: scope.owner },
    TikTokVideo: account,
    TikTokComment: account,
    TikTokPublishJob: account,
    TikTokVideoMetricSnapshot: account,
    TikTokFollowerSnapshot: account,
    TikTokBusinessCredential: account,
    YouTubeChannel: { id },
    YouTubeVideo: { channelId: id },
    YouTubeChannelAnalyticsDaily: { channelId: id },
    YouTubeConnection: { channelId: id, userId: scope.owner },
    FacebookPage: { id },
    FacebookPageResource: { id: resource },
    FacebookPageAccessConnection: {
      pageId: resource,
      connection: { userId: scope.owner },
    },
    FacebookPageConnection: { ...page, userId: scope.owner },
    FacebookConnection: {
      userId: scope.owner,
      pageConnections: { some: { pageId: resource } },
    },
    UserPagePermission: { pageId: resource, userId: scope.owner },
    PageAccessRequest: { pageId: resource },
    PageInsightMetric: page,
    PageInsightDaily: page,
    PagePostInsight: page,
    PageVideoInsight: page,
    PageAdsInsight: page,
    Customer: page,
    Conversation: page,
    Message: { conversation: page },
  };
  const filter = filters[params.model];
  if (!filter) return next(params);
  const args = (params.args ??= {});
  if (
    !['create', 'createMany', 'createManyAndReturn'].includes(params.action)
  ) {
    const where = args.where ?? {};
    const previous = where.AND === undefined ? [] : [where.AND].flat();
    args.where = { ...where, AND: [...previous, filter] };
  }
  const data =
    params.action === 'upsert'
      ? args.create
      : params.action.startsWith('create')
        ? args.data
        : undefined;
  for (const row of [data].flat()) {
    if (!row) continue;
    for (const key of ['accountId', 'channelId', 'pageId']) {
      const rule = (filter as Record<string, { in?: string[] }>)[key];
      if (rule?.in && row[key] && !rule.in.includes(row[key]))
        throw new ForbiddenException();
    }
  }
  return next(params);
};
