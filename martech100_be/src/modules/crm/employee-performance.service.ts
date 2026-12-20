import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CrmChannel, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService, CrmScope } from './crm-access.service';
import { performanceKey } from './employee-performance-recorder.service';
import {
  EmployeePerformanceQuery,
  ResolvePerformanceConversationDto,
} from './dto/employee-performance.dto';
import { I18nContext } from 'nestjs-i18n';

const dayMs = 86400000;
export interface EmployeePerformanceReport {
  items?: Record<string, string | number | null>[];
  metrics?: Record<string, string | number | null>;
  total?: number;
  page?: number;
  limit?: number;
  range: { from: string; toExclusive: string; timezone: string };
  channel: string;
  coverage: Record<string, string>;
}
export function performanceRange(
  q: EmployeePerformanceQuery,
  now = new Date(),
) {
  const offset = q.timezone === 'UTC' ? 0 : 7 * 3600000;
  const local = new Date(now.getTime() + offset);
  let start: Date, end: Date;
  if (q.period === 'custom' || q.from || q.to) {
    if (!q.from || !q.to)
      throw new BadRequestException(
        I18nContext.current()!.t('crm.fromToDatesRequired'),
      );
    const parse = (s: string) => {
      const date = new Date(s + 'T00:00:00.000Z');
      if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== s
      )
        throw new BadRequestException(
          I18nContext.current()!.t('crm.invalidCalendarDate'),
        );
      return date;
    };
    start = parse(q.from);
    end = new Date(parse(q.to).getTime() + dayMs);
  } else {
    start = new Date(
      Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()),
    );
    if (q.period === 'week')
      start = new Date(start.getTime() - ((local.getUTCDay() + 6) % 7) * dayMs);
    if (q.period === 'month') start.setUTCDate(1);
    end =
      q.period === 'month'
        ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
        : new Date(start.getTime() + (q.period === 'week' ? 7 : 1) * dayMs);
  }
  if (end <= start || end.getTime() - start.getTime() > 366 * dayMs)
    throw new BadRequestException(
      I18nContext.current()!.t('crm.rangeTooLarge'),
    );
  return {
    start: new Date(start.getTime() - offset),
    end: new Date(end.getTime() - offset),
  };
}

