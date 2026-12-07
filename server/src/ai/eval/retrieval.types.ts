/** 检索题类型：口语改写 / 精确标识符 / 语料里没有答案。 */
export type RetrievalSuite = "paraphrase" | "identifier" | "unanswerable";

/**
 * 检索消融的一条 query。
 *
 * <p>金标用「完整文档标题」而不是标题子串：子串会让「发布」同时命中
 * 《生产环境变更与发布流程》和《文档发布审核与权限模型》。运行时再把标题
 * 解析成 documentId 做去重与判分，本地/CI 的 ID 变化不影响数据集本身。</p>
 */
export type RetrievalItem = {
  id: string;
  query: string;
  suite: RetrievalSuite;
  /**
   * 语料里是否存在标准答案。
   * false 的题不进 Recall/MRR/nDCG 的分母（塞进去只会把指标稀释成永远不达标），
   * 只统计「Top1 落在同域干扰文档上」的比例，用来说明为什么必须有下游 grade 过滤。
   */
  answerable: boolean;
  /** 金标文档完整标题。 */
  relevantDocTitles: string[];
  /** 同域干扰文档标题：语料里没有答案时最容易被排到前面的那几篇。 */
  hardNegativeTitles: string[];
};

/** 单条 query 在某个检索模式下的结果（全部为文档级，chunk 已按 documentId 去重）。 */
export type RetrievalRow = {
  id: string;
  answerable: boolean;
  latencyMs: number;
  /** 文档级位次，1 起；未命中为 null。 */
  rank: number | null;
  /** 0 / 1，供 Recall@5 汇总。 */
  hitAt5: number;
  /** 单条 query 的 nDCG@10，未命中为 0。 */
  ndcgAt10: number;
  /** 不可答题：Top1 是否落在同域干扰集；可答题为 null。 */
  hardNegativeTop1: boolean | null;
  topDocTitles: string[];
};

export type RetrievalMode = "bm25" | "vector" | "hybrid" | "hybrid-rerank";

export type RetrievalModeSummary = {
  mode: RetrievalMode;
  queries: number;
  answerable: number;
  unanswerable: number;
  /** 分母 = answerable。 */
  recallAt5: number;
  /** 分母 = answerable。 */
  mrrAt10: number;
  /** 分母 = answerable。 */
  ndcgAt10: number;
  /** 不可答题的误命中率；没有不可答题时为 null。 */
  hardNegativeTop1Rate: number | null;
  p50LatencyMs: number;
  p95LatencyMs: number;
  rows: RetrievalRow[];
};
