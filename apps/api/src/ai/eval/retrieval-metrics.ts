/**
 * 检索指标：纯函数，不依赖 ES / DB，便于单测与 CI 复用。
 *
 * <p>全部按「文档级」计算：同一篇文档命中多个 chunk 只算一次，位次取
 * 它在去重列表里的位置。按 chunk 计位次会让一篇长文档的 3 个 chunk 占满
 * Top3，把 MRR 算得虚高。</p>
 */

/** 参与排序的最小字段：只需要文档标识与标题。 */
export type RankableHit = {
  documentId: string;
  documentTitle: string;
};

/** 按 documentId 去重，保留首次出现的顺序，最多取 depth 篇。 */
export function dedupeDocIds(hits: RankableHit[], depth: number): string[] {
  const seen = new Set<string>();
  const ranked: string[] = [];
  for (const hit of hits) {
    if (seen.has(hit.documentId)) continue;
    seen.add(hit.documentId);
    ranked.push(hit.documentId);
    if (ranked.length >= depth) break;
  }
  return ranked;
}

/** 首个金标文档的位次（1 起），未命中返回 null。 */
export function firstGoldRank(
  rankedDocIds: string[],
  goldDocIds: ReadonlySet<string>,
  k: number,
): number | null {
  const head = rankedDocIds.slice(0, k);
  const index = head.findIndex((id) => goldDocIds.has(id));
  return index >= 0 ? index + 1 : null;
}

/** Recall@K（单个金标集）：Top-K 是否出现任一金标文档，返回 0 / 1。 */
export function recallAtK(
  rankedDocIds: string[],
  goldDocIds: ReadonlySet<string>,
  k: number,
): number {
  return firstGoldRank(rankedDocIds, goldDocIds, k) === null ? 0 : 1;
}

/** MRR@K 的单条贡献：1/rank，未命中为 0。 */
export function reciprocalRankAtK(
  rankedDocIds: string[],
  goldDocIds: ReadonlySet<string>,
  k: number,
): number {
  const rank = firstGoldRank(rankedDocIds, goldDocIds, k);
  return rank === null ? 0 : 1 / rank;
}

/**
 * nDCG@K：二元相关性（金标 1 / 其他 0）、线性 gain、log2 折扣。
 * 单条 query 只关心「金标排多前」，所以 IDCG 取理想排序前 |gold| 位。
 */
export function ndcgAtK(
  rankedDocIds: string[],
  goldDocIds: ReadonlySet<string>,
  k: number,
): number {
  if (!goldDocIds.size) return 0;
  let dcg = 0;
  const head = rankedDocIds.slice(0, k);
  for (let i = 0; i < head.length; i += 1) {
    if (goldDocIds.has(head[i])) dcg += 1 / Math.log2(i + 2);
  }
  let idcg = 0;
  const idealLen = Math.min(goldDocIds.size, k);
  for (let i = 0; i < idealLen; i += 1) {
    idcg += 1 / Math.log2(i + 2);
  }
  return idcg > 0 ? dcg / idcg : 0;
}

/** 线性插值分位数；样本为空时返回 0。n=22 的 P95 取近似值，够看趋势。 */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const lower = Math.floor(pos);
  const upper = Math.ceil(pos);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (pos - lower);
}
