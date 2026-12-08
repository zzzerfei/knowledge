import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import {
  DocumentContent,
  DocumentContentDocument,
} from '../src/document/schemas/document-content.schema';
import { PipelineOrchestrator } from '../src/pipeline/pipeline.orchestrator';

const logger = new Logger('CleanEvalData');
const APPLY = process.argv.includes('--apply');

/** 默认清掉 BOT 冒烟产生的文档；只软删 Postgres / Mongo，并清三套索引。 */
async function main() {
  process.env.RABBITMQ_ENABLED = 'false';
  process.env.NEO4J_ENABLED = 'false';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  const dataSource = app.get(DataSource);
  const pipeline = app.get(PipelineOrchestrator);
  const contentModel = app.get<Model<DocumentContentDocument>>(
    getModelToken(DocumentContent.name),
  );

  const docs = (await dataSource.query(
    `SELECT id::text AS id, content_id AS "contentId", title
       FROM kh_document
      WHERE deleted = false
        AND (title LIKE 'BOT %' OR title LIKE 'kh-bot-upload%')
      ORDER BY id`,
  )) as Array<{ id: string; contentId: string; title: string }>;

  logger.log(`匹配 ${docs.length} 篇 BOT 文档`);
  for (const doc of docs) {
    logger.log(`- ${doc.id} ${doc.title}`);
  }

  const cases = (await dataSource.query(
    `SELECT id::text AS id, question FROM kh_eval_case
      WHERE question LIKE 'BOT%'`,
  )) as Array<{ id: string; question: string }>;
  logger.log(`匹配 ${cases.length} 条 BOT 评测用例`);

  if (!APPLY) {
    logger.warn('dry-run：加 --apply 才会删除索引和软删数据');
    await app.close();
    return;
  }

  for (const doc of docs) {
    await pipeline.removeDocumentIndexes(doc.id);
  }
  if (docs.length) {
    await dataSource.query(
      `UPDATE kh_document SET deleted = true WHERE id = ANY($1::bigint[])`,
      [docs.map((doc) => doc.id)],
    );
    await contentModel.updateMany(
      { _id: { $in: docs.map((doc) => doc.contentId) } },
      { $set: { deleted: true } },
    );
  }
  if (cases.length) {
    await dataSource.query(
      `DELETE FROM kh_eval_case WHERE id = ANY($1::bigint[])`,
      [cases.map((item) => item.id)],
    );
  }

  logger.log(
    `清理完成：documents=${docs.length}, evalCases=${cases.length}`,
  );
  await app.close();
}

main().catch((error) => {
  logger.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
