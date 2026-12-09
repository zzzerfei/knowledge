import { Logger } from "@nestjs/common";
import type { DataSource } from "typeorm";
import {
  DocumentEntity,
  DocumentStatus,
} from "../../document/entities/document.entity";
import { RoleCode } from "../../common/constants/roles";
import type { AuthUser } from "../../auth/auth-user.interface";
import {
  accessScopeFromUser,
  type LibraryAccessScope,
} from "../../library/library-visibility";
import type { ChunkHit } from "../../pipeline/types/pipeline.types";
import type { EmbeddingService } from "../../pipeline/embedding.service";
import type { VectorIndexService } from "../../pipeline/vector-index.service";
import type { RerankerService } from "../reranker.service";
import { expandRetrievalQuery } from "../retrieval-query";
import {
  dedupeDocIds,
  firstGoldRank,
  ndcgAtK,
  percentile,
  recallAtK,
} from "./retrieval-metrics";
import type {
  RetrievalItem,
  RetrievalMode,
  RetrievalModeSummary,
  RetrievalRow,
} from "./retrieval.types";

const logger = new Logger("EvalRetrieval");

/** 文档级排序深度与 chunk 召回深度分开：前者算指标，后者是检索参数。 */
const DOC_DEPTH = 10;

export type RetrievalRunnerDeps = {
  vectorIndex: VectorIndexService;
  embedding: EmbeddingService;
  reranker: RerankerService;
};

export type RetrievalModeRunner = {
  mode: RetrievalMode;
  run: (item: RetrievalItem) => Promise<ChunkHit[]>;
};

/** 评测用管理员：不做 ACL 过滤，避免把公开文档测成空召回。 */
export function evalUser(): AuthUser {
  return {
    userId: process.env.EVAL_USER_ID || "eval-admin",
    username: "eval",
    roles: [RoleCode.ADMIN],
    permissions: [],
    teamIds: [],
  };
}

/**
 * 把数据集里的完整标题解析成 documentId。
 * 标题在库里找不到说明数据集与语料脱节，直接抛错——静默跳过只会得到一个好看的假指标。
 */
export async function resolveGoldDocIds(
  dataSource: DataSource,
  items: RetrievalItem[],
): Promise<Map<string, Set<string>>> {
  const docs = await dataSource.getRepository(DocumentEntity).find({
    select: { id: true, title: true },
  });
  const byTitle = new Map(docs.map((doc) => [doc.title.trim(), doc.id]));
  const resolved = new Map<string, Set<string>>();
  const missing: string[] = [];

  for (const item of items) {
    const ids = new Set<string>();
    for (const title of item.relevantDocTitles) {
      const id = byTitle.get(title);
      if (!id) {
        missing.push(`${item.id} → ${title}`);
        continue;
      }
      ids.add(id);
    }
    for (const title of item.hardNegativeTitles) {
      const id = byTitle.get(title);
      if (!id) {
        missing.push(`${item.id} → 干扰项 ${title}`);
        continue;
      }
      ids.add(id);
    }
    resolved.set(item.id, ids);
  }

  if (missing.length) {
    throw new Error(
      `数据集标题在语料里找不到（共 ${missing.length} 条）：\n${missing.join("\n")}`,
    );
  }
  return resolved;
}

/** 语料统计：写进 baseline，指标脱离语料规模就没有意义。 */
export async function corpusStats(dataSource: DataSource) {
  const documents = await dataSource.getRepository(DocumentEntity).count({
    where: { deleted: false, status: DocumentStatus.Published },
  });
  return { documents };
}

export function buildRetrievalModes(
  deps: RetrievalRunnerDeps,
  opts: { topK: number; hybridTopK: number },
): RetrievalModeRunner[] {
  const { vectorIndex, embedding, reranker } = deps;
  const { topK, hybridTopK } = opts;
  const evalAccess = accessScopeFromUser(evalUser());
  const scope: LibraryAccessScope = {
    unrestricted: evalAccess.unrestricted,
    ids: [],
    userId: evalAccess.userId,
  };
  const chunkDepth = Math.max(topK, DOC_DEPTH);

  return [
    {
      mode: "bm25",
      run: (item: RetrievalItem) =>
        vectorIndex.keywordSearch(item.query, chunkDepth, scope),
    },
    {
      mode: "vector",
      run: async (item: RetrievalItem) => {
        const vector = await embedding.embed(item.query);
        return vectorIndex.knnSearch(vector, chunkDepth, scope);
      },
    },
    {
      mode: "hybrid",
      run: async (item: RetrievalItem) => {
        const vector = await embedding.embed(item.query).catch(() => null);
        const fused = await vectorIndex.searchHybrid({
          query: item.query,
          queryVector: vector,
          hybridTopK,
          scope,
        });
        return fused.slice(0, chunkDepth);
      },
    },
    {
      mode: "hybrid-rerank",
      run: async (item: RetrievalItem) => {
        const vector = await embedding.embed(item.query).catch(() => null);
        const fused = await vectorIndex.searchHybrid({
          query: item.query,
          queryVector: vector,
          hybridTopK,
          scope,
        });
        const reranked = await reranker.rerank(
          expandRetrievalQuery(item.query),
          fused,
          chunkDepth,
        );
        return (reranked ?? fused).slice(0, chunkDepth);
      },
    },
  ];
}

