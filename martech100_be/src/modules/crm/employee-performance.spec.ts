import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  EmployeePerformanceQuery,
  MessageOrigin,
} from './dto/employee-performance.dto';
import { performanceRange } from './employee-performance.service';
import { EmployeePerformanceRecorder } from './employee-performance-recorder.service';
import { SendInboxMessageDto } from '../inbox/dto/send-inbox-message.dto';

describe('Employee performance contracts and recording', () => {
  it('normalizes Vietnam day and week boundaries across UTC midnight', () => {
    const now = new Date('2026-10-11T18:00:00Z');
    const day = performanceRange(
      Object.assign(new EmployeePerformanceQuery(), { period: 'day' }),
      now,
    );
    expect(day.start.toISOString()).toBe('2026-10-11T17:00:00.000Z');
    expect(day.end.toISOString()).toBe('2026-10-12T17:00:00.000Z');
    expect(
      performanceRange(
        Object.assign(new EmployeePerformanceQuery(), { period: 'week' }),
        now,
      ).start,
    ).toEqual(day.start);
  });
  it('normalizes UTC month and inclusive custom end dates', () => {
    const q = Object.assign(new EmployeePerformanceQuery(), {
      timezone: 'UTC',
      period: 'month',
    });
    const r = performanceRange(q, new Date('2026-02-15T05:00:00Z'));
    expect(r.start.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-03-01T00:00:00.000Z');
    expect(
      performanceRange(
        Object.assign(q, { from: '2026-02-28', to: '2026-03-01' }),
      ).end.toISOString(),
    ).toBe('2026-03-02T00:00:00.000Z');
  });
  it('rejects invalid, incomplete, reversed and excessive ranges', () => {
    for (const dates of [
      { from: '2026-02-30', to: '2026-03-01' },
      { from: '2026-10-01' },
      { from: '2026-10-12', to: '2026-10-11' },
      { from: '2020-01-01', to: '2026-01-01' },
    ])
      expect(() =>
        performanceRange(Object.assign(new EmployeePerformanceQuery(), dates)),
      ).toThrow();
  });
  it('validates pagination, channel, employee and supported timezone', async () => {
    const q = plainToInstance(EmployeePerformanceQuery, {
      limit: 101,
      channel: 'OA',
      employeeId: 'foreign',
      timezone: 'unknown',
    });
    expect((await validate(q)).map((e) => e.property).sort()).toEqual([
      'channel',
      'employeeId',
      'limit',
      'timezone',
    ]);
    expect(
      await validate(
        plainToInstance(SendInboxMessageDto, {
          pageId: 'page',
          recipientId: 'peer',
          origin: 'BOT',
        }),
      ),
    ).toHaveLength(0);
  });
  it('defaults unclassified callers to UNKNOWN, not HUMAN', async () => {
    const service = new EmployeePerformanceRecorder(
      {} as any,
      {
        scope: jest
          .fn()
          .mockResolvedValue({ userId: 'actor', scopeKey: 'org:test' }),
      } as any,
    );
    expect((await service.prepare('actor')).origin).toBe(MessageOrigin.UNKNOWN);
  });
  it('never records API acceptance without a genuine provider ID', async () => {
    const db = { message: { findFirst: jest.fn() } };
    const service = new EmployeePerformanceRecorder(db as any, {} as any);
    const context = { scope: {} as any, origin: MessageOrigin.HUMAN };
    await service.confirmed(context, 'FACEBOOK', 'p', null);
    await service.confirmed(context, 'FACEBOOK', 'p', 'local-generated');
    expect(db.message.findFirst).not.toHaveBeenCalled();
  });
  it('does not fail a confirmed send or resend when attribution persistence fails', async () => {
    const service = new EmployeePerformanceRecorder(
      {
        message: {
          findFirst: jest.fn().mockRejectedValue(new Error('secret')),
        },
      } as any,
      {} as any,
    );
    await expect(
      service.confirmed(
        { scope: {} as any, origin: MessageOrigin.HUMAN },
        'FACEBOOK',
        'p',
        'confirmed',
      ),
    ).resolves.toBeUndefined();
  });
});
