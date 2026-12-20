import { Prisma } from '@prisma/client';
import { FacebookSendAttemptService } from './facebook-send-attempt.service';

const payload = {
  pageId: 'page',
  recipientId: 'recipient',
  text: 'Hello',
  origin: 'BOT',
};

function fixture() {
  let attempt: Record<string, unknown> | undefined;
  const model = {
    create: jest.fn(async ({ data }) => {
      if (attempt)
        throw new Prisma.PrismaClientKnownRequestError('duplicate', {
          code: 'P2002',
          clientVersion: 'test',
        });
      attempt = { ...data };
    }),
    update: jest.fn(async ({ data }) => {
      Object.assign(attempt!, data);
    }),
    updateMany: jest.fn(async ({ data }) => {
      Object.assign(attempt!, data);
    }),
    findUnique: jest.fn(async () => attempt),
  };
  return {
    service: new FacebookSendAttemptService({
      facebookSendAttempt: model,
    } as never),
    model,
  };
}

it('returns the recorded provider confirmation after a lost response and refuses a changed payload', async () => {
  const { service } = fixture();
  const provider = jest.fn(
    async (confirm: (result: object) => Promise<void>) => {
      await confirm([{ id: 'provider-id' }]);
      throw new Error('local persistence failed after provider confirmation');
    },
  );
  await expect(
    service.execute('actor', 'key', payload, provider),
  ).rejects.toMatchObject({
    response: { error: 'FACEBOOK_SEND_LOCAL_SYNC_PENDING' },
  });
  await expect(
    service.execute('actor', 'key', payload, provider),
  ).resolves.toEqual([{ id: 'provider-id' }]);
  await expect(
    service.execute(
      'actor',
      'key',
      { ...payload, text: 'Different' },
      provider,
    ),
  ).rejects.toMatchObject({
    response: { error: 'IDEMPOTENCY_PAYLOAD_MISMATCH' },
  });
  expect(provider).toHaveBeenCalledTimes(1);
});

it('never dispatches a second send while pending or after the provider response is lost', async () => {
  const { service } = fixture();
  let rejectProvider!: (error: Error) => void;
  const provider = jest.fn(
    () =>
      new Promise<never>((_, reject) => {
        rejectProvider = reject;
      }),
  );
  const first = service.execute('actor', 'key', payload, provider);
  await expect(
    service.execute('actor', 'key', payload, provider),
  ).rejects.toMatchObject({
    response: { error: 'FACEBOOK_SEND_UNCERTAIN' },
  });
  rejectProvider(new Error('socket closed'));
  await expect(first).rejects.toMatchObject({
    response: { error: 'FACEBOOK_SEND_UNCERTAIN' },
  });
  await expect(service.status('actor', 'key')).resolves.toMatchObject({
    status: 'UNCERTAIN',
  });
  await expect(
    service.execute('actor', 'key', payload, provider),
  ).rejects.toMatchObject({
    response: { error: 'FACEBOOK_SEND_UNCERTAIN' },
  });
  expect(provider).toHaveBeenCalledTimes(1);
});
