import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { Observable, filter, takeUntil, timer } from 'rxjs';
import { PrismaService } from '../../prisma/prisma.service';
import { channelScope, ChannelScope } from '../channel-scope';

const controllers: Record<string, string[]> = {
  zalo: [
    'inbox/zalo',
    'inbox/zalo/groups',
    'inbox/zalo/tags',
    'integrations/zalo-personal',
    'integrations/zalo-personal/friends',
    'integrations/zalo-personal/journal',
  ],
  facebook: ['facebook', 'inbox', 'me/pages', 'insights'],
  youtube: ['youtube'],
  tiktok: ['tiktok'],
};

export function channelOperation(
  platform: string,
  controller: string,
  path: string,
  method: string,
) {
  if (
    !Object.hasOwnProperty.call(controllers, platform) ||
    !controllers[platform].includes(controller)
  )
    return false;
  if (
    /(^|\/)(oauth|session-token|connect|reconnect|public-accounts|page-access|ad-accounts|demo)(\/|$)/.test(
      path,
    )
  )
    return false;
  if (controller === 'facebook' && ['connection', 'connections'].includes(path))
    return false;
  if (controller === 'me/pages' && method !== 'GET') return false;
  if (controller === 'facebook' && path === 'pages/discover') return false;
  if (controller === 'youtube' && method === 'POST' && path === 'channels')
    return false;
  if (
    method === 'DELETE' &&
    /^(\/|connection|connections\/.*|accounts\/:[^/]+)$/.test(path)
  )
    return false;
  return true;
}

@Injectable()
export class ChannelInterceptor implements NestInterceptor {
  constructor(private readonly db: PrismaService) {}

  async intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    const value = req.headers['x-channel-context'];
    if (value === undefined) {
      // The older combined inbox calls one member endpoint per owner.
      // Preserve the admin identity used by OrganizationsService.
      if (
        Reflect.getMetadata(PATH_METADATA, ctx.getClass()) ===
          'organizations' &&
        String(Reflect.getMetadata(PATH_METADATA, ctx.getHandler())).startsWith(
          ':id/members/:userId/zalo/',
        )
      ) {
        if (!req.user || req.user.delegated) throw new ForbiddenException();
        const scope = await this.resolve(
          'zalo',
          req.user.id,
          req.params.id,
          req.params.userId,
        );
        return new Observable((subscriber) =>
          channelScope.run(scope, () => next.handle().subscribe(subscriber)),
        );
      }
      return next.handle();
    }
    if (typeof value !== 'string' || !req.user || req.user.delegated)
      throw new ForbiddenException();
    const [platform, actor, orgId, owner, ...extra] = value.split(':');
    const controller = Reflect.getMetadata(PATH_METADATA, ctx.getClass());
    const paths = [Reflect.getMetadata(PATH_METADATA, ctx.getHandler())].flat();
    if (
      extra.length ||
      !owner ||
      !orgId ||
      actor !== req.user.id ||
      actor === owner ||
      !paths.every((path) =>
        channelOperation(platform, controller, path, req.method),
      )
    )
      throw new ForbiddenException();
    const scope = await this.resolve(platform, actor, orgId, owner);
    if (req.method !== 'GET' && !scope.ids.length)
      throw new ForbiddenException();
    req.channelOwner = owner;
    req.channelOrg = orgId;
    return new Observable((subscriber) =>
      channelScope.run(scope, () => {
        let result = next.handle();
        if (paths.includes('stream')) {
          // Provider events may contain user-wide payloads. Forward only events
          // identified by an allowed source, then reconnect to renew permissions.
          result = result.pipe(
            filter(
              (event) =>
                event.type === 'ping' ||
                (platform === 'zalo' &&
                  scope.ids.includes(event.data?.accountId)) ||
                (platform === 'facebook' &&
                  scope.ids.includes(event.data?.pageId)),
            ),
            takeUntil(timer(30000)),
          );
        }
        return result.subscribe(subscriber);
      }),
    );
  }

  async resolve(
    platform: string,
    actor: string,
    orgId: string,
    owner: string,
  ): Promise<ChannelScope> {
    const [admin, memberships] = await Promise.all([
      this.db.organizationMember.findUnique({
        where: { orgId_userId: { orgId, userId: actor } },
      }),
      this.db.organizationMember.findMany({
        where: { userId: owner },
        select: { orgId: true, userId: true },
      }),
    ]);
    if (
      admin?.role !== 'ADMIN' ||
      admin.orgId !== orgId ||
      !memberships.some((m) => m.orgId === orgId && m.userId === owner)
    )
      throw new ForbiddenException();
    const single = memberships.length === 1;
    const kinds: Record<string, string> = {
      zalo: 'ZALO_ACCOUNT',
      youtube: 'YOUTUBE_CHANNEL',
      facebook: 'FACEBOOK_PAGE',
      tiktok: 'TIKTOK_ACCOUNT',
    };
    const restrict = async (candidate: string[], explicit: string[] = []) => {
      const links = await this.db.mcpOrganizationSource.findMany({
        where: { kind: kinds[platform], sourceId: { in: candidate } },
      });
      const mapped = new Map(links.map((x) => [x.sourceId, x.orgId]));
      return candidate.filter((id) =>
        mapped.has(id)
          ? mapped.get(id) === orgId
          : single || explicit.includes(id),
      );
    };
    const base = { platform, orgId, owner };
    if (platform === 'zalo') {
      const rows = await this.db.zaloPersonalConnection.findMany({
        where: { userId: owner },
        select: { id: true },
      });
      return { ...base, ids: await restrict(rows.map((x) => x.id)) };
    }
    if (platform === 'youtube') {
      const rows = await this.db.youTubeConnection.findMany({
        where: { userId: owner, revokedAt: null },
        select: { channelId: true },
      });
      return { ...base, ids: await restrict(rows.map((x) => x.channelId)) };
    }
    if (platform === 'tiktok') {
      const rows = await this.db.tikTokAccount.findMany({
        where: { connectedById: owner, OR: [{ orgId }, { orgId: null }] },
        select: { id: true, orgId: true },
      });
      return {
        ...base,
        ids: await restrict(
          rows.map((x) => x.id),
          rows.filter((x) => x.orgId === orgId).map((x) => x.id),
        ),
      };
    }
    const pages = await this.db.facebookPageResource.findMany({
      where: {
        connections: {
          some: {
            connection: { userId: owner, status: 'ACTIVE' },
            status: { not: 'REVOKED' },
          },
        },
      },
      select: { id: true, facebookPageId: true },
    });
    const rows = await this.db.facebookPage.findMany({
      where: { pageId: { in: pages.map((x) => x.facebookPageId) } },
      select: { id: true, pageId: true },
    });
    const ids = await restrict(rows.map((x) => x.id));
    const external = rows
      .filter((x) => ids.includes(x.id))
      .map((x) => x.pageId);
    return {
      ...base,
      ids,
      external,
      resources: pages
        .filter((x) => external.includes(x.facebookPageId))
        .map((x) => x.id),
    };
  }
}
