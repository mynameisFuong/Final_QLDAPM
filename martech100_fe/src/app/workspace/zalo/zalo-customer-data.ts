export type CustomerIdentity = {
  id: string; channel: string; accountId: string; externalId: string;
  source: { accountLabel: string | null; conversationId: string | null; name: string | null } | null;
};
export type CustomerProfile = {
  id: string; name: string; assignedTo: string | null;
  identities: CustomerIdentity[]; tags: { id: string; name: string; color: string }[];
};
export type CustomerNote = { id: string; createdAt: string; data: { content?: string } };
export type CustomerInteraction = {
  key: string; channel: string; conversationId: string; body: string | null;
  sentAt: string; outgoing: boolean; undoneAt?: string | null; accountLabel?: string | null;
};
export type CustomerContext = {
  profile: CustomerProfile | null; assignee: string | null;
  notes: { items: CustomerNote[]; total: number } | null;
  interactions: { items: CustomerInteraction[]; nextCursor: string | null } | null;
  errors: string[];
};

/** Names are not identity keys: the same customer name can belong to different people. */
export function matchesCustomerIdentity(profile: CustomerProfile, accountId: string, externalId: string) {
  return profile.identities.some((identity) => identity.channel === "ZALO" &&
    identity.accountId === accountId && identity.externalId === externalId);
}
