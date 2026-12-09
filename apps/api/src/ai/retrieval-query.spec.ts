import { expandRetrievalQuery } from './retrieval-query';

describe('expandRetrievalQuery', () => {
  it('把“金丝雀”补成“灰度 / 灰度发布”，保留原 query', () => {
    const query = '上线前如何做金丝雀验证？';
    const expanded = expandRetrievalQuery(query);

    expect(expanded).toContain(query);
    expect(expanded).toContain('灰度');
    expect(expanded).toContain('灰度发布');
  });

  it('没有同义词的 query 原样返回', () => {
    expect(expandRetrievalQuery('员工出差住宿标准是多少？')).toBe(
      '员工出差住宿标准是多少？',
    );
  });

  it('query 已有“灰度”时不重复追加', () => {
    const expanded = expandRetrievalQuery('金丝雀和灰度发布怎么做？');
    expect(expanded.match(/灰度/g)?.length).toBeGreaterThanOrEqual(1);
    expect(expanded).not.toContain('灰度 灰度');
  });

  it('英文 canary 也命中', () => {
    expect(expandRetrievalQuery('how to run canary release?')).toContain('灰度');
  });
});
