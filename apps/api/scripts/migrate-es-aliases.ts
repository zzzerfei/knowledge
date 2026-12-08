import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { VectorIndexService } from '../src/pipeline/vector-index.service';
import { SearchIndexService } from '../src/pipeline/search-index.service';

const logger = new Logger('EsAliasMigration');

/** 只加载配置，不连 PG / Mongo / MQ，避免和正在运行的服务抢消息。 */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
})
class EsAliasMigrationModule {}

/**
 * 旧 concrete 索引迁移：
 * kh_chunk / kh_document → 复制到 v0 / v1，删旧 concrete，alias 指向 v1。
 * 只在本机 / 维护窗口执行；执行前停止 API 写入。
 */
async function main() {
  const app = await NestFactory.createApplicationContext(
    EsAliasMigrationModule,
    { logger: ['error', 'warn'] },
  );
  const config = app.get(ConfigService);
  const vector = new VectorIndexService(config);
  const search = new SearchIndexService(config);
  try {
    await vector.onModuleInit();
    await search.onModuleInit();
    const chunk = await vector.migrateLegacyAlias();
    const document = await search.migrateLegacyAlias();
    console.log(JSON.stringify({ chunk, document }, null, 2));
    logger.log('ES 索引 alias 迁移完成');
  } finally {
    await vector.onModuleDestroy();
    await search.onModuleDestroy();
    await app.close();
  }
}

main().catch((error) => {
  logger.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
