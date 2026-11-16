import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CrmAccessService } from './crm-access.service';
import { CrmSourceService } from './crm-source.service';
import { ProfilesService } from './profiles.service';
import { CustomersService } from './customers.service';
import { TagsService } from './tags.service';
import { CrmChannel, Prisma } from '@prisma/client';
import { CrmDataset, ProfileListDto } from './dto/profile.dto';
import { InboxQueryService } from '../inbox/inbox-query.service';
import { InboxController } from '../inbox/inbox.controller';
import { InboxEventsService } from '../inbox/inbox-events.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { EmployeePerformanceService } from './employee-performance.service';
import { EmployeePerformanceRecorder } from './employee-performance-recorder.service';
import {
  EmployeePerformanceQuery,
  MessageOrigin,
} from './dto/employee-performance.dto';

// Never run write tests against the local live database. Opt in on the restored test DB only.
const url = process.env.CRM_TEST_DATABASE_URL;
if (url) {
  const parsed = new URL(url);
  if (
    parsed.hostname !== '127.0.0.1' ||
    parsed.port !== '3311' ||
    parsed.pathname !== '/martech100_crm_verify'
  )
    throw new Error('CRM tests require the isolated restored database');
}
const integration = url ? describe : describe.skip;
integration(
  'CRM transactions and ACLs (isolated MariaDB, cached provider fixtures)',
  () => {
    const p = new PrismaService({
      datasources: {
        db: { url: url ?? 'mysql://offline:offline@127.0.0.1:1/offline' },
      },
    });
    const access = new CrmAccessService(p),
      sources = new CrmSourceService(p, access);
    const service = new ProfilesService(p, access, sources);
    const performance = new EmployeePerformanceService(p, access);
    const recorder = new EmployeePerformanceRecorder(p, access);
    const legacy = new CustomersService(p, access),
      legacyTags = new TagsService(p, access);
    const admin = randomUUID(),
      staff = randomUUID(),
      otherStaff = randomUUID(),
      outsider = randomUUID();
    const orgA = randomUUID(),
      orgB = randomUUID(),
      pageId = randomUUID(),
      resourceId = randomUUID();
    const accountId = randomUUID(),
      otherAccount = randomUUID(),
      groupId = randomUUID();
    const scopes = [`org:${orgA}`, `org:${orgB}`];
    const list = () => new ProfileListDto();
    let fbCustomerId: string;

    const fbSource = {
      channel: CrmChannel.FACEBOOK,
      accountId: pageId,
      externalId: 'fixture-fb-person',
    };
    const zaloSource = {
      channel: CrmChannel.ZALO,
      accountId,
      externalId: 'fixture-zalo-person',
    };
    async function pair() {
      const a = await service.fromSource(admin, fbSource),
        b = await service.fromSource(admin, zaloSource);
      return { a, b };
    }
    const perfQuery = () =>
      Object.assign(new EmployeePerformanceQuery(), {
        period: 'custom',
        from: '2026-10-12',
        to: '2026-10-12',
      });
    async function perfThread() {
      const profile = await service.fromSource(admin, fbSource);
      const conv = await p.conversation.create({
        data: { customerId: fbCustomerId, pageId },
      });
      return { profile, conv };
    }
    async function perfMessage(
      conversationId: string,
      seconds: number,
      outgoing: boolean,
      actor?: string,
      origin = MessageOrigin.HUMAN,
    ) {
      const msg = await p.message.create({
        data: {
          conversationId,
          fbMessageId: randomUUID(),
          isFromPage: outgoing,
          sentAt: new Date(Date.UTC(2026, 9, 12, 2, 0, seconds)),
        },
      });
      if (actor)
        await recorder.confirmed(
          await recorder.prepare(actor, origin),
          'FACEBOOK',
          'fixture-page-' + pageId,
          msg.fbMessageId,
        );
      return msg;
    }
    it('performance attributes multiple actual senders, independent of current assignment', async () => {
      const { profile, conv } = await perfThread();
      await perfMessage(conv.id, 0, false);
      await perfMessage(conv.id, 10, true, staff);
      await perfMessage(conv.id, 20, false);
      const msg = await perfMessage(conv.id, 40, true, otherStaff);
      await recorder.confirmed(
        await recorder.prepare(otherStaff, MessageOrigin.HUMAN),
        'FACEBOOK',
        'fixture-page-' + pageId,
        msg.fbMessageId,
      );
      await service.assign(admin, profile.id, {
        version: profile.version,
        assignedTo: staff,
      });
      const report = await performance.report(admin, perfQuery());
      const a = report.items!.find((r) => r.employee_id === staff)!;
      const b = report.items!.find((r) => r.employee_id === otherStaff)!;
      expect(a.sent_messages).toBe(1);
      expect(b.sent_messages).toBe(1);
      expect(a.assigned_customers).toBe(1);
      expect(b.assigned_customers).toBe(0);
      expect(a.first_response_seconds).toBe(10);
      expect(b.first_response_seconds).toBeNull();
      expect(a.average_response_seconds).toBe(10);
      expect(b.average_response_seconds).toBe(20);
      const total = await performance.report(admin, perfQuery(), true);
      expect(total.metrics!.average_response_seconds).toBe(15);
    });
    it('performance excludes bot, unknown origin and unattributed historical sends', async () => {
      const { conv } = await perfThread();
      await perfMessage(conv.id, 0, false);
      await perfMessage(conv.id, 10, true, staff, MessageOrigin.BOT);
      await perfMessage(conv.id, 20, true, staff, MessageOrigin.UNKNOWN);
      await perfMessage(conv.id, 30, true);
      await perfMessage(conv.id, 40, true, staff);
      const r = (await performance.report(staff, perfQuery())).items![0];
      expect(r.sent_messages).toBe(1);
      expect(r.bot_messages).toBe(1);
      expect(r.unknown_origin_messages).toBe(1);
      expect(r.response_samples).toBe(0);
      expect(r.average_response_seconds).toBeNull();
    });
    it('performance counts explicit resolution, preserves authorship after reassignment and deduplicates organization totals', async () => {
      const { profile, conv } = await perfThread();
      await perfMessage(conv.id, 0, false);
      await service.assign(admin, profile.id, {
        version: profile.version,
        assignedTo: staff,
      });
      const requestId = randomUUID();
      await performance.resolve(staff, 'FACEBOOK', conv.id, {
        requestId,
        resolved: true,
      });
      await performance.resolve(staff, 'FACEBOOK', conv.id, {
        requestId,
        resolved: true,
      });
      await expect(
        performance.resolve(staff, 'FACEBOOK', conv.id, {
          requestId,
          resolved: false,
        }),
      ).rejects.toThrow();
      const current = await service.detail(admin, profile.id);
      await service.assign(admin, profile.id, {
        version: current.version,
        assignedTo: otherStaff,
      });
      await performance.resolve(otherStaff, 'FACEBOOK', conv.id, {
        requestId: randomUUID(),
        resolved: true,
      });
      const result = await performance.report(admin, perfQuery());
      expect(
        result.items!.find((r) => r.employee_id === staff)!
          .handled_conversations,
      ).toBe(1);
      expect(
        result.items!.find((r) => r.employee_id === otherStaff)!
          .handled_conversations,
      ).toBe(1);
      expect(
        (await performance.report(admin, perfQuery(), true)).metrics!
          .handled_conversations,
      ).toBe(1);
      expect(
        result.items!.find((r) => r.employee_id === otherStaff)!
          .waiting_conversations,
      ).toBe(0);
      await performance.resolve(otherStaff, 'FACEBOOK', conv.id, {
        requestId: randomUUID(),
        resolved: false,
      });
      expect(
        (await performance.report(admin, perfQuery())).items!.find(
          (r) => r.employee_id === otherStaff,
        )!.waiting_conversations,
      ).toBe(1);
    });
    it('performance deduplicates a linked multi-channel customer but retains separate conversations', async () => {
      const { profile, conv } = await perfThread();
      const z = await service.fromSource(admin, zaloSource);
      await service.link(admin, profile.id, {
        version: profile.version,
        fromVersion: z.version,
        fromProfileId: z.id,
        identityId: z.identities[0].id,
      });
      const zc = await p.zaloConversation.create({
        data: {
          accountId,
          threadId: zaloSource.externalId,
          threadType: 'USER',
        },
      });
      await perfMessage(conv.id, 0, false);
      await p.zaloMessage.create({
        data: {
          conversationId: zc.id,
          zaloMessageId: randomUUID(),
          isFromSelf: false,
          sentAt: new Date(Date.UTC(2026, 9, 12, 2)),
        },
      });
      const all = (await performance.report(admin, perfQuery(), true)).metrics!;
      expect(all.assigned_customers).toBe(1);
      expect(all.waiting_conversations).toBe(2);
      for (const channel of [CrmChannel.FACEBOOK, CrmChannel.ZALO]) {
        const data = (
          await performance.report(
            admin,
            Object.assign(perfQuery(), { channel }),
            true,
          )
        ).metrics!;
        expect(data.assigned_customers).toBe(1);
        expect(data.waiting_conversations).toBe(1);
      }
    });
    it('performance denies cross-org and colleague filters and unauthorized resolutions', async () => {
      const { conv } = await perfThread();
      await expect(
        performance.report(
          staff,
          Object.assign(perfQuery(), { employeeId: otherStaff }),
        ),
      ).rejects.toThrow();
      await expect(
        performance.report(
          admin,
          Object.assign(perfQuery(), { employeeId: outsider }),
        ),
      ).rejects.toThrow();
      await expect(
        performance.resolve(outsider, 'FACEBOOK', conv.id, {
          requestId: randomUUID(),
          resolved: true,
        }),
      ).rejects.toThrow();
      await expect(
        performance.resolve(staff, 'FACEBOOK', conv.id, {
          requestId: randomUUID(),
          resolved: true,
        }),
      ).rejects.toThrow();
      expect(
        (await performance.report(outsider, perfQuery(), true)).metrics!
          .sent_messages,
      ).toBe(0);
    });
    it('performance returns null response time for empty periods and database pagination', async () => {
      const q = Object.assign(perfQuery(), {
        from: '2020-01-01',
        to: '2020-01-01',
        limit: 1,
      });
      const r = await performance.report(admin, q);
      expect(r.total).toBe(3);
      expect(r.items).toHaveLength(1);
      expect(r.items![0].average_response_seconds).toBeNull();
      expect(r.items![0].sent_messages).toBe(0);
      expect(r.items![0].new_customers).toBe(0);
      expect(r.items![0].rank).toBeNull();
    });
    it('performance uses one indexed aggregate query for 5000 messages and 500 profiles', async () => {
      const { conv } = await perfThread();
      await p.crmProfile.createMany({
        data: Array.from({ length: 500 }, () => ({
          scopeKey: `org:${orgA}`,
          source: 'MANUAL',
          createdBy: staff,
          assignedTo: staff,
        })),
      });
      await p.message.createMany({
        data: Array.from({ length: 5000 }, (_, i) => ({
          conversationId: conv.id,
          fbMessageId: randomUUID(),
          isFromPage: false,
          sentAt: new Date(Date.UTC(2026, 9, 12, 2, 0, i)),
        })),
      });
      await perfMessage(conv.id, 5010, true, staff);
      const original = p.$queryRaw.bind(p);
      const query = jest.spyOn(p, '$queryRaw');
      try {
        const start = Date.now();
        const result = await performance.report(
          admin,
          Object.assign(perfQuery(), { limit: 1 }),
        );
        expect(result.items).toHaveLength(1);
        expect(result.items![0].employee_id).toBe(staff);
        expect(result.items![0].assigned_customers).toBe(500);
        expect(query).toHaveBeenCalledTimes(1);
        const sql = query.mock.calls[0][0];
        const plan: Record<string, unknown>[] = await original(
          Prisma.sql`EXPLAIN ${sql}`,
        );
        expect(
          plan.some((row) => String(row.key).includes('conversation_id')),
        ).toBe(true);
        expect(Date.now() - start).toBeLessThan(5000);
      } finally {
        query.mockRestore();
      }
    });
    it('automatically imports and refreshes source fields without duplication', async () => {
      const dto = { dataset: CrmDataset.ZALO_FRIENDS, limit: 100 };
      const first = await service.automaticSync(staff, dto);
      expect(first.created).toBe(1);
      await p.zaloFriend.updateMany({
        where: { accountId },
        data: { name: 'Updated source name' },
      });
      const second = await service.automaticSync(staff, dto);
      expect(second.created).toBe(0);
      expect(second.updated).toBe(1);
      const third = await service.automaticSync(staff, dto);
      expect(third.updated).toBe(0);
      expect((await service.detail(staff, first.profiles[0])).name).toBe(
        'Updated source name',
      );
    });
    it('preserves manual name, null avatar, notes, assignment and tags during automatic sync', async () => {
      const initial = await service.fromSource(staff, zaloSource);
      await service.update(staff, initial.id, {
        version: initial.version,
        name: 'Manual CRM name',
        avatarUrl: null,
      });
      await service.note(staff, initial.id, {
        content: 'Keep this internal note',
      });
      const tag = await service.createTag(staff, {
        name: 'Manual tag',
        color: '#123456',
      });
      const before = await service.detail(staff, initial.id);
      await service.tags(staff, initial.id, {
        version: before.version,
        tags: [tag.id],
      });
      await p.zaloFriend.updateMany({
        where: { accountId },
        data: {
          name: 'Provider name',
          avatar: 'https://example.com/avatar.jpg',
        },
      });
      await service.automaticSync(staff, {
        dataset: CrmDataset.ZALO_FRIENDS,
        limit: 100,
      });
      const after = await service.detail(staff, initial.id);
      expect(after.name).toBe('Manual CRM name');
      expect(after.avatarUrl).toBeNull();
      expect(after.assignedTo).toBe(staff);
      expect(after.tags.map((t) => t.id)).toEqual([tag.id]);
      expect((await service.notes(staff, initial.id, list())).total).toBe(1);
    });
    it('automatic reconciliation never imports another organization account', async () => {
      await service.automaticSync(staff, {
        dataset: CrmDataset.ZALO_FRIENDS,
        limit: 100,
      });
      const rows = await p.crmIdentity.findMany({
        where: { scopeKey: `org:${orgA}` },
      });
      expect(rows.some((r) => r.accountId === otherAccount)).toBe(false);
      expect(rows.filter((r) => r.accountId === accountId)).toHaveLength(1);
    });
    beforeAll(async () => {
      await p.$connect();
      await p.user.createMany({
        data: [admin, staff, otherStaff, outsider].map((id) => ({
          id,
          username: 'crm-' + id.slice(0, 16),
          email: id + '@fixture.invalid',
          passwordHash: 'not-a-real-login',
        })),
      });
      await p.organization.createMany({
        data: [
          { id: orgA, name: 'CRM fixture A', createdBy: admin },
          { id: orgB, name: 'CRM fixture B', createdBy: outsider },
        ],
      });
      await p.organizationMember.createMany({
        data: [
          { orgId: orgA, userId: admin, role: 'ADMIN' },
          { orgId: orgA, userId: staff, role: 'MEMBER' },
          { orgId: orgA, userId: otherStaff, role: 'MEMBER' },
          { orgId: orgB, userId: outsider, role: 'ADMIN' },
        ],
      });
      await p.facebookPage.create({
        data: {
          id: pageId,
          pageId: 'fixture-page-' + pageId,
          pageName: 'Fixture Page',
        },
      });
      await p.facebookPageResource.create({
        data: {
          id: resourceId,
          facebookPageId: 'fixture-page-' + pageId,
          name: 'Fixture Page',
        },
      });
      await p.userPagePermission.createMany({
        data: [admin, staff, otherStaff].map((userId) => ({
          userId,
          pageId: resourceId,
          canView: true,
        })),
      });
      await p.zaloPersonalConnection.createMany({
        data: [
          { id: accountId, userId: staff },
          { id: otherAccount, userId: outsider },
        ],
      });
    });
    beforeEach(async () => {
      fbCustomerId = (
        await p.customer.create({
          data: {
            pageId,
            fbUserId: fbSource.externalId,
            name: 'Same fixture name',
            phone: 'fixture-phone',
          },
        })
      ).id;
      await p.zaloFriend.create({
        data: {
          accountId,
          zaloUserId: zaloSource.externalId,
          name: 'Same fixture name',
          profile: { phoneNumber: 'fixture-phone' },
          lastSeenAt: new Date(),
          syncedAt: new Date(),
        },
      });
      await p.zaloConversation.create({
        data: {
          id: groupId,
          accountId,
          threadId: 'fixture-group',
          threadType: 'GROUP',
          displayName: 'Same fixture name',
        },
      });
    });
    afterEach(async () => {
      await p.employeePerformanceEvent.deleteMany({
        where: { scopeKey: { in: scopes } },
      });
      await p.crmActivity.deleteMany({ where: { scopeKey: { in: scopes } } });
      await p.crmProfileTag.deleteMany({
        where: { profile: { scopeKey: { in: scopes } } },
      });
      await p.crmIdentity.deleteMany({ where: { scopeKey: { in: scopes } } });
      await p.crmProfile.deleteMany({ where: { scopeKey: { in: scopes } } });
      await p.crmTag.deleteMany({ where: { scopeKey: { in: scopes } } });
      await p.customer.deleteMany({ where: { pageId } });
      await p.tag.deleteMany({ where: { pageId } });
      await p.zaloFriend.deleteMany({
        where: { accountId: { in: [accountId, otherAccount] } },
      });
      await p.zaloConversation.deleteMany({
        where: { accountId: { in: [accountId, otherAccount] } },
      });
      await p.userPagePermission.updateMany({
        where: { pageId: resourceId },
        data: { canView: true },
      });
    });
    afterAll(async () => {
      await p.facebookPage.delete({ where: { id: pageId } });
      await p.facebookPageResource.delete({ where: { id: resourceId } });
      await p.zaloPersonalConnection.deleteMany({
        where: { id: { in: [accountId, otherAccount] } },
      });
      await p.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } });
      await p.user.deleteMany({
        where: { id: { in: [admin, staff, otherStaff, outsider] } },
      });
      await p.$disconnect();
    });

    it('imports by stable identity, never merges identical names/phones, excludes groups, repeats without duplicates', async () => {
      const { a, b } = await pair();
      expect(a.id).not.toBe(b.id);
      expect((await service.fromSource(admin, zaloSource)).id).toBe(b.id);
      expect(
        await service.sync(admin, {
          dataset: CrmDataset.ZALO_FRIENDS,
          limit: 50,
        }),
      ).toMatchObject({ created: 0, existing: 1, providerCalled: false });
      expect(
        await service.sync(admin, {
          dataset: CrmDataset.ZALO_CONVERSATIONS,
          limit: 50,
        }),
      ).toMatchObject({ created: 0 });
      expect(
        await p.crmIdentity.count({ where: { scopeKey: scopes[0] } }),
      ).toBe(2);
    });

    it('links and splits atomically, preserves notes/history and repeat sync keeps the chosen link', async () => {
      const { a, b } = await pair();
      await service.note(admin, a.id, { content: 'Internal fixture note' });
      await service.note(admin, b.id, { content: 'Source fixture note' });
      await service.link(admin, a.id, {
        identityId: b.identities[0].id,
        fromProfileId: b.id,
        version: a.version,
        fromVersion: b.version,
      });
      const linked = await service.fromSource(admin, zaloSource);
      expect(linked.id).toBe(a.id);
      expect(linked.identities).toHaveLength(2);
      const notes = await service.notes(admin, a.id, list());
      expect(notes.total).toBe(2);
      expect(
        notes.items.find((n) => n.action === 'NOTE_IMPORTED'),
      ).toMatchObject({
        data: { content: 'Source fixture note', originActorId: admin },
      });
      await expect(service.detail(admin, b.id)).rejects.toThrow(
        'not accessible',
      );
      const split = await service.split(admin, a.id, {
        identityId: b.identities[0].id,
        version: linked.version,
      });
      expect((await service.detail(admin, a.id)).identities).toHaveLength(1);
      expect(
        (await service.detail(admin, split.profileId)).identities,
      ).toHaveLength(1);
      expect(
        (await service.activity(admin, a.id, list())).items.some(
          (i) => i.action === 'NOTE_CREATED',
        ),
      ).toBe(true);
      expect(await p.customer.count({ where: { id: fbCustomerId } })).toBe(1);
      expect(await p.zaloFriend.count({ where: { accountId } })).toBe(1);
    });

    it('rejects stale versions without partial movement or orphan profiles', async () => {
      const { a, b } = await pair();
      const before = await p.crmActivity.count({
        where: { scopeKey: scopes[0] },
      });
      await expect(
        service.link(admin, a.id, {
          identityId: b.identities[0].id,
          fromProfileId: b.id,
          version: 99,
          fromVersion: 0,
        }),
      ).rejects.toThrow('changed');
      expect((await service.detail(admin, b.id)).identities[0].id).toBe(
        b.identities[0].id,
      );
      expect(
        await p.crmActivity.count({ where: { scopeKey: scopes[0] } }),
      ).toBe(before);
      expect(await p.crmProfile.count({ where: { scopeKey: scopes[0] } })).toBe(
        2,
      );
    });

    it('handles concurrent reconciliation without duplicate identities or orphan profiles', async () => {
      const results = await Promise.allSettled([
        service.fromSource(admin, zaloSource),
        service.fromSource(admin, zaloSource),
      ]);
      expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
      const identities = await p.crmIdentity.findMany({
        where: { scopeKey: scopes[0] },
      });
      expect(identities).toHaveLength(1);
      expect(await p.crmProfile.count({ where: { scopeKey: scopes[0] } })).toBe(
        1,
      );
    });

    it('enforces cross-organization, Page and account isolation on read/write/link', async () => {
      const { a, b } = await pair();
      await expect(service.detail(outsider, a.id)).rejects.toThrow(
        'not accessible',
      );
      await expect(
        service.update(outsider, a.id, { name: 'attack', version: 0 }),
      ).rejects.toThrow('not accessible');
      await expect(service.fromSource(outsider, zaloSource)).rejects.toThrow(
        'not accessible',
      );
      await expect(
        service.link(outsider, a.id, {
          identityId: b.identities[0].id,
          fromProfileId: b.id,
          version: 0,
          fromVersion: 0,
        }),
      ).rejects.toThrow('not accessible');
      expect((await service.list(outsider, list())).items).toHaveLength(0);
      expect(await legacy.findAll(outsider, {})).toHaveLength(0);
      await expect(
        legacy.addNote(outsider, fbCustomerId, { content: 'attack' }),
      ).rejects.toThrow('not found');
      await expect(
        legacyTags.create(outsider, { pageId, name: 'attack' }),
      ).rejects.toThrow('not accessible');
    });

    it('requires assignment AND source permissions, and rejects invalid assignees', async () => {
      const { a, b } = await pair();
      await service.link(admin, a.id, {
        identityId: b.identities[0].id,
        fromProfileId: b.id,
        version: 0,
        fromVersion: 0,
      });
      await expect(
        service.assign(admin, a.id, { assignedTo: outsider, version: 1 }),
      ).rejects.toThrow('not in this organization');
      await expect(
        service.assign(admin, a.id, { assignedTo: otherStaff, version: 1 }),
      ).rejects.toThrow('not accessible');
      await service.assign(admin, a.id, { assignedTo: staff, version: 1 });
      expect((await service.detail(staff, a.id)).assignedTo).toBe(staff);
      await expect(service.detail(otherStaff, a.id)).rejects.toThrow(
        'not accessible',
      );
      expect(await legacy.findAll(otherStaff, {})).toHaveLength(0);
      await expect(
        legacy.addNote(otherStaff, fbCustomerId, {
          content: 'assignment bypass',
        }),
      ).rejects.toThrow('not found');
      await expect(
        service.assign(staff, a.id, { assignedTo: otherStaff, version: 2 }),
      ).rejects.toThrow('admins');
      await p.userPagePermission.update({
        where: { userId_pageId: { userId: staff, pageId: resourceId } },
        data: { canView: false },
      });
      await expect(service.detail(staff, a.id)).rejects.toThrow(
        'not accessible',
      );
      expect((await service.list(staff, list())).total).toBe(0);
    });

    it('stores multiple tags and audited profile changes; rejects cross-scope tags', async () => {
      const { a } = await pair();
      const one = await service.createTag(admin, { name: 'One' }),
        two = await service.createTag(admin, { name: 'Two' });
      const foreign = await service.createTag(outsider, { name: 'Foreign' });
      await expect(
        service.tags(admin, a.id, { tags: [foreign.id], version: 0 }),
      ).rejects.toThrow('not in this CRM scope');
      await service.tags(admin, a.id, { tags: [one.id, two.id], version: 0 });
      await service.update(admin, a.id, {
        name: 'Edited fixture name',
        version: 1,
      });
      const detail = await service.detail(admin, a.id);
      expect(detail.tags).toHaveLength(2);
      expect(detail.name).toBe('Edited fixture name');
      const q = Object.assign(list(), {
        tagId: one.id,
        channel: CrmChannel.FACEBOOK,
        search: 'Edited',
      });
      expect((await service.list(admin, q)).total).toBe(1);
      const events = (await service.activity(admin, a.id, list())).items;
      expect(events.find((e) => e.action === 'UPDATED')).toMatchObject({
        actorId: admin,
        data: {
          before: { name: 'Same fixture name' },
          after: { name: 'Edited fixture name' },
        },
      });
      await expect(
        service.update(admin, a.id, { name: '   ', version: 2 }),
      ).rejects.toThrow('Empty');
    });

    it('paginates mixed-channel history at identical timestamps without duplicates and hides recalled/deleted content', async () => {
      const timestamp = new Date('2026-10-01T00:00:00Z');
      const fb = await p.conversation.create({
        data: { customerId: fbCustomerId, pageId },
      });
      const z = await p.zaloConversation.create({
        data: {
          accountId,
          threadId: zaloSource.externalId,
          lastMessageAt: timestamp,
        },
      });
      await p.message.createMany({
        data: [0, 1, 2].map((n) => ({
          conversationId: fb.id,
          fbMessageId: 'fixture-' + randomUUID(),
          sentAt: timestamp,
          body: 'FB fixture ' + n,
        })),
      });
      await p.zaloMessage.createMany({
        data: [0, 1, 2, 3].map((n) => ({
          conversationId: z.id,
          zaloMessageId: 'fixture-' + n,
          sentAt: timestamp,
          body: 'Zalo fixture ' + n,
          attachment: { url: 'https://fixture.invalid/media-' + n },
          undoneAt: n === 0 ? timestamp : null,
          hiddenForSelfAt: n === 2 ? timestamp : null,
          deletedAt: n === 3 ? timestamp : null,
        })),
      });
      const { a, b } = await pair();
      await service.link(admin, a.id, {
        identityId: b.identities[0].id,
        fromProfileId: b.id,
        version: 0,
        fromVersion: 0,
      });
      const items: { key: string; body: string | null }[] = [];
      let cursor: string | undefined;
      for (let count = 0; count < 10; count++) {
        const page = await service.interactions(admin, a.id, {
          limit: 2,
          cursor,
        });
        items.push(...page.items);
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      expect(items).toHaveLength(5);
      expect(new Set(items.map((i) => i.key)).size).toBe(5);
      expect(items.filter((i) => i.body === null)).toHaveLength(1);
      expect((await service.detail(admin, a.id)).lastInteractionAt).toEqual(
        timestamp,
      );
      await expect(
        service.interactions(admin, a.id, { limit: 2, cursor: 'invalid' }),
      ).rejects.toThrow('Invalid history cursor');
      expect(await p.message.count({ where: { conversationId: fb.id } })).toBe(
        3,
      );
      expect(
        await p.zaloMessage.count({ where: { conversationId: z.id } }),
      ).toBe(4);
    });

    it('keeps legacy notes isolated by organization and audits authorized legacy changes', async () => {
      const { a } = await pair();
      await p.customerNote.create({
        data: {
          customerId: fbCustomerId,
          userId: outsider,
          content: 'Foreign internal note',
        },
      });
      await legacy.addNote(admin, fbCustomerId, {
        content: 'Our internal note',
      });
      const notes = await service.sourceNotes(admin, a.id, list());
      expect(notes.total).toBe(1);
      expect(notes.items[0].content).toBe('Our internal note');
      expect(
        await p.crmActivity.count({
          where: {
            scopeKey: scopes[0],
            action: 'LEGACY_NOTE_CREATED',
            actorId: admin,
          },
        }),
      ).toBe(1);
      await service.update(admin, a.id, {
        version: 0,
        phone: null,
        avatarUrl: null,
        email: null,
      });
      expect((await service.detail(admin, a.id)).phone).toBe(null);
      await expect(
        service.update(admin, a.id, {
          version: 1,
          avatarUrl: 'javascript:attack',
        }),
      ).rejects.toThrow('Invalid avatar');
    });

    it('batches source reads independently of profile count', async () => {
      await p.zaloFriend.createMany({
        data: Array.from({ length: 20 }, (_, i) => ({
          accountId,
          zaloUserId: 'fixture-person-' + i,
          name: 'Repeated fixture name',
          profile: {},
          lastSeenAt: new Date(),
          syncedAt: new Date(),
        })),
      });
      await service.sync(admin, {
        dataset: CrmDataset.ZALO_FRIENDS,
        limit: 100,
      });
      const friends = jest.spyOn(p.zaloFriend, 'findMany'),
        conversations = jest.spyOn(p.zaloConversation, 'findMany');
      friends.mockClear();
      conversations.mockClear();
      const page = await service.list(
        admin,
        Object.assign(list(), { limit: 100 }),
      );
      expect(page.total).toBe(21);
      expect(friends).toHaveBeenCalledTimes(1);
      expect(conversations).toHaveBeenCalledTimes(1);
      friends.mockRestore();
      conversations.mockRestore();
    });

    it('protects legacy Facebook history/SSE and refuses unauthorized provider operations (mock send only)', async () => {
      const conversation = await p.conversation.create({
        data: { pageId, customerId: fbCustomerId },
      });
      const query = new InboxQueryService(
          p,
          new NotificationsService(p),
          access,
        ),
        events = new InboxEventsService();
      const provider = {
        sendMessage: jest.fn().mockResolvedValue({ sent: true }),
        syncPages: jest.fn(),
      };
      const controller = new InboxController(
        query,
        provider as never,
        events,
        access,
        {} as never,
      );
      const unauthorized = { id: outsider } as AuthenticatedUser,
        authorized = { id: staff } as AuthenticatedUser;
      expect(
        (await query.listConversations(outsider)).conversations,
      ).toHaveLength(0);
      await expect(
        query.getOlderMessages(outsider, conversation.id, new Date()),
      ).rejects.toThrow();
      await expect(
        query.setPinned(outsider, conversation.id, true),
      ).rejects.toThrow();
      await expect(
        controller.sync(unauthorized, { pageIds: [pageId] }),
      ).rejects.toThrow();
      expect(await controller.sync(unauthorized, {})).toMatchObject({
        pagesSynced: 0,
      });
      expect(provider.syncPages).not.toHaveBeenCalled();
      await expect(
        controller.sendMessage(unauthorized, {
          pageId: 'fixture-page-' + pageId,
          recipientId: 'fixture-peer',
          message: 'Fixture mock only',
        }),
      ).rejects.toThrow('permission');
      expect(provider.sendMessage).not.toHaveBeenCalled();
      expect((await query.listConversations(staff)).conversations).toHaveLength(
        1,
      );
      const received: unknown[] = [];
      let notify!: () => void;
      const delivered = new Promise<void>((resolve) => {
        notify = resolve;
      });
      const subscription = controller.stream(authorized).subscribe((event) => {
        if (event.type === 'conversation') {
          received.push(event);
          notify();
        }
      });
      const permissionCheck = jest.spyOn(access, 'canViewFacebookConversation');
      permissionCheck.mockRejectedValueOnce(new Error('temporary DB failure'));
      events.emitConversationChanged(conversation.id);
      events.emitConversationChanged(conversation.id);
      await delivered;
      expect(received).toHaveLength(1);
      await p.userPagePermission.update({
        where: { userId_pageId: { userId: staff, pageId: resourceId } },
        data: { canView: false },
      });
      events.emitConversationChanged(conversation.id);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(received).toHaveLength(1);
      subscription.unsubscribe();
      permissionCheck.mockRestore();
    });

    it('returns scoped pagination and channel statistics without exposing credentials', async () => {
      await pair();
      const page = await service.list(
        admin,
        Object.assign(list(), { limit: 1 }),
      );
      expect(page.total).toBe(2);
      expect(page.items).toHaveLength(1);
      expect(JSON.stringify(page)).not.toMatch(
        /encryptedCredential|passwordHash|pageAccessToken/,
      );
      expect(await service.stats(admin)).toMatchObject({
        totalCustomers: 2,
        identitiesByChannel: [
          { channel: 'FACEBOOK', count: 1 },
          { channel: 'ZALO', count: 1 },
        ],
      });
      expect(await service.stats(outsider)).toMatchObject({
        totalCustomers: 0,
      });
    });
  },
);
