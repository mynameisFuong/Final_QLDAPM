import { ForbiddenException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';

// Membership alone is insufficient when an owner belongs to multiple organizations.
export async function sharedSenders(
  db: PrismaService,
  actor: string,
  orgId: string,
  ids?: string[],
) {
  const members = await db.organizationMember.findMany({
    where: { orgId },
    select: { userId: true, role: true, orgId: true },
  });
  if (
    !members.some(
      (m) => m.orgId === orgId && m.userId === actor && m.role === 'ADMIN',
    )
  )
    throw new ForbiddenException();
  const accounts = await db.zaloPersonalConnection.findMany({
    where: {
      userId: { in: members.map((m) => m.userId).filter((id) => id !== actor) },
      status: { not: 'DISCONNECTED' },
      ...(ids ? { id: { in: ids } } : {}),
    },
    select: { id: true, userId: true },
  });
  if (!accounts.length) return [];
  const owners = [...new Set(accounts.map((a) => a.userId))];
  const [links, other, users] = await Promise.all([
    db.mcpOrganizationSource.findMany({
      where: {
        kind: 'ZALO_ACCOUNT',
        sourceId: { in: accounts.map((a) => a.id) },
      },
    }),
    db.organizationMember.findMany({
      where: { userId: { in: owners }, orgId: { not: orgId } },
      select: { userId: true },
    }),
    db.user.findMany({
      where: { id: { in: owners } },
      select: { id: true, username: true },
    }),
  ]);
  const names = new Map(users.map((u) => [u.id, u.username]));
  const multi = new Set(other.map((x) => x.userId));
  const assigned = new Map(links.map((x) => [x.sourceId, x.orgId]));
  return accounts
    .filter(
      (a) =>
        names.has(a.userId) &&
        (assigned.has(a.id)
          ? assigned.get(a.id) === orgId
          : !multi.has(a.userId)),
    )
    .map((a) => ({ ...a, ownerName: names.get(a.userId)! }));
}

export async function bulkAdmin(db: PrismaService, actor: string) {
  return (
    !!(await db.user.findFirst({
      where: { id: actor, role: 'admin' },
      select: { id: true },
    })) ||
    !!(await db.organizationMember.findFirst({
      where: { userId: actor, role: 'ADMIN' },
      select: { id: true },
    }))
  );
}

// Capture the chosen organization and owner in the existing immutable import event.
// Never resolve a queued lane against a different org if a connection moves.
export async function laneSender(
  db: PrismaService,
  lane: { campaignId: string; userId: string; accountId: string },
) {
  const event = await db.zaloBulkEvent.findFirst({
    where: { campaignId: lane.campaignId, kind: 'IMPORTED' },
    select: { data: true },
  });
  const snapshot = event?.data as {
    senderOrg?: string;
    senders?: { id: string; userId: string }[];
  } | null;
  const expected = snapshot?.senders?.find((s) => s.id === lane.accountId);
  if (!expected) return lane.userId; // adapter.ready still requires direct ownership
  if (!snapshot?.senderOrg) return null;
  try {
    const current = await sharedSenders(db, lane.userId, snapshot.senderOrg, [
      lane.accountId,
    ]);
    return current.some(
      (a) => a.id === lane.accountId && a.userId === expected.userId,
    )
      ? expected.userId
      : null;
  } catch (e) {
    if (e instanceof ForbiddenException) return null;
    throw e;
  }
}
