import { INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { LibraryController } from '../src/library/library.controller';
import { LibraryService } from '../src/library/library.service';
import { LIBRARY_ACCESS_PORT } from '../src/library/library-access.port';
import { DocumentController } from '../src/document/document.controller';
import { DocumentService } from '../src/document/document.service';
import { DocumentReviewService } from '../src/document/document-review.service';
import { SearchController } from '../src/search/search.controller';
import { SearchIndexService } from '../src/pipeline/search-index.service';
import { GraphController } from '../src/graph/graph.controller';
import { GraphBuildService } from '../src/pipeline/graph-build.service';
import { PermissionsGuard } from '../src/auth/permissions.guard';
import { RolesGuard } from '../src/auth/roles.guard';
import { RoleCode } from '../src/common/constants/roles';
import { PermissionCode } from '../src/common/constants/permissions';
import type { AuthUser } from '../src/auth/auth-user.interface';

describe('阶段 A 库可见性 API 契约', () => {
  let app: INestApplication<App>;
  let libraryService: Record<string, jest.Mock>;
  let documentService: Record<string, jest.Mock>;
  let reviewService: Record<string, jest.Mock>;
  let searchIndex: Record<string, jest.Mock>;
  let libraryAccess: { readableScope: jest.Mock };
  let graphService: Record<string, jest.Mock>;

  beforeAll(async () => {
    libraryService = {
      list: jest.fn().mockResolvedValue([
        { id: 'l1', name: '团队制度库', teamIds: ['t1'], documentCount: 2 },
      ]),
      findOne: jest.fn().mockResolvedValue({
        id: 'l1',
        name: '团队制度库',
        teamIds: ['t1', 't2'],
        documentCount: 2,
        canManage: true,
      }),
      create: jest.fn().mockImplementation((dto, user) => ({
        id: 'l-new',
        ...dto,
        ownerId: user.userId,
      })),
      update: jest.fn(),
      remove: jest.fn(),
      reindex: jest.fn(),
      readableScope: jest.fn().mockResolvedValue({
        unrestricted: false,
        ids: ['l1'],
        userId: 'u1',
      }),
      assertReadableLibrary: jest.fn(),
    };
    documentService = {
      create: jest.fn().mockImplementation((dto, user) => ({
        id: 'd-new',
        ...dto,
        authorId: user.userId,
      })),
      findAll: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        pageSize: 20,
      }),
      findOne: jest.fn(),
      update: jest.fn(),
    };
    reviewService = {
      listTasks: jest.fn(),
      getPendingCount: jest.fn(),
    };
    searchIndex = {
      searchDocuments: jest.fn().mockResolvedValue({
        items: [],
        total: 0,
        page: 1,
        pageSize: 10,
      }),
    };
    libraryAccess = {
      readableScope: jest.fn().mockResolvedValue({
        unrestricted: false,
        ids: ['l1'],
        userId: 'u1',
      }),
    };
    graphService = {
      getOverview: jest.fn().mockResolvedValue({ nodes: [], edges: [] }),
      searchGraph: jest.fn(),
      listNodes: jest.fn(),
      listEdges: jest.fn(),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [
        LibraryController,
        DocumentController,
        SearchController,
        GraphController,
      ],
      providers: [
        { provide: LibraryService, useValue: libraryService },
        { provide: DocumentService, useValue: documentService },
        { provide: DocumentReviewService, useValue: reviewService },
        { provide: SearchIndexService, useValue: searchIndex },
        { provide: GraphBuildService, useValue: graphService },
        { provide: LIBRARY_ACCESS_PORT, useValue: libraryAccess },
        { provide: APP_GUARD, useClass: PermissionsGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();

    app = moduleFixture.createNestApplication();
    // 测试 JWT 替身：中间件先写入 request.user，再让全局守卫读取
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const headers = req.headers;
      const role = headers['x-test-role'];
      const permissions = String(headers['x-test-permissions'] ?? '')
        .split(',')
        .filter(Boolean);
      const teams = String(headers['x-test-teams'] ?? '')
        .split(',')
        .filter(Boolean);
      (req as unknown as { user: AuthUser }).user = {
        userId: String(headers['x-test-user'] ?? 'u1'),
        username: 'tester',
        roles: role
          ? [String(role)]
          : [RoleCode.USER],
        permissions,
        teamIds: teams,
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

  it('GET /libraries：有 document:list 时返回可读库', async () => {
    const res = await request(app.getHttpServer())
      .get('/libraries')
      .set('x-test-permissions', PermissionCode.documentList)
      .expect(200);

    expect(res.body).toEqual([
      expect.objectContaining({ id: 'l1', teamIds: ['t1'] }),
    ]);
    expect(libraryService.list).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1' }),
    );
  });

  it('GET /libraries：没有权限码时 403，且不调用 service', async () => {
    await request(app.getHttpServer()).get('/libraries').expect(403);
    expect(libraryService.list).not.toHaveBeenCalled();
  });

  it('GET /libraries：管理员无权限码也放行', async () => {
    await request(app.getHttpServer())
      .get('/libraries')
      .set('x-test-role', RoleCode.ADMIN)
      .expect(200);
    expect(libraryService.list).toHaveBeenCalled();
  });

  it('POST /libraries：接受多团队 teamIds', async () => {
    const res = await request(app.getHttpServer())
      .post('/libraries')
      .set('x-test-permissions', PermissionCode.documentCreate)
      .send({ name: '研发规范', teamIds: ['t1', 't2'] })
      .expect(201);

    expect(res.body).toEqual(
      expect.objectContaining({ id: 'l-new', teamIds: ['t1', 't2'] }),
    );
    expect(libraryService.create).toHaveBeenCalledWith(
      expect.objectContaining({ teamIds: ['t1', 't2'] }),
      expect.objectContaining({ userId: 'u1' }),
    );
  });

  it('POST /libraries：teamIds 不是数组时 400', async () => {
    await request(app.getHttpServer())
      .post('/libraries')
      .set('x-test-permissions', PermissionCode.documentCreate)
      .send({ name: '研发规范', teamIds: 't1' })
      .expect(400);
    expect(libraryService.create).not.toHaveBeenCalled();
  });

  it('GET /documents：libraryId 进入查询 DTO 并透传 user', async () => {
    await request(app.getHttpServer())
      .get('/documents')
      .query({ libraryId: 'l1' })
      .set('x-test-permissions', PermissionCode.documentList)
      .expect(200);

    expect(documentService.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ libraryId: 'l1' }),
      expect.objectContaining({ userId: 'u1' }),
    );
  });

  it('POST /documents：libraryId 透传给 DocumentService', async () => {
    const res = await request(app.getHttpServer())
      .post('/documents')
      .set('x-test-permissions', PermissionCode.documentCreate)
      .send({ title: '差旅报销', content: '# 差旅', libraryId: 'l1' })
      .expect(201);

    expect(res.body).toEqual(
      expect.objectContaining({ id: 'd-new', libraryId: 'l1' }),
    );
    expect(documentService.create).toHaveBeenCalledWith(
      expect.objectContaining({ libraryId: 'l1' }),
      expect.objectContaining({ userId: 'u1' }),
    );
  });

  it('POST /documents：libraryId 非字符串时 400', async () => {
    await request(app.getHttpServer())
      .post('/documents')
      .set('x-test-permissions', PermissionCode.documentCreate)
      .send({ title: '差旅报销', content: '# 差旅', libraryId: 123 })
      .expect(400);
    expect(documentService.create).not.toHaveBeenCalled();
  });

  it('POST /search：使用 LibraryAccessPort 的可读库范围', async () => {
    await request(app.getHttpServer())
      .post('/search')
      .set('x-test-permissions', PermissionCode.search)
      .send({ keyword: '报销' })
      .expect(201);

    expect(libraryAccess.readableScope).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1' }),
    );
    expect(searchIndex.searchDocuments).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: { unrestricted: false, ids: ['l1'], userId: 'u1' },
      }),
    );
  });

  it('POST /search：libraryId 透传给 SearchIndexService', async () => {
    await request(app.getHttpServer())
      .post('/search')
      .set('x-test-permissions', PermissionCode.search)
      .send({ keyword: '报销', libraryId: 'l1' })
      .expect(201);

    expect(searchIndex.searchDocuments).toHaveBeenCalledWith(
      expect.objectContaining({ libraryId: 'l1' }),
    );
  });

  it('GET /graph/overview：普通用户即使有 search 权限也 403', async () => {
    await request(app.getHttpServer())
      .get('/graph/overview')
      .set('x-test-permissions', PermissionCode.search)
      .expect(403);
    expect(graphService.getOverview).not.toHaveBeenCalled();
  });

  it('GET /graph/overview：管理员可访问', async () => {
    await request(app.getHttpServer())
      .get('/graph/overview')
      .set('x-test-role', RoleCode.ADMIN)
      .expect(200);
    expect(graphService.getOverview).toHaveBeenCalled();
  });
});
