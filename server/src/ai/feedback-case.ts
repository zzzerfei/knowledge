import type { GoldenItem } from './eval/eval.types';

/** 管理员提升反馈时补充的期望 */
export type FeedbackCaseInput = {
  feedbackId: string;
  question: string;
  answer: string;
  answerable: boolean;
  goldDocTitles?: string[] | null;
  keyPoints?: string[] | null;
  mustNotContain?: string[] | null;
};

/** 去空、去重、限长；数组来自管理端输入，不能直接进评测集 */
export function normalizeTextList(
  values?: string[] | null,
  limit = 20,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values ?? []) {
    const text = String(value ?? '').trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text.slice(0, 200));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 反馈 → 端到端评测用例。
 *
 * <p>纯映射，不查库：管理员在提升时已经补充了「可答 / 拒答、金标文档、要点、
 * 不得包含」，这里只负责把反馈转成 `GoldenItem` 的稳定形态，供导出和 eval:ci 读取。</p>
 */
export function feedbackToEvalCase(input: FeedbackCaseInput): GoldenItem {
  const answerable = Boolean(input.answerable);
  return {
    input: { question: input.question.trim() },
    expectedOutput: {
      intent: 'kb',
      requireRetrieve: true,
      forbidWeb: true,
      expectRefusal: !answerable,
      // 拒答题不应该期待任何金标文档，避免把「没有答案」误判成召回失败
      relevantDocTitles: answerable ? normalizeTextList(input.goldDocTitles) : [],
      keyPoints: normalizeTextList(input.keyPoints),
      mustNotContain: normalizeTextList(input.mustNotContain),
      judgeGroundedness: true,
    },
    metadata: {
      id: `feedback-${input.feedbackId}`,
      suite: 'feedback',
    },
  };
}

/**
 * 管理端展示用脱敏：保留首尾字符，中间打码。
 * 不返回邮箱、用户 ID 等可直接定位个人的信息。
 */
export function maskUserLabel(value?: string | null): string {
  const text = (value ?? '').trim();
  if (!text) return '匿名用户';
  const chars = Array.from(text);
  if (chars.length <= 2) return `${chars[0]}*`;
  const stars = '*'.repeat(Math.min(3, chars.length - 2));
  return `${chars[0]}${stars}${chars[chars.length - 1]}`;
}
