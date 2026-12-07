/**
 * 评测 baseline 的结构。
 *
 * <p>只放「可复现」的字段：git sha、数据集版本、检索参数、模型名、语料规模。
 * 指标脱离这些上下文就没有可比性，半年后回来看不出这个数是怎么来的。</p>
 */
export type RetrievalMetricSnapshot = {
  recallAt5: number;
  mrrAt10: number;
  ndcgAt10: number;
  /** 不可答题里 Top1 落在同域干扰文档的比例；没有不可答题为 null。 */
  hardNegativeTop1Rate: number | null;
  p50LatencyMs: number;
  p95LatencyMs: number;
};

/** 一个评估器在整轮评测里的汇总：只对 ok 求均值，失败/跳过单列。 */
export type AgentMetricSnapshot = {
  mean: number;
  n: number;
  skipped: number;
  failed: number;
};

export type EvalBaseline = {
  version: 1;
  generatedAt: string;
  gitSha: string;
  datasetVersion: string;
  corpus: { documents: number };
  config: {
    topK: number;
    hybridTopK: number;
    rerank: boolean;
    models: { embedding: string; rerank: string; judge: string };
    /** 端到端评测每题问答的 topK。 */
    answerTopK?: number;
  };
  retrieval?: {
    queries: { total: number; answerable: number; unanswerable: number };
    modes: Record<string, RetrievalMetricSnapshot>;
  };
  agent?: {
    samples: number;
    metrics: Record<string, AgentMetricSnapshot>;
  };
};

/**
 * 门禁阈值。小样本（可答 18 条、端到端 9 题）下阈值不能设太紧，
 * 否则每次波动都红；这几个数是用来拦「明显退化」，不是用来追小数点。
 */
export const GATE_THRESHOLDS = {
  /** 检索主指标允许的下降幅度。 */
  retrievalDrop: 0.02,
  /** 不可答题误命中率允许的上涨幅度。 */
  hardNegativeRise: 0.05,
  /**
   * P95 延迟允许的相对上涨比例。
   * n=22 时 P95 只由最差 2 个样本决定，一次冷启动就能翻倍，
   * 所以这里放到 50%：只拦「整体变慢」，不拦单次抖动。
   */
  p95Rise: 0.5,
  /**
   * 生成层指标允许的下降幅度。
   * 端到端只有 9 题、可判分 7 题，一题翻转均值就动 0.14，
   * 所以放到 0.15：拦住「整体退化」，不跟 LLM 判分的单次抖动较劲。
   */
  agentDrop: 0.15,
  /** judge 失败率允许的上涨幅度。 */
  graderFailureRise: 0.1,
};

/** 生产链路走的检索模式，门禁只盯它；其余模式只做展示。 */
export const GATE_RETRIEVAL_MODE =
  process.env.EVAL_GATE_MODE || "hybrid-rerank";
