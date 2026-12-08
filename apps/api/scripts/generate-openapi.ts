import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { OpenApiModule } from '../src/openapi/openapi.module';
import { buildOpenApiDocument } from '../src/openapi/swagger.config';

/**
 * 生成 packages/shared/openapi.json。
 *
 * 使用 OpenApiModule，不连接真实 PG / ES / Mongo / MQ；CI 可直接跑。
 */
async function main() {
  const app = await NestFactory.create(OpenApiModule, { logger: false });
  try {
    await app.init();
    const document = buildOpenApiDocument(app);
    const repoRoot = path.resolve(__dirname, '../../..');
    const outFile = path.join(repoRoot, 'packages/shared/openapi.json');
    mkdirSync(path.dirname(outFile), { recursive: true });
    writeFileSync(outFile, `${JSON.stringify(document, null, 2)}\n`);
    console.log(`OpenAPI 已生成：${outFile}`);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
