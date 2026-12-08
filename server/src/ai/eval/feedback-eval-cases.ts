import * as fs from 'fs';
import * as path from 'path';
import type { GoldenItem } from './eval.types';
import type { RetrievalItem } from './retrieval.types';

export const FEEDBACK_CASE_FILE = 'eval-feedback-cases.json';

const SERVER_ROOT = path.resolve(__dirname, '../../../');

export type FeedbackEvalCaseFile = {
  version: string;
  generatedAt: string;
  cases: GoldenItem[];
};

export function feedbackCasePath(serverRoot = SERVER_ROOT) {
  return path.resolve(serverRoot, FEEDBACK_CASE_FILE);
}

/**
 * 读管理端导出的反馈用例。
 *
 * <p>eval:ci 读版本化文件而不是直接读数据库：数据库只保存工作集，
 * 评测结果才能和导出的数据集版本一一对应。</p>
 */
export function loadFeedbackEvalCases(
  serverRoot = SERVER_ROOT,
): GoldenItem[] {
  const file = feedbackCasePath(serverRoot);
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(
      fs.readFileSync(file, 'utf8'),
    ) as Partial<FeedbackEvalCaseFile>;
    if (!Array.isArray(parsed.cases)) return [];
    return parsed.cases.filter(isGoldenItem);
  } catch {
    return [];
  }
}

/** 反馈用例同时进入检索消融：可答题按问题 + 金标文档判分。 */
export function feedbackToRetrievalItems(
  cases: GoldenItem[] = loadFeedbackEvalCases(),
): RetrievalItem[] {
  return cases.map((item) => ({
    id: item.metadata.id,
    query: item.input.question,
    suite: 'paraphrase',
    answerable: !item.expectedOutput.expectRefusal,
    relevantDocTitles: item.expectedOutput.relevantDocTitles ?? [],
    hardNegativeTitles: [],
  }));
}

function isGoldenItem(value: unknown): value is GoldenItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<GoldenItem>;
  return Boolean(
    item.input &&
      typeof item.input.question === 'string' &&
      item.input.question.trim() &&
      item.expectedOutput &&
      item.metadata &&
      typeof item.metadata.id === 'string',
  );
}