/** 一条 query 在一个模式下的结果。检索失败按「未召回」计，但延迟照记。 */
export async function measureItem(
  mode: RetrievalMode,
  item: RetrievalItem,
  run: (item: RetrievalItem) => Promise<ChunkHit[]>,
  goldDocIds: Set<string>,
): Promise<RetrievalRow> {
  const started = Date.now();
  let hits: ChunkHit[] = [];
  try {
    hits = await run(item);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.warn(`[${mode}] ${item.id} 检索失败：${message}`);
  }
  const latencyMs = Date.now() - started;
  const ranked = dedupeDocIds(hits, DOC_DEPTH);
  const titleById = new Map<string, string>();
  for (const hit of hits) {
    if (!titleById.has(hit.documentId)) {
      titleById.set(hit.documentId, hit.documentTitle);
    }
  }
  const hardNegativeTop1 = item.answerable
    ? null
    : ranked.length > 0 && goldDocIds.has(ranked[0]);

  return {
    id: item.id,
    answerable: item.answerable,
    latencyMs,
    rank: firstGoldRank(ranked, goldDocIds, DOC_DEPTH),
    hitAt5: recallAtK(ranked, goldDocIds, 5),
    ndcgAt10: ndcgAtK(ranked, goldDocIds, DOC_DEPTH),
    hardNegativeTop1,
    topDocTitles: ranked.map((id) => titleById.get(id) ?? ""),
  };
}

/**
 * 汇总一个模式。
 * Recall/MRR/nDCG 的分母只算可答题；不可答题单独看误命中率，
 * 否则「库里有 23 篇文档但答案不存在」这类题会把指标稀释成一个无法解释的数。
 */
export function summarizeMode(
  mode: RetrievalMode,
  rows: RetrievalRow[],
): RetrievalModeSummary {
  const answerable = rows.filter((row) => row.answerable);
  const unanswerable = rows.filter((row) => !row.answerable);
  const latencies = rows.map((row) => row.latencyMs);
  const mean = (values: number[]) =>
    values.length
      ? values.reduce((sum, value) => sum + value, 0) / values.length
      : 0;

  const mrr = mean(answerable.map((row) => (row.rank ? 1 / row.rank : 0)));

  return {
    mode,
    queries: rows.length,
    answerable: answerable.length,
    unanswerable: unanswerable.length,
    recallAt5: mean(answerable.map((row) => row.hitAt5)),
    mrrAt10: Number.isFinite(mrr) ? mrr : 0,
    ndcgAt10: mean(answerable.map((row) => row.ndcgAt10)),
    hardNegativeTop1Rate: unanswerable.length
      ? mean(unanswerable.map((row) => (row.hardNegativeTop1 ? 1 : 0)))
      : null,
    p50LatencyMs: percentile(latencies, 0.5),
    p95LatencyMs: percentile(latencies, 0.95),
    rows,
  };
}

/** 跑完整消融：每个模式遍历全部 query。 */
export async function runRetrievalSuite(
  deps: RetrievalRunnerDeps,
  options: {
    items: RetrievalItem[];
    goldDocIds: Map<string, Set<string>>;
    topK: number;
    hybridTopK: number;
  },
): Promise<RetrievalModeSummary[]> {
  const modes = buildRetrievalModes(deps, {
    topK: options.topK,
    hybridTopK: options.hybridTopK,
  });
  const summaries: RetrievalModeSummary[] = [];

  for (const { mode, run } of modes) {
    const rows: RetrievalRow[] = [];
    for (const item of options.items) {
      rows.push(
        await measureItem(
          mode,
          item,
          run,
          options.goldDocIds.get(item.id) ?? new Set(),
        ),
      );
    }
    const summary = summarizeMode(mode, rows);
    summaries.push(summary);
    logger.log(
      `${mode}: Recall@5=${(summary.recallAt5 * 100).toFixed(1)}%, ` +
        `MRR@10=${summary.mrrAt10.toFixed(3)}, nDCG@10=${summary.ndcgAt10.toFixed(3)}, ` +
        `P95=${summary.p95LatencyMs.toFixed(0)}ms`,
    );
  }
  return summaries;
}
