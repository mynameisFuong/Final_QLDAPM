import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxConversationService } from './zalo-inbox-conversation.service';
import {
  callOf,
  ZaloInboxQueryService,
  voiceOf,
} from './zalo-inbox-query.service';
import { ZaloInboxSyncService } from './zalo-inbox-sync.service';
import { ZALO_VOICE_BYTES, validateZaloVoice } from './zalo-upload-validation';

/** `frames` ADTS frames at 44.1 kHz: 1024 samples (~23.2 ms) each. */
function aac(frames: number) {
  const length = 107;
  const frame = Buffer.alloc(length);
  frame[0] = 0xff;
  frame[1] = 0xf1;
  frame[2] = 0x50;
  frame[3] = (length >> 11) & 0x03;
  frame[4] = (length >> 3) & 0xff;
  frame[5] = ((length & 0x07) << 5) | 0x1f;
  frame[6] = 0xfc;
  return Buffer.concat(Array.from({ length: frames }, () => frame));
}

function box(name: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8, 0);
  header.write(name, 4, 'ascii');
  return Buffer.concat([header, payload]);
}

/** A minimal M4A; `duration` 0 mimics a fragmented MediaRecorder file. */
function m4a(duration: number, timescale = 1000) {
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(timescale, 12);
  mvhd.writeUInt32BE(duration, 16);
  return Buffer.concat([
    box('ftyp', Buffer.from('M4A \0\0\0\0')),
    box('moov', box('mvhd', mvhd)),
  ]);
}

const voiceFile = (buffer: Buffer, mimetype = 'audio/aac') => ({
  buffer,
  mimetype,
  originalname: 'recording',
});

describe('validateZaloVoice', () => {
  it('measures AAC and M4A durations and never trusts the upload name', () => {
    const adts = validateZaloVoice(voiceFile(aac(50)));
    expect(adts.durationMs).toBe(1161);
    expect(adts.durationSource).toBe('MEASURED');
    expect(adts.attachment.filename).toMatch(/^voice-\d+\.aac$/);
    expect(adts.sha256).toMatch(/^[a-f0-9]{64}$/);

    const mp4 = validateZaloVoice(
      voiceFile(m4a(4200), 'audio/mp4;codecs=mp4a.40.2'),
      999_999,
    );
    expect(mp4.durationMs).toBe(4200);
    expect(mp4.attachment.contentType).toBe('audio/mp4');
    expect(mp4.attachment.filename).toMatch(/\.m4a$/);
  });

  it('falls back to the recorder clock only for a fragmented file', () => {
    expect(
      validateZaloVoice(voiceFile(m4a(0), 'audio/x-m4a'), 3000),
    ).toMatchObject({ durationMs: 3000, durationSource: 'CLIENT' });
    expect(validateZaloVoice(voiceFile(m4a(0), 'audio/mp4'))).toMatchObject({
      durationMs: null,
      durationSource: 'UNKNOWN',
    });
  });

  it.each([
    ['VOICE_REQUIRED', undefined],
    ['VOICE_REQUIRED', voiceFile(Buffer.alloc(0))],
    ['UNSUPPORTED_VOICE_FORMAT', voiceFile(aac(50), 'audio/webm')],
    ['UNSUPPORTED_VOICE_FORMAT', voiceFile(aac(50), 'audio/ogg')],
    ['UNSUPPORTED_VOICE_FORMAT', voiceFile(Buffer.from('nope'), 'audio/aac')],
    ['UNSUPPORTED_VOICE_FORMAT', voiceFile(aac(50), 'audio/mp4')],
    ['VOICE_DURATION_INVALID', voiceFile(aac(10))],
    ['VOICE_DURATION_INVALID', voiceFile(m4a(301_000), 'audio/mp4')],
    [
      'VOICE_TOO_LARGE',
      voiceFile(
        Buffer.concat([m4a(1000), Buffer.alloc(ZALO_VOICE_BYTES)]),
        'audio/mp4',
      ),
    ],
  ])('rejects %s', (code, file) => {
    try {
      validateZaloVoice(file);
      throw new Error('expected a rejection');
    } catch (error) {
      expect((error as { response?: { code?: string } }).response?.code).toBe(
        code,
      );
    }
  });
});

