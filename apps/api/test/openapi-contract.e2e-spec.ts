import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AdminFeedbackController } from '../src/ai/admin-feedback.controller';
import { AiFeedbackController } from '../src/ai/ai-feedback.controller';
import { AiFeedbackService } from '../src/ai/ai-feedback.service';
import { AppController } from '../src/app.controller';
import { AppService } from '../src/app.service';
import { LibraryController } from '../src/library/library.controller';
import { LibraryService } from '../src/library/library.service';
import { setupSwagger } from '../src/openapi/swagger.config';

describe('OpenAPI 契约', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    // 避免把 AI SDK（ESM）拖进 Jest；这里覆盖本批新增的库 / 反馈 / 用例契约。
    const moduleFixture = await Test.createTestingModule({
      controllers: [
        AppController,
        LibraryController,
        AiFeedbackController,
        AdminFeedbackController,
      ],
      providers: [
        { provide: AppService, useValue: {} },
        { provide: LibraryService, useValue: {} },
        { provide: AiFeedbackService, useValue: {} },
      ],
    }).compile();
    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /openapi.json 返回库、反馈、评测用例 schema', async () => {
    const res = await request(app.getHttpServer())
      .get('/openapi.json')
      .expect(200);

    expect(res.body.openapi).toMatch(/^3\./);
    expect(res.body.paths['/libraries']).toBeDefined();
    expect(res.body.paths['/admin/feedback']).toBeDefined();
    expect(res.body.paths['/admin/eval-cases']).toBeDefined();
    expect(
      res.body.components.schemas.CreateLibraryDto.properties.name,
    ).toBeDefined();
    expect(
      res.body.components.schemas.FeedbackDto.properties.rating,
    ).toBeDefined();
    expect(res.body.components.schemas.EvalCaseDto).toBeDefined();
  });

  it('GET /docs 可打开 Swagger UI', async () => {
    await request(app.getHttpServer()).get('/docs').expect(200);
  });
});
