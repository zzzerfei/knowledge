import {
  feedbackToEvalCase,
  maskUserLabel,
  normalizeTextList,
} from './feedback-case';

describe('feedbackToEvalCase', () => {
  it('可答题映射成知识库用例，保留金标、要点和禁用事实', () => {
    const item = feedbackToEvalCase({
      feedbackId: 'f1',
      question: '  出差超过五千谁加签？  ',
      answer: '张敏。',
      answerable: true,
      goldDocTitles: ['差旅管理制度'],
      keyPoints: ['张敏', '加签'],
      mustNotContain: ['王芳'],
    });

    expect(item.input.question).toBe('出差超过五千谁加签？');
    expect(item.metadata).toEqual({ id: 'feedback-f1', suite: 'feedback' });
    expect(item.expectedOutput).toEqual(
      expect.objectContaining({
        intent: 'kb',
        requireRetrieve: true,
        forbidWeb: true,
        expectRefusal: false,
        relevantDocTitles: ['差旅管理制度'],
        keyPoints: ['张敏', '加签'],
        mustNotContain: ['王芳'],
        judgeGroundedness: true,
      }),
    );
  });

  it('拒答题强制清空金标文档，避免把无答案误判成召回失败', () => {
    const item = feedbackToEvalCase({
      feedbackId: 'f2',
      question: '公司年会抽奖规则？',
      answer: '知识库里没有相关内容。',
      answerable: false,
      goldDocTitles: ['年会手册'],
      keyPoints: [],
      mustNotContain: ['一等奖'],
    });

    expect(item.expectedOutput.expectRefusal).toBe(true);
    expect(item.expectedOutput.relevantDocTitles).toEqual([]);
    expect(item.expectedOutput.mustNotContain).toEqual(['一等奖']);
  });
});

describe('normalizeTextList', () => {
  it('去空、去重、截断并限制条数', () => {
    const values = [' 差旅 ', '', '差旅', '发布', 'a'.repeat(250)];
    expect(normalizeTextList(values, 3)).toEqual([
      '差旅',
      '发布',
      'a'.repeat(200),
    ]);
  });
});

describe('maskUserLabel', () => {
  it('保留首尾，中间打码', () => {
    expect(maskUserLabel('bot-a')).toBe('b***a');
    expect(maskUserLabel('张三')).toBe('张*');
    expect(maskUserLabel('')).toBe('匿名用户');
  });
});
