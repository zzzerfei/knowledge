import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { feedbackToEvalCase } from '../feedback-case';
import {
  FEEDBACK_CASE_FILE,
  feedbackToRetrievalItems,
  loadFeedbackEvalCases,
} from './feedback-eval-cases';

describe('feedback eval cases', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'kh-feedback-eval-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('没有导出文件时返回空数组', () => {
    expect(loadFeedbackEvalCases(root)).toEqual([]);
  });

  it('解析版本化文件，忽略非法用例', () => {
    const valid = feedbackToEvalCase({
      feedbackId: 'f1',
      question: '上线灰度谁负责？',
      answer: '李明。',
      answerable: true,
      goldDocTitles: ['发布流程'],
    });
    fs.writeFileSync(
      path.join(root, FEEDBACK_CASE_FILE),
      JSON.stringify({
        version: '2026-12-09-1',
        generatedAt: new Date().toISOString(),
        cases: [valid, { input: {} }],
      }),
    );

    expect(loadFeedbackEvalCases(root)).toEqual([valid]);
  });

  it('文件损坏时返回空数组，不阻断 eval:ci', () => {
    fs.writeFileSync(path.join(root, FEEDBACK_CASE_FILE), '{not-json');
    expect(loadFeedbackEvalCases(root)).toEqual([]);
  });

  it('反馈用例可映射成检索消融项：拒答题不进召回分母', () => {
    const answerable = feedbackToEvalCase({
      feedbackId: 'f1',
      question: '上线灰度谁负责？',
      answer: '李明。',
      answerable: true,
      goldDocTitles: ['发布流程'],
    });
    const refusal = feedbackToEvalCase({
      feedbackId: 'f2',
      question: '年会抽奖规则？',
      answer: '知识库里没有相关内容。',
      answerable: false,
    });

    expect(feedbackToRetrievalItems([answerable, refusal])).toEqual([
      {
        id: 'feedback-f1',
        query: '上线灰度谁负责？',
        suite: 'paraphrase',
        answerable: true,
        relevantDocTitles: ['发布流程'],
        hardNegativeTitles: [],
      },
      {
        id: 'feedback-f2',
        query: '年会抽奖规则？',
        suite: 'paraphrase',
        answerable: false,
        relevantDocTitles: [],
        hardNegativeTitles: [],
      },
    ]);
  });
});