describe('voiceOf', () => {
  it('reads Zalo and locally stored voice payloads, and nothing else', () => {
    expect(
      voiceOf({
        messageType: 'chat.voice',
        undoneAt: null,
        attachment: {
          href: 'https://voice.example/a.aac',
          params: '{"fileSize":2048}',
        },
      }),
    ).toEqual({
      url: 'https://voice.example/a.aac',
      contentType: null,
      fileSize: 2048,
      durationMs: null,
    });
    expect(
      voiceOf({
        messageType: 'chat.voice',
        undoneAt: null,
        attachment: {
          href: 'https://voice.example/b.m4a',
          contentType: 'audio/mp4',
          fileSize: 10,
          durationMs: 1500,
        },
      }),
    ).toMatchObject({ contentType: 'audio/mp4', durationMs: 1500 });
    const base = { messageType: 'chat.voice', undoneAt: null };
    expect(voiceOf({ ...base, attachment: { href: 'http://x/a.aac' } })).toBe(
      null,
    );
    expect(voiceOf({ ...base, attachment: { params: 'not json' } })).toBe(null);
    expect(
      voiceOf({
        ...base,
        undoneAt: new Date(),
        attachment: { href: 'https://voice.example/a.aac' },
      }),
    ).toBe(null);
    expect(
      voiceOf({
        messageType: 'chat.photo',
        undoneAt: null,
        attachment: { href: 'https://voice.example/a.aac' },
      }),
    ).toBe(null);
  });

  it('serves voice metadata only inside the owner scope', async () => {
    const prisma: any = {
      zaloMessage: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'message',
          conversationId: 'conversation',
          messageType: 'chat.voice',
          attachment: { href: 'https://voice.example/a.aac' },
          undoneAt: null,
          sentAt: new Date('2026-10-09'),
          conversation: { accountId: 'account' },
        }),
      },
    };
    const service = new ZaloInboxQueryService(prisma, {} as never, {} as never);
    await expect(service.getVoice('owner', 'message')).resolves.toMatchObject({
      conversationId: 'conversation',
      sourceAccountId: 'account',
      voice: { url: 'https://voice.example/a.aac' },
    });
    expect(prisma.zaloMessage.findFirst.mock.calls[0][0].where).toEqual({
      id: 'message',
      deletedAt: null,
      hiddenForSelfAt: null,
      conversation: { account: { userId: 'owner' } },
    });
    prisma.zaloMessage.findFirst.mockResolvedValue(null);
    await expect(service.getVoice('other', 'message')).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('callOf', () => {
  it("reads a missed-call event, including Zalo's own misspelt action", () => {
    expect(
      callOf({
        messageType: 'chat.recommended',
        attachment: {
          title: 'sendBubbleMessage',
          description: 'Cuộc gọi',
          href: '',
          thumb: '',
          childnumber: 0,
          action: 'recommened.misscall',
          params:
            '{"callId":1803820809,"duration":0,"reason":0,"isCaller":0,"isEnableCallback":1,"calltype":0}',
        },
      }),
    ).toEqual({
      callId: '1803820809',
      durationSeconds: 0,
      calltype: 0,
      isCaller: false,
      missed: true,
    });
  });

  it('reads an answered call as not missed', () => {
    expect(
      callOf({
        messageType: 'chat.recommended',
        attachment: {
          action: 'recommened.callend',
          params: '{"callId":1,"duration":42,"isCaller":1,"calltype":1}',
        },
      }),
    ).toEqual({
      callId: '1',
      durationSeconds: 42,
      calltype: 1,
      isCaller: true,
      missed: false,
    });
  });

  it('is null for a non-call recommend card (e.g. a shared contact)', () => {
    expect(
      callOf({
        messageType: 'chat.recommended',
        attachment: { action: 'recommened.user', params: '{}' },
      }),
    ).toBe(null);
  });

  it('is null for any other message type', () => {
    expect(
      callOf({
        messageType: 'chat.photo',
        attachment: { action: 'recommened.misscall' },
      }),
    ).toBe(null);
  });
});

describe('phase B1 actions', () => {
  const conversation = {
    id: 'conversation',
    accountId: 'account',
    threadId: 'group-1',
    threadType: 'GROUP',
    account: { status: 'CONNECTED', connectionId: 'connection' },
  };
  let prisma: any, sync: any, connector: any, service: ZaloInboxActionsService;
  beforeEach(() => {
    prisma = {
      zaloConversation: {
        findFirst: jest.fn().mockResolvedValue(conversation),
      },
      zaloInboxAction: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({}),
        update: jest.fn().mockResolvedValue({}),
      },
    };
    sync = {
      sendVoice: jest.fn().mockResolvedValue({
        messageId: 'voice-1',
        voiceUrl: 'https://voice.example/a.aac',
      }),
    };
    connector = {
      sendSticker: jest.fn().mockResolvedValue({ messageId: 'sticker-1' }),
    };
    service = new ZaloInboxActionsService(prisma, sync, connector);
  });
  const lastStatus = () =>
    prisma.zaloInboxAction.update.mock.calls.at(-1)?.[0].data.status;

  it('sends a valid voice note once and records SUCCESS', async () => {
    const response = await service.sendVoice(
      'owner',
      'conversation',
      'request',
      voiceFile(aac(50)),
    );
    expect(response).toMatchObject({
      sent: true,
      messageId: 'voice-1',
      sourceAccountId: 'account',
      voice: { durationMs: 1161, contentType: 'audio/aac' },
    });
    expect(sync.sendVoice).toHaveBeenCalledTimes(1);
    expect(sync.sendVoice.mock.calls[0].slice(0, 2)).toEqual([
      'owner',
      'conversation',
    ]);
    expect(prisma.zaloConversation.findFirst.mock.calls[0][0].where).toEqual({
      id: 'conversation',
      account: { userId: 'owner' },
    });
    expect(prisma.zaloInboxAction.create.mock.calls[0][0].data.status).toBe(
      'PENDING',
    );
    expect(lastStatus()).toBe('SUCCESS');
  });

  it('rejects an invalid voice file before reserving or sending', async () => {
    await expect(
      service.sendVoice(
        'owner',
        'conversation',
        'request',
        voiceFile(aac(50), 'audio/webm'),
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.zaloInboxAction.create).not.toHaveBeenCalled();
    expect(sync.sendVoice).not.toHaveBeenCalled();
  });

  it('refuses another owner and an offline account without sending', async () => {
    prisma.zaloConversation.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.sendVoice('other', 'conversation', 'request', voiceFile(aac(50))),
    ).rejects.toMatchObject({ status: 404 });
    prisma.zaloConversation.findFirst.mockResolvedValue({
      ...conversation,
      account: { status: 'DISCONNECTED', connectionId: null },
    });
    await expect(
      service.sendVoice('owner', 'conversation', 'request', voiceFile(aac(50))),
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      service.sendSticker('owner', 'conversation', 'request', {
        id: 1,
        cateId: 2,
        type: 3,
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(prisma.zaloInboxAction.create).not.toHaveBeenCalled();
    expect(sync.sendVoice).not.toHaveBeenCalled();
    expect(connector.sendSticker).not.toHaveBeenCalled();
  });

  it('marks a failed voice send UNCERTAIN and never replays it', async () => {
    sync.sendVoice.mockRejectedValue(new Error('upload failed'));
    await expect(
      service.sendVoice('owner', 'conversation', 'request', voiceFile(aac(50))),
    ).rejects.toMatchObject({ status: 503 });
    expect(lastStatus()).toBe('UNCERTAIN');
    prisma.zaloInboxAction.findUnique.mockImplementation(() => ({
      payloadHash:
        prisma.zaloInboxAction.create.mock.calls[0][0].data.payloadHash,
      status: 'UNCERTAIN',
    }));
    await expect(
      service.sendVoice('owner', 'conversation', 'request', voiceFile(aac(50))),
    ).rejects.toMatchObject({ status: 409 });
    expect(sync.sendVoice).toHaveBeenCalledTimes(1);
  });

  it('sends a sticker to the exact thread and type, requiring a provider id', async () => {
    const sticker = { id: 11, cateId: 22, type: 7, requestId: 'ignored' };
    await expect(
      service.sendSticker('owner', 'conversation', 'request', sticker),
    ).resolves.toMatchObject({ sent: true, messageId: 'sticker-1' });
    expect(connector.sendSticker).toHaveBeenCalledWith({
      connectionId: 'connection',
      threadId: 'group-1',
      threadType: 'GROUP',
      sticker: { id: 11, cateId: 22, type: 7 },
    });
    expect(lastStatus()).toBe('SUCCESS');

    connector.sendSticker.mockResolvedValue({ messageId: null });
    await expect(
      service.sendSticker('owner', 'conversation', 'request-2', sticker),
    ).rejects.toMatchObject({ status: 503 });
    expect(lastStatus()).toBe('UNCERTAIN');
  });
});

describe('sync sendVoice', () => {
  const build = () => {
    const prisma: any = {
      zaloConversation: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'conversation',
          accountId: 'account',
          threadId: 'user-1',
          threadType: 'USER',
          account: { status: 'CONNECTED', connectionId: 'connection' },
        }),
        update: jest.fn().mockResolvedValue({}),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      zaloMessage: { create: jest.fn().mockResolvedValue({}) },
    };
    const connector: any = {
      sendVoice: jest.fn().mockResolvedValue({
        messageId: 'voice-1',
        voiceUrl: 'https://voice.example/a.aac',
      }),
    };
    const events = { emit: jest.fn() };
    const service = new ZaloInboxSyncService(
      prisma,
      connector,
      {} as never,
      events as never,
    );
    return { prisma, connector, events, service };
  };
  const attachment = {
    buffer: aac(50),
    filename: 'voice-1.aac',
    contentType: 'audio/aac',
  };

  it('keeps the conversation thread and type, stores the row, and emits', async () => {
    const { prisma, connector, events, service } = build();
    await expect(
      service.sendVoice('owner', 'conversation', attachment, 1161),
    ).resolves.toMatchObject({ messageId: 'voice-1' });
    expect(connector.sendVoice).toHaveBeenCalledWith({
      connectionId: 'connection',
      threadId: 'user-1',
      threadType: 'USER',
      attachment,
    });
    expect(prisma.zaloMessage.create.mock.calls[0][0].data).toMatchObject({
      conversationId: 'conversation',
      zaloMessageId: 'voice-1',
      messageType: 'chat.voice',
      isFromSelf: true,
      attachment: {
        href: 'https://voice.example/a.aac',
        durationMs: 1161,
      },
    });
    expect(events.emit.mock.calls.map((call) => call[1])).toEqual([
      'message:new',
      'conversation:update',
    ]);
  });

  it('writes nothing when Zalo rejects, the nick is offline or not owned', async () => {
    const { prisma, connector, events, service } = build();
    connector.sendVoice.mockRejectedValue(new Error('rejected'));
    await expect(
      service.sendVoice('owner', 'conversation', attachment, null),
    ).rejects.toThrow('rejected');
    prisma.zaloConversation.findFirst.mockResolvedValue({
      account: { status: 'DISCONNECTED', connectionId: null },
    });
    await expect(
      service.sendVoice('owner', 'conversation', attachment, null),
    ).rejects.toMatchObject({ status: 503 });
    prisma.zaloConversation.findFirst.mockResolvedValue(null);
    await expect(
      service.sendVoice('other', 'conversation', attachment, null),
    ).rejects.toMatchObject({ status: 404 });
    expect(connector.sendVoice).toHaveBeenCalledTimes(1);
    expect(prisma.zaloMessage.create).not.toHaveBeenCalled();
    expect(events.emit).not.toHaveBeenCalled();
  });
});

describe('sticker suggestions', () => {
  const sticker = (id: number) => ({
    id,
    cateId: 9,
    type: 7,
    text: 'hi',
    previewUrl: `https://sticker.example/${id}.webp`,
    staticUrl: null,
    webpUrl: null,
    spriteUrl: null,
  });
  const build = () => {
    const prisma: any = {
      zaloPersonalConnection: {
        findFirst: jest
          .fn()
          .mockResolvedValue({ id: 'account', connectionId: 'connection' }),
      },
    };
    const connector: any = {
      searchStickers: jest.fn().mockResolvedValue([sticker(1), sticker(2)]),
    };
    return {
      prisma,
      connector,
      service: new ZaloInboxConversationService(prisma, connector),
    };
  };

  it('returns trimmed metadata, scoped to the owner, and caches by keyword', async () => {
    const { prisma, connector, service } = build();
    const first = await service.suggestStickers('owner', undefined, ' Hi ', 1);
    expect(first).toMatchObject({ query: 'Hi', source: 'ZALO_SUGGEST' });
    expect(first.items).toEqual([
      {
        id: 1,
        cateId: 9,
        type: 7,
        text: 'hi',
        previewUrl: 'https://sticker.example/1.webp',
      },
    ]);
    await service.suggestStickers('owner', undefined, 'hi', 1);
    expect(connector.searchStickers).toHaveBeenCalledTimes(1);
    expect(
      prisma.zaloPersonalConnection.findFirst.mock.calls[0][0].where,
    ).toMatchObject({
      userId: 'owner',
      // RECONNECTING is usable — see zalo-connection-status.ts.
      status: { in: ['CONNECTED', 'RECONNECTING'] },
    });
  });

  it('fails closed when offline, on a Zalo error, and when flooded', async () => {
    const { prisma, connector, service } = build();
    connector.searchStickers.mockRejectedValueOnce(new Error('zalo down'));
    await expect(
      service.suggestStickers('owner', undefined, 'boom', 8),
    ).rejects.toThrow('zalo down');
    for (let i = 0; i < 29; i++)
      await service.suggestStickers('owner', undefined, `key${i}`, 8);
    await expect(
      service.suggestStickers('owner', undefined, 'one too many', 8),
    ).rejects.toMatchObject({ status: 429 });
    prisma.zaloPersonalConnection.findFirst.mockResolvedValue(null);
    await expect(
      service.suggestStickers('owner', undefined, 'hi', 8),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('reports the missing catalog APIs as UNSUPPORTED instead of faking data', () => {
    const { phaseB1, features } = build().service.getCapabilities();
    expect(phaseB1.stickerFullCatalog).toEqual({
      mode: 'UNSUPPORTED',
      supported: false,
    });
    expect(phaseB1.stickerRecent.supported).toBe(false);
    expect(phaseB1.voiceSend.allowedMimeTypes).toEqual([
      'audio/mp4',
      'audio/aac',
    ]);
    expect(features.stickerCatalog.mode).toBe('UNSUPPORTED');
  });
});
