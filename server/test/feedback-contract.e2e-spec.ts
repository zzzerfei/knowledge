import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AiFeedbackController } from '../src/ai/ai-feedback.controller';
import { AdminFeedbackController } from '../src/ai/admin-feedback.controller';
import { AiFeedbackService } from '../src/ai/ai-feedback.service';
import { PermissionsGuard } from '../src/auth/permissions.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { RoleCode } from '../src/common/constants/roles';
import { PermissionCode } from '../src/common/constants/permissions';
import type { AuthUser } from '../src/auth/auth-user.interface';

describe('阶段 A 反馈闭环 API 契约', () => {
  let app: INestApplication<App>;
  let feedback: Record<string, jest.Mock>;

  beforeAll(async () => {
    feedback = {
      upsert: jest.fn().mockImplementation((userId, messageId, rating, reason) => ({
        messageId,
        rating,
        reason: reason ?? null,
        userId,
      })),
      remove: jest.fn().mockImplementation((userId, messageId) => ({
        messageId,
        rating: null,
        userId,
      })),
      listForSession: jest.fn().mockResolvedValue([
        { messageId: 'm1', rating: -1, reason: '引用不完整' },
      ]),
      page: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
      }),
      detail: jest.fn().mockResolvedValue({ id: 'f1', traceId: 'trace-1' }),
      triage: jest.fn().mockResolvedValue({ id: 'f1', status: 'triaged' }),
      promote: jest.fn().mockResolvedValue({ id: 'c1', feedbackId: 'f1' }),
      pageCases: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
      }),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [AiFeedbackController, AdminFeedbackController],
      providers: [
        { provide: AiFeedbackService, useValue: feedback },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const headers = req.headers;
      const role = headers['x-test-role'];
      const permissions = String(headers['x-test-permissions'] ?? '')
        .split(',')
        .filter(Boolean);
      (req as unknown as { user: AuthUser }).user = {
        userId: String(headers['x-test-user'] ?? 'u1'),
        username: 'tester',
        roles: role ? [String(role)] : [RoleCode.USER],
        permissions,
        teamIds: [],
      };
      next();
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('员工反馈', () => {
    it('PUT /ai/messages/:id/feedback：有 search 权限时写入自己的反馈', async () => {
      const res = await request(app.getHttpServer())
        .put('/ai/messages/m1/feedback')
        .set('x-test-permissions', PermissionCode.search)
        .send({ rating: -1, reason: '引用不完整' })
        .expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({
          messageId: 'm1',
          rating: -1,
          reason: '引用不完整',
        }),
      );
      expect(feedback.upsert).toHaveBeenCalledWith(
        'u1',
        'm1',
        -1,
        '引用不完整',
      );
    });

    it('PUT /ai/messages/:id/feedback：没有权限码时 403', async () => {
      await request(app.getHttpServer())
        .put('/ai/messages/m1/feedback')
        .send({ rating: 1 })
        .expect(403);
      expect(feedback.upsert).not.toHaveBeenCalled();
    });

    it('PUT /ai/messages/:id/feedback：rating 非法时 400', async () => {
      await request(app.getHttpServer())
        .put('/ai/messages/m1/feedback')
        .set('x-test-permissions', PermissionCode.search)
        .send({ rating: 2 })
        .expect(400);
      expect(feedback.upsert).not.toHaveBeenCalled();
    });

    it('DELETE /ai/messages/:id/feedback：取消评价', async () => {
      const res = await request(app.getHttpServer())
        .delete('/ai/messages/m1/feedback')
        .set('x-test-permissions', PermissionCode.search)
        .expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({ messageId: 'm1', rating: null }),
      );
      expect(feedback.remove).toHaveBeenCalledWith('u1', 'm1');
    });

    it('GET /ai/sessions/:id/feedback：回填会话内自己的评价', async () => {
      const res = await request(app.getHttpServer())
        .get('/ai/sessions/s1/feedback')
        .set('x-test-permissions', PermissionCode.search)
        .expect(200);

      expect(res.body).toEqual([
        { messageId: 'm1', rating: -1, reason: '引用不完整' },
      ]);
      expect(feedback.listForSession).toHaveBeenCalledWith('u1', 's1');
    });
  });

  describe('管理端反馈', () => {
    it('普通用户访问 /admin/feedback 返回 403', async () => {
      await request(app.getHttpServer())
        .get('/admin/feedback')
        .set('x-test-permissions', PermissionCode.search)
        .expect(403);
      expect(feedback.page).not.toHaveBeenCalled();
    });

    it('审核员有 feedback:manage 时可以看列表并透传筛选', async () => {
      await request(app.getHttpServer())
        .get('/admin/feedback')
        .query({ rating: -1, status: 'open', page: 2, pageSize: 10 })
        .set('x-test-role', RoleCode.REVIEWER)
        .set('x-test-permissions', PermissionCode.feedbackManage)
        .expect(200);

      expect(feedback.page).toHaveBeenCalledWith(
        expect.objectContaining({
          rating: -1,
          status: 'open',
          page: 2,
          pageSize: 10,
        }),
      );
    });

    it('管理员无权限码也放行列表和详情', async () => {
      await request(app.getHttpServer())
        .get('/admin/feedback/f1')
        .set('x-test-role', RoleCode.ADMIN)
        .expect(200);
      expect(feedback.detail).toHaveBeenCalledWith('f1');
    });

    it('PATCH /admin/feedback/:id：标记处理状态并写备注', async () => {
      const res = await request(app.getHttpServer())
        .patch('/admin/feedback/f1')
        .set('x-test-role', RoleCode.REVIEWER)
        .set('x-test-permissions', PermissionCode.feedbackManage)
        .send({ status: 'triaged', adminNote: '已补充引用' })
        .expect(200);

      expect(res.body).toEqual(
        expect.objectContaining({ id: 'f1', status: 'triaged' }),
      );
      expect(feedback.triage).toHaveBeenCalledWith(
        'f1',
        { status: 'triaged', adminNote: '已补充引用' },
        'u1',
      );
    });

    it('PATCH /admin/feedback/:id：非法状态 400', async () => {
      await request(app.getHttpServer())
        .patch('/admin/feedback/f1')
        .set('x-test-role', RoleCode.REVIEWER)
        .set('x-test-permissions', PermissionCode.feedbackManage)
        .send({ status: 'done' })
        .expect(400);
      expect(feedback.triage).not.toHaveBeenCalled();
    });

    it('POST /admin/feedback/:id/promote：需要 eval:manage', async () => {
      await request(app.getHttpServer())
        .post('/admin/feedback/f1/promote')
        .set('x-test-role', RoleCode.REVIEWER)
        .set('x-test-permissions', PermissionCode.feedbackManage)
        .send({ answerable: true })
        .expect(403);
      expect(feedback.promote).not.toHaveBeenCalled();
    });

    it('POST /admin/feedback/:id/promote：有 eval:manage 时提升为用例', async () => {
      const res = await request(app.getHttpServer())
        .post('/admin/feedback/f1/promote')
        .set('x-test-role', RoleCode.REVIEWER)
        .set('x-test-permissions', PermissionCode.evalManage)
        .send({
          answerable: true,
          goldDocTitles: ['发布流程'],
          keyPoints: ['李明'],
        })
        .expect(201);

      expect(res.body).toEqual(
        expect.objectContaining({ id: 'c1', feedbackId: 'f1' }),
      );
      expect(feedback.promote).toHaveBeenCalledWith(
        'f1',
        {
          answerable: true,
          goldDocTitles: ['发布流程'],
          keyPoints: ['李明'],
        },
        'u1',
      );
    });

    it('GET /admin/eval-cases：普通用户 403，管理员可看用例列表', async () => {
      await request(app.getHttpServer())
        .get('/admin/eval-cases')
        .set('x-test-permissions', PermissionCode.search)
        .expect(403);

      await request(app.getHttpServer())
        .get('/admin/eval-cases')
        .set('x-test-role', RoleCode.ADMIN)
        .expect(200);
      expect(feedback.pageCases).toHaveBeenCalledWith(undefined, undefined);
    });
  });
});
