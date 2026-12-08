/**
 * 重建索引（维护工具）
 *
 * 用法：ts-node -O '{"module":"commonjs","moduleResolution":"node"}' \
 *        -r tsconfig-paths/register scripts/reindex.ts [rag|search|kg|all]
 *
 * 走 PipelineOrchestrator 的内存方法，不依赖 MQ，适合本地重放 / 换模型后重建。
 */
import { NestFactory } from '@nestjs/core';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { PipelineOrchestrator } from '../src/pipeline/pipeline.orchestrator';
import { DocumentEntity } from '../src/document/entities/document.entity';

async function main() {
  const target = (process.argv[2] || 'all').toLowerCase();
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  const pipeline = app.get(PipelineOrchestrator);
  const ds = app.get<DataSource>(getDataSourceToken());

  const ids = (
    await ds.getRepository(DocumentEntity).find({
      where: { deleted: false, status: 1 },
      select: ['id'],
    })
  ).map((doc) => doc.id);

  console.log(`已发布文档 ${ids.length} 篇，重建目标：${target}`);

  if (target === 'rag' || target === 'all') {
    await pipeline.handleRagReindex('BY_DOC_IDS', ids);
  }
  if (target === 'search' || target === 'all') {
    for (const id of ids) {
      await pipeline.handleSearchIndex('INDEX', id);
    }
  }
  if (target === 'kg' || target === 'all') {
    await pipeline.handleKgBuild('BUILD_ALL');
  }

  await app.close();
  console.log('重建完成');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
