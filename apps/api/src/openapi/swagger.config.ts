import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';

/** 构建 OpenAPI 文档；运行时和 openapi:generate 脚本共用同一份配置。 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Knowledge Hub API')
    .setDescription(
      '内部团队知识库：文档、知识库可见性、混合检索、Agentic RAG、反馈与评测。',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
      'bearer',
    )
    .build();
  return SwaggerModule.createDocument(app, config);
}

/** 暴露 /docs（Swagger UI）与 /openapi.json。 */
export function setupSwagger(app: INestApplication): OpenAPIObject {
  const document = buildOpenApiDocument(app);
  SwaggerModule.setup('docs', app, document, {
    jsonDocumentUrl: 'openapi.json',
  });
  return document;
}
