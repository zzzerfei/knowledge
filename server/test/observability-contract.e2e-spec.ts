import { INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { ObservabilityController } from '../src/observability/observability.controller';
import { ObservabilityService } from '../src/observability/observability.service';
import { PermissionsGuard } from '../src/auth/permissions.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { RoleCode } from '../src/common/constants/roles';
import type { AuthUser } from '../src/auth/auth-user.interface';

describe('观测页 API 契约', () => {
  let app: INestApplication<App>;
  let service: Record<string, jest.Mock>;

  beforeAll(async () => {
    service = {
      getOverview: jest.fn().mockResolvedValue({ documents: { total: 1 } }),
      getLibraryStats: jest.fn().mockResolvedValue({ libraries: [] }),
      listTasks: jest.fn().mockResolvedValue([]),
      getLastTrace: jest.fn().mockResolvedValue(null),
      getTrace: jest.fn().mockResolvedValue({ traceId: 'trace-1' }),
      getQuality: jest.fn().mockResolvedValue(null),
      getGaps: jest.fn().mockResolvedValue([]),
      getAiTrend: jest.fn().mockResolvedValue([]),
      reindex: jest.fn().mockResolvedValue({ triggered: 0, stage: 'all' }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [ObservabilityController],
      providers: [
        { provide: ObservabilityService, useValue: service },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const headers = req.headers;
      const role = headers['x-test-role'];
      (req as unknown as { user: AuthUser }).user = {
        userId: 'u1',
        username: 'tester',
        roles: role ? [String(role)] : [RoleCode.USER],
        permissions: [],
        teamIds: [],
      };
      next();
    });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('普通用户访问系统状态返回 403', async () => {
    await request(app.getHttpServer())
      .get('/admin/observability/overview')
      .expect(403);
    expect(service.getOverview).not.toHaveBeenCalled();
  });

  it('审核员也不能访问管理员观测页', async () => {
    await request(app.getHttpServer())
      .get('/admin/observability/overview')
      .set('x-test-role', RoleCode.REVIEWER)
      .expect(403);
  });

  it('管理员可看总览与指定 trace', async () => {
    await request(app.getHttpServer())
      .get('/admin/observability/overview')
      .set('x-test-role', RoleCode.ADMIN)
      .expect(200);
    expect(service.getOverview).toHaveBeenCalled();

    const res = await request(app.getHttpServer())
      .get('/admin/observability/trace/trace-1')
      .set('x-test-role', RoleCode.ADMIN)
      .expect(200);
    expect(res.body).toEqual({ traceId: 'trace-1' });
    expect(service.getTrace).toHaveBeenCalledWith('trace-1');
  });

  it('管理员重建索引走默认 stage=all', async () => {
    await request(app.getHttpServer())
      .post('/admin/observability/reindex')
      .set('x-test-role', RoleCode.ADMIN)
      .send({})
      .expect(201);
    expect(service.reindex).toHaveBeenCalledWith([], 'all');
  });
});