@Injectable()
export class EmployeePerformanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: CrmAccessService,
  ) {}

  private allowed(scope: CrmScope, alias: 'i' | 'e') {
    const channel =
      alias === 'i' ? Prisma.sql`i.channel` : Prisma.sql`e.channel`;
    const account =
      alias === 'i' ? Prisma.sql`i.account_id` : Prisma.sql`e.account_id`;
    const fb = scope.pageIds.length
      ? Prisma.sql`${account} IN (${Prisma.join(scope.pageIds)})`
      : Prisma.sql`FALSE`;
    const zalo = scope.zaloIds.length
      ? Prisma.sql`${account} IN (${Prisma.join(scope.zaloIds)})`
      : Prisma.sql`FALSE`;
    return Prisma.sql`((${channel}='FACEBOOK' AND ${fb}) OR (${channel}='ZALO' AND ${zalo}))`;
  }

  async report(
    userId: string,
    q: EmployeePerformanceQuery,
    summary = false,
    orgId?: string,
  ): Promise<EmployeePerformanceReport> {
    const scope = await this.access.scope(
        userId,
        undefined,
        orgId,
        orgId !== undefined,
      ),
      range = performanceRange(q);
    if (!scope.admin && q.employeeId && q.employeeId !== userId)
      throw new ForbiddenException(
        I18nContext.current()!.t('crm.employeesOwnPerformanceOnly'),
      );
    const members =
      scope.admin && scope.orgId
        ? (
            await this.prisma.organizationMember.findMany({
              where: { orgId: scope.orgId },
              select: { userId: true },
            })
          ).map((m) => m.userId)
        : [userId];
    if (q.employeeId && !members.includes(q.employeeId))
      throw new ForbiddenException(
        I18nContext.current()!.t('crm.employeeOutsideWorkspace'),
      );
    const ids = q.employeeId ? [q.employeeId] : members;
    const list = ids.length ? Prisma.join(ids) : Prisma.sql`NULL`;
    const channelProfiles = q.channel
      ? Prisma.sql`AND EXISTS (SELECT 1 FROM crm_identities i WHERE i.profile_id=p.id AND i.channel=${q.channel})`
      : Prisma.empty;
    const channelEvents = q.channel
      ? Prisma.sql`AND e.channel=${q.channel}`
      : Prisma.empty;
    const channelConversations = q.channel
      ? Prisma.sql`AND i.channel=${q.channel}`
      : Prisma.empty;
    const employeeVisibility = scope.admin
      ? Prisma.empty
      : Prisma.sql`AND (p.assigned_to=${userId} OR (p.assigned_to IS NULL AND p.created_by=${userId}))`;
    // All linked source accounts must be visible, matching CRM profile access.
    // Source SQL below uses literal, fixed table names, never user SQL fragments.
    const sourceConversations = Prisma.sql`
      SELECT p.assigned_to actor_id, i.channel, i.account_id, c.id conversation_id,
        (SELECT MAX(m.sent_at) FROM messages m WHERE m.conversation_id=c.id AND m.is_from_page=0) last_incoming,
        (SELECT MAX(m.sent_at) FROM messages m WHERE m.conversation_id=c.id AND m.is_from_page=1) last_outgoing
      FROM profile_set p JOIN crm_identities i ON i.profile_id=p.id
      JOIN customers fc ON fc.page_id=i.account_id AND fc.fb_user_id=i.external_id
      JOIN conversations c ON c.customer_id=fc.id
      WHERE i.channel='FACEBOOK' ${channelConversations}
      UNION ALL
      SELECT p.assigned_to, i.channel, i.account_id, c.id,
        (SELECT MAX(m.sent_at) FROM zalo_messages m WHERE m.conversation_id=c.id AND m.is_from_self=0 AND m.undone_at IS NULL AND m.hidden_for_self_at IS NULL),
        (SELECT MAX(m.sent_at) FROM zalo_messages m WHERE m.conversation_id=c.id AND m.is_from_self=1 AND m.undone_at IS NULL AND m.hidden_for_self_at IS NULL)
      FROM profile_set p JOIN crm_identities i ON i.profile_id=p.id
      JOIN zalo_conversations c ON c.zalo_account_id=i.account_id AND c.thread_id=i.external_id AND c.thread_type='USER'
      WHERE i.channel='ZALO' ${channelConversations}`;
    // Separate name avoids shadowing legacy customers table inside CTEs.
    const head = Prisma.sql`WITH profile_set AS (
      SELECT p.* FROM crm_profiles p WHERE p.scope_key=${scope.scopeKey} ${employeeVisibility}
      AND NOT EXISTS (SELECT 1 FROM crm_identities i WHERE i.profile_id=p.id AND (i.scope_key<>${scope.scopeKey} OR NOT ${this.allowed(scope, 'i')}))
      AND (p.source='MANUAL' OR EXISTS (SELECT 1 FROM crm_identities i WHERE i.profile_id=p.id)) ${channelProfiles}
    ), workload AS (
      SELECT assigned_to actor_id, COUNT(*) assigned_customers,
        SUM(created_at>=${range.start} AND created_at<${range.end}) new_customers FROM profile_set GROUP BY assigned_to
    ), conversation_set AS (${sourceConversations}), pending AS (
      SELECT c.actor_id, COUNT(DISTINCT CONCAT(c.channel, ':', c.conversation_id)) waiting_conversations FROM conversation_set c
      WHERE c.last_incoming IS NOT NULL AND (c.last_outgoing IS NULL OR c.last_incoming>c.last_outgoing)
      AND NOT EXISTS (SELECT 1 FROM employee_performance_events r WHERE r.scope_key=${scope.scopeKey}
        AND r.channel=c.channel AND r.account_id=c.account_id AND r.conversation_id=c.conversation_id
        AND r.kind='RESOLVED' AND r.occurred_at>=c.last_incoming
        AND r.id=(SELECT MAX(r2.id) FROM employee_performance_events r2 WHERE r2.scope_key=r.scope_key AND r2.channel=r.channel AND r2.account_id=r.account_id AND r2.conversation_id=r.conversation_id AND r2.kind IN ('RESOLVED','REOPENED')))
      GROUP BY c.actor_id
    ), observed AS (
      SELECT e.* FROM employee_performance_events e WHERE e.scope_key=${scope.scopeKey}
      AND e.actor_id IN (${list}) AND e.occurred_at>=${range.start} AND e.occurred_at<${range.end}
      AND ${this.allowed(scope, 'e')} ${channelEvents}
    ), event_counts AS (
      SELECT actor_id, SUM(kind='MESSAGE_SENT' AND origin='HUMAN') sent_messages,
        SUM(kind='MESSAGE_SENT' AND origin='BOT') bot_messages,
        SUM(kind='MESSAGE_SENT' AND origin='UNKNOWN') unknown_origin_messages,
        COUNT(DISTINCT CASE WHEN kind='RESOLVED' THEN CONCAT(channel, ':', conversation_id) END) handled_conversations
      FROM observed GROUP BY actor_id
    ), replies AS (
      SELECT e.actor_id, e.occurred_at,
        CASE WHEN e.channel='FACEBOOK' THEN
          (SELECT MIN(m.sent_at) FROM messages m WHERE m.conversation_id=e.conversation_id AND m.is_from_page=0 AND m.sent_at<e.occurred_at
            AND m.sent_at>COALESCE((SELECT MAX(o.sent_at) FROM messages o WHERE o.conversation_id=e.conversation_id AND o.is_from_page=1 AND o.sent_at<e.occurred_at), '1970-01-01'))
        ELSE
          (SELECT MIN(m.sent_at) FROM zalo_messages m WHERE m.conversation_id=e.conversation_id AND m.is_from_self=0 AND m.undone_at IS NULL AND m.hidden_for_self_at IS NULL AND m.sent_at<e.occurred_at
            AND m.sent_at>COALESCE((SELECT MAX(o.sent_at) FROM zalo_messages o WHERE o.conversation_id=e.conversation_id AND o.is_from_self=1 AND o.sent_at<e.occurred_at), '1970-01-01')) END incoming_at,
        CASE WHEN e.channel='FACEBOOK' THEN NOT EXISTS (SELECT 1 FROM messages o WHERE o.conversation_id=e.conversation_id AND o.is_from_page=1 AND o.sent_at<e.occurred_at)
        ELSE NOT EXISTS (SELECT 1 FROM zalo_messages o WHERE o.conversation_id=e.conversation_id AND o.is_from_self=1 AND o.sent_at<e.occurred_at) END first_observed
      FROM observed e WHERE e.kind='MESSAGE_SENT' AND e.origin='HUMAN'
      AND ((e.channel='FACEBOOK' AND NOT EXISTS (SELECT 1 FROM messages o WHERE o.conversation_id=e.conversation_id AND o.is_from_page=1 AND o.sent_at=e.occurred_at AND o.fb_message_id<>e.provider_message_id))
        OR (e.channel='ZALO' AND NOT EXISTS (SELECT 1 FROM zalo_messages o WHERE o.conversation_id=e.conversation_id AND o.is_from_self=1 AND o.sent_at=e.occurred_at AND o.zalo_message_id<>e.provider_message_id)))
    ), response_stats AS (
      SELECT actor_id, COUNT(incoming_at) response_samples,
        SUM(CASE WHEN incoming_at IS NOT NULL THEN TIMESTAMPDIFF(MICROSECOND, incoming_at, occurred_at)/1000000 END) response_seconds,
        SUM(incoming_at IS NOT NULL AND first_observed) first_response_samples,
        SUM(CASE WHEN incoming_at IS NOT NULL AND first_observed THEN TIMESTAMPDIFF(MICROSECOND, incoming_at, occurred_at)/1000000 END) first_response_seconds
      FROM replies GROUP BY actor_id
    ), metrics AS (
      SELECT u.id employee_id, u.username,
        COALESCE(w.assigned_customers,0) assigned_customers, COALESCE(w.new_customers,0) new_customers,
        COALESCE(p.waiting_conversations,0) waiting_conversations, COALESCE(e.sent_messages,0) sent_messages,
        COALESCE(e.bot_messages,0) bot_messages, COALESCE(e.unknown_origin_messages,0) unknown_origin_messages,
        COALESCE(e.handled_conversations,0) handled_conversations, COALESCE(r.response_samples,0) response_samples,
        COALESCE(r.first_response_samples,0) first_response_samples, r.response_seconds, r.first_response_seconds
      FROM users u LEFT JOIN workload w ON w.actor_id=u.id LEFT JOIN pending p ON p.actor_id=u.id
      LEFT JOIN event_counts e ON e.actor_id=u.id LEFT JOIN response_stats r ON r.actor_id=u.id
      WHERE u.id IN (${list})
    )`;
    const tail = summary
      ? Prisma.sql`SELECT SUM(assigned_customers) assigned_customers, SUM(new_customers) new_customers,
      SUM(waiting_conversations) waiting_conversations, SUM(sent_messages) sent_messages, SUM(bot_messages) bot_messages,
      SUM(unknown_origin_messages) unknown_origin_messages,
      (SELECT COUNT(DISTINCT CONCAT(channel, ':', conversation_id)) FROM observed WHERE kind='RESOLVED') handled_conversations,
      SUM(response_samples) response_samples, SUM(first_response_samples) first_response_samples,
      SUM(response_seconds) response_seconds, SUM(first_response_seconds) first_response_seconds FROM metrics`
      : Prisma.sql`SELECT * FROM metrics ORDER BY sent_messages DESC, handled_conversations DESC, assigned_customers DESC, username ASC, employee_id ASC LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`;
    const [rows, total] = await Promise.all([
      this.prisma.$queryRaw<Record<string, unknown>[]>(
        Prisma.sql`${head} ${tail}`,
      ),
      this.prisma.user.count({ where: { id: { in: ids } } }),
    ]);
    const items = rows.map((row, index) => {
      const numeric = Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          ['employee_id', 'username'].includes(key)
            ? String(value)
            : value === null
              ? null
              : Number(value),
        ]),
      );
      return {
        ...numeric,
        ...(!summary
          ? {
              rank:
                Number(numeric.sent_messages) ||
                Number(numeric.handled_conversations)
                  ? (q.page - 1) * q.limit + index + 1
                  : null,
            }
          : {}),
        average_response_seconds: Number(numeric.response_samples)
          ? Number(numeric.response_seconds) / Number(numeric.response_samples)
          : null,
        first_response_seconds: Number(numeric.first_response_samples)
          ? Number(numeric.first_response_seconds) /
            Number(numeric.first_response_samples)
          : null,
      };
    });
    return {
      ...(summary
        ? { metrics: items[0] }
        : { items, total, page: q.page, limit: q.limit }),
      range: {
        from: range.start.toISOString(),
        toExclusive: range.end.toISOString(),
        timezone: q.timezone,
      },
      channel: q.channel ?? 'ALL',
      coverage: {
        authorship: 'EXPLICIT_OBSERVATIONS_ONLY',
        origin: 'CALLER_DECLARED_HUMAN_ONLY',
        history: 'STORED_HISTORY_ONLY',
        workload: 'CURRENT_ASSIGNMENT_SNAPSHOT',
        handled: 'EXPLICIT_RESOLUTION_EVENTS',
        ranking: 'SENT_THEN_RESOLVED_THEN_CURRENT_WORKLOAD',
      },
    };
  }

  async resolve(
    userId: string,
    channel: CrmChannel,
    conversationId: string,
    dto: ResolvePerformanceConversationDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const scope = await this.access.scope(userId, tx);
      const source =
        channel === 'FACEBOOK'
          ? await tx.conversation.findUnique({
              where: { id: conversationId },
              select: {
                pageId: true,
                customer: { select: { fbUserId: true } },
              },
            })
          : await tx.zaloConversation.findFirst({
              where: { id: conversationId, threadType: 'USER' },
              select: { accountId: true, threadId: true },
            });
      if (!source)
        throw new NotFoundException(
          I18nContext.current()!.t('crm.conversationNotFound'),
        );
      const accountId = 'pageId' in source ? source.pageId : source.accountId;
      const externalId =
        'customer' in source ? source.customer.fbUserId : source.threadId;
      this.access.assertSource(scope, channel, accountId);
      const profile = await tx.crmProfile.findFirst({
        where: {
          AND: [
            this.access.profileWhere(scope),
            { identities: { some: { channel, accountId, externalId } } },
          ],
        },
        select: { id: true },
      });
      if (!profile)
        throw new NotFoundException(
          I18nContext.current()!.t('crm.conversationCrmProfileNotAccessible'),
        );
      const eventKey = performanceKey(
        'RESOLUTION',
        scope.scopeKey,
        channel,
        conversationId,
        dto.requestId,
      );
      const kind = dto.resolved ? 'RESOLVED' : 'REOPENED';
      await tx.employeePerformanceEvent.createMany({
        skipDuplicates: true,
        data: [
          {
            eventKey,
            scopeKey: scope.scopeKey,
            actorId: userId,
            channel,
            accountId,
            conversationId,
            kind,
            origin: 'HUMAN',
            occurredAt: new Date(),
          },
        ],
      });
      const event = await tx.employeePerformanceEvent.findUniqueOrThrow({
        where: { eventKey },
      });
      if (event.actorId !== userId || event.kind !== kind)
        throw new ConflictException(
          I18nContext.current()!.t('crm.requestIdAlreadyUsedForResolution'),
        );
      return {
        id: String(event.id),
        channel,
        conversationId,
        resolved: event.kind === 'RESOLVED',
        actorId: event.actorId,
        occurredAt: event.occurredAt,
      };
    });
  }
}
