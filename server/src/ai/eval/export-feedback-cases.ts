import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from '../../app.module';
import { AiFeedbackService } from '../ai-feedback.service';
import { feedbackToEvalCase } from '../feedback-case';
import {
  feedbackCasePath,
  type FeedbackEvalCaseFile,
} from './feedback-eval-cases';

const logger = new Logger('EvalCasesExport');

/**
 * 把管理端提升的反馈用例写成版本化 JSON。
 *
 * <p>运行前需要数据库和迁移已就绪；脚本只把 export_batch 为空的用例导出，
 * 已导出过的不会重复追加，重复执行是幂等的。</p>
 */
async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const feedback = app.get(AiFeedbackService);
    const [all, pending] = await Promise.all([
      feedback.allCases(),
      feedback.pendingExportCases(),
    ]);
    if (!all.length) {
      console.log('还没有反馈用例');
      return;
    }
    if (!pending.length) {
      console.log('没有新的待导出反馈用例');
      return;
    }

    const batch = `${new Date().toISOString().slice(0, 10)}-${all.length}`;
    // 文件是累积数据集；pending 只决定这次把哪些用例标记为已导出
    const cases = all.map((item) =>
      feedbackToEvalCase({
        feedbackId: item.feedbackId,
        question: item.question,
        answer: item.answer,
        answerable: item.answerable,
        goldDocTitles: item.goldDocTitles,
        keyPoints: item.keyPoints,
        mustNotContain: item.mustNotContain,
      }),
    );
    const payload: FeedbackEvalCaseFile = {
      version: batch,
      generatedAt: new Date().toISOString(),
      cases,
    };
    // BOT / 本地演示可写到临时文件，避免把测试用例写进仓库数据集
    const output = process.env.EVAL_FEEDBACK_CASES_OUT;
    const file = output ? path.resolve(output) : feedbackCasePath();
    fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`);
    await feedback.markExported(
      pending.map((item) => item.id),
      batch,
    );
    logger.log(`已导出 ${cases.length} 条反馈用例：${file}（batch=${batch}）`);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  logger.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
