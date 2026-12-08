import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { HealthController } from '../src/health/health.controller';
import { HealthService, type ReadinessResult } from '../src/health/health.service';

describe('健康检查 API 契约', () => {
  let app: INestApplication<App>;
  let health: { readiness: jest.Mock };

  beforeAll(async () => {
    health = { readiness: jest.fn() };
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: HealthService, useValue: health }],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('关键依赖正常时 200，返回 checks', async () => {
    const result: ReadinessResult = {
      ok: true,
      checks: [
        {
          name: 'postgresql',
          required: true,
          ok: true,
          degraded: false,
          latencyMs: 3,
        },
      ],
      timestamp: '2026-12-09T00:00:00.000Z',
    };
    health.readiness.mockResolvedValue(result);

    const res = await request(app.getHttpServer()).get('/ready').expect(200);

    expect(res.body).toEqual(result);
    expect(JSON.stringify(res.body)).not.toContain('password');
  });

  it('关键依赖故障时 503，并标明失败项', async () => {
    health.readiness.mockResolvedValue({
      ok: false,
      checks: [
        {
          name: 'elasticsearch',
          required: true,
          ok: false,
          degraded: false,
          latencyMs: 1500,
          error: 'unreachable',
        },
      ],
      timestamp: '2026-12-09T00:00:00.000Z',
    });

    const res = await request(app.getHttpServer()).get('/ready').expect(503);

    expect(res.body.ok).toBe(false);
    expect(res.body.checks[0]).toEqual(
      expect.objectContaining({
        name: 'elasticsearch',
        required: true,
        ok: false,
        error: 'unreachable',
      }),
    );
  });
});
