/** A provider message id is evidence of acceptance, never a delivery receipt. */
export function confirmedZaloMessageId(value: unknown): string | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
  }
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id && !['0', 'undefined', 'null'].includes(id) ? id : null;
}

/** Preserve upstream confirmation when subsequent local persistence fails. */
export class ZaloConfirmedSendPersistenceError extends Error {
  constructor(readonly providerMessageId: string) {
    super('Zalo confirmed the send, but local message persistence failed');
  }
}
