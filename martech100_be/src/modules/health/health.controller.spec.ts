import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import request from 'supertest';
import { PrismaService } from '../../prisma/prisma.service';
import { HealthController } from './health.controller';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

describe('Health endpoints', () => {
  let app: INestApplication;
  const prisma = { $queryRaw: jest.fn() };

  beforeEach(async () => {
    prisma.$queryRaw.mockReset().mockResolvedValue([{ value: 1 }]);
    const module = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await app.close();
  });

  it('serves public liveness without accessing the database', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect('Cache-Control', 'no-store')
      .expect(200, { status: 'ok' });
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('checks the database for readiness without exposing its details', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(200, { status: 'ready' });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns 503 for a database failure, while liveness remains healthy', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('secret database credential'));
    const response = await request(app.getHttpServer())
      .get('/api/v1/health/ready')
      .expect(503);
    expect(JSON.stringify(response.body)).not.toContain('secret');
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });

  it('bounds waiting and shares a stalled probe across concurrent requests', async () => {
    jest.useFakeTimers();
    prisma.$queryRaw.mockReturnValue(new Promise(() => undefined));
    const controller = app.get(HealthController);
    const results = Promise.allSettled([
      controller.readiness(),
      controller.readiness(),
    ]);
    await jest.advanceTimersByTimeAsync(3000);
    expect(
      (await results).every((result) => result.status === 'rejected'),
    ).toBe(true);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });
});
