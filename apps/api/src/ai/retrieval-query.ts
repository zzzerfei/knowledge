/**
 * 检索查询的领域同义词扩展。
 *
 * 只用于 BM25 关键词查询：用户问「金丝雀」，制度文档写「灰度」，
 * 词面不重合会被 BM25 漏掉。扩展只追加同义词，不删除原词；
 * 向量查询仍用原 query，避免同义词把语义向量带偏。
 */
const RETRIEVAL_SYNONYMS: Record<string, string[]> = {
  金丝雀: ['灰度', '灰度发布'],
  canary: ['灰度', '灰度发布'],
};

export function expandRetrievalQuery(query: string): string {
  const extras = new Set<string>();
  for (const [term, synonyms] of Object.entries(RETRIEVAL_SYNONYMS)) {
    if (!query.includes(term)) continue;
    for (const synonym of synonyms) {
      if (!query.includes(synonym)) extras.add(synonym);
    }
  }
  return extras.size ? `${query} ${[...extras].join(' ')}` : query;
}
