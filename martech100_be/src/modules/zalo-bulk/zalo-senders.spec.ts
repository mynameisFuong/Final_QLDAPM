import { ForbiddenException } from '@nestjs/common';
import { sharedSenders, laneSender } from './zalo-senders';

const lane = { userId: 'admin', campaignId: 'campaign', accountId: 'nick' };
function setup() {
  const members = [
    { orgId: 'A', userId: 'admin', role: 'ADMIN' },
    { orgId: 'A', userId: 'member', role: 'MEMBER' },
  ];
  const account = { id: 'nick', userId: 'member' };
  const other = [{ userId: 'member' }];
  const links = [{ sourceId: 'nick', orgId: 'A' }];
  const event = { senderOrg: 'A', senders: [{ ...account }] };
  const db = {
    organizationMember: {
      findMany: async ({ where }: any) => (where.userId ? other : members),
    },
    zaloPersonalConnection: {
      findMany: async ({ where }: any) =>
        where.userId.in.includes(account.userId) ? [account] : [],
    },
    mcpOrganizationSource: { findMany: async () => links },
    user: { findMany: async () => [{ id: 'member', username: 'phuongnn' }] },
    zaloBulkEvent: { findFirst: async () => ({ data: event }) },
  } as any;
  return { db, members, links, other, event };
}
it('uses the linked owner and keeps the campaign creator', async () => {
  const { db } = setup();
  expect(await sharedSenders(db, 'admin', 'A')).toEqual([
    { id: 'nick', userId: 'member', ownerName: 'phuongnn' },
  ]);
  expect(await laneSender(db, lane)).toBe('member');
  expect(lane.userId).toBe('admin');
});
it('requires assignment for multi-org accounts', async () => {
  const { db, links, other } = setup();
  links.length = 0;
  expect(await laneSender(db, lane)).toBeNull();
  other.length = 0;
  expect(await laneSender(db, lane)).toBe('member');
});
it('stops after reassignment, removal or demotion', async () => {
  const { db, members, links } = setup();
  links[0].orgId = 'B';
  expect(await laneSender(db, lane)).toBeNull();
  links[0].orgId = 'A';
  members.pop();
  expect(await laneSender(db, lane)).toBeNull();
  members[0].role = 'MEMBER';
  await expect(sharedSenders(db, 'admin', 'A')).rejects.toThrow(
    ForbiddenException,
  );
  expect(await laneSender(db, lane)).toBeNull();
});
it('leaves old campaigns bound to their creator', async () => {
  const { db, event } = setup();
  event.senders = [];
  expect(await laneSender(db, lane)).toBe('admin');
});
