import { Injectable, Logger } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { GraphBuildService } from "../pipeline/graph-build.service";
import { PipelineOrchestrator } from "../pipeline/pipeline.orchestrator";
import { SearchIndexService } from "../pipeline/search-index.service";
import { VectorIndexService } from "../pipeline/vector-index.service";
import { RabbitMqService } from "../mq/rabbitmq.service";
import { RedisService } from "../redis/redis.service";
import { retrievalCacheStatKeys } from "../ai/hybrid-retrieval.service";
import {
  diagnoseTurn,
  judgeOverview,
  judgeQuality,
  judgeTrace,
} from "./verdict";
import type { ChatTurnMeta } from "../ai/chat.types";
import {
  DocumentStatus,
  DOCUMENT_STATUS_LABEL,
} from "../document/document-status";

export type ReindexStage = "rag" | "search" | "kg" | "all";

export type TaskItem = {
  id: string;
  documentId: string | null;
  title: string | null;
  stage: string;
  status: string;
  detail: string | null;
  error: string | null;
  latencyMs: number;
  createdAt: string;
};

/**
 * 管理后台「系统状态」的数据聚合。
 *
 * <p>只读为主；唯一的写操作是重建索引，且由 Controller 限制为管理员。</p>
 * <p>每个数据源独立容错：ES 挂了只让 ES 区块变空，不影响整个响应。</p>
 */
@Injectable()
export class ObservabilityService {
  private readonly logger = new Logger(ObservabilityService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly vectorIndex: VectorIndexService,
    private readonly searchIndex: SearchIndexService,
    private readonly graphBuild: GraphBuildService,
    private readonly rabbitmq: RabbitMqService,
    private readonly orchestrator: PipelineOrchestrator,
    private readonly redis: RedisService,
  ) {}

  /** 库维度统计：文档数、chunk 数、切分配置与重建状态 */
  async getLibraryStats() {
    const [rows, chunkCounts] = await Promise.all([
      this.dataSource.query<
        Array<{
          id: string;
          name: string;
          is_public: boolean;
          chunk_strategy: string;
          chunk_size: number;
          chunk_overlap: number;
          rebuild_status: string;
          last_rebuilt_at: Date | null;
          documents: string;
          published: string;
        }>
      >(
        `SELECT l.id::text AS id, l.name, l.is_public, l.chunk_strategy,
                l.chunk_size, l.chunk_overlap, l.rebuild_status, l.last_rebuilt_at,
                COUNT(d.id)::text AS documents,
                COUNT(d.id) FILTER (WHERE d.status = 1)::text AS published
         FROM kh_library l
         LEFT JOIN kh_document d
           ON d.library_id = l.id AND d.deleted = false
         WHERE l.deleted = false
         GROUP BY l.id, l.name, l.is_public, l.chunk_strategy, l.chunk_size,
                  l.chunk_overlap, l.rebuild_status, l.last_rebuilt_at, l.created_at
         ORDER BY l.created_at ASC`,
      ),
      this.vectorIndex.getChunkStatsByLibrary().catch(() => null),
    ]);

    const items = rows.map((row) => ({
      id: row.id,
      name: row.name,
      isPublic: row.is_public,
      chunkStrategy: row.chunk_strategy,
      chunkSize: Number(row.chunk_size),
      chunkOverlap: Number(row.chunk_overlap),
      rebuildStatus: row.rebuild_status,
      lastRebuiltAt: row.last_rebuilt_at,
      documents: Number(row.documents),
      published: Number(row.published),
      chunks: chunkCounts?.get(row.id) ?? null,
    }));

    return {
      generatedAt: new Date().toISOString(),
      libraries: items,
      totals: {
        libraries: items.length,
        documents: items.reduce((sum, item) => sum + item.documents, 0),
        published: items.reduce((sum, item) => sum + item.published, 0),
        chunks: chunkCounts
          ? [...chunkCounts.values()].reduce((sum, n) => sum + n, 0)
          : null,
      },
    };
  }

  async getOverview() {
    const [
      documents,
      chunkStats,
      searchCount,
      graphStats,
      queues,
      taskStats,
      aiStats,
      chunkAlias,
      documentAlias,
    ] = await Promise.all([
      this.loadDocuments(),
      this.vectorIndex.getChunkStats().catch(() => null),
      this.searchIndex.getDocumentCount().catch(() => null),
      this.graphBuild.getGraphStats().catch(() => null),
      this.rabbitmq.getQueueStats().catch(() => null),
      this.loadTaskStats(),
      this.loadAiStats(),
      this.vectorIndex.aliasStatus().catch(() => null),
      this.searchIndex.aliasStatus().catch(() => null),
    ]);

    const publishedIds = documents.publishedIds;
    const indexedIds = new Set(chunkStats?.documentIds ?? []);
    const missing = publishedIds.filter((id) => !indexedIds.has(id));
    const orphan = [...indexedIds].filter((id) => !publishedIds.includes(id));

    const consistency = {
      inSync:
        chunkStats !== null && missing.length === 0 && orphan.length === 0,
      missing,
      orphan,
    };
    const verdicts = judgeOverview({
      consistency,
      queues: queues ?? [],
      tasks: taskStats,
    });

    return {
      generatedAt: new Date().toISOString(),
      verdicts,
      services: {
        postgres: documents.ok,
        elasticsearch: chunkStats !== null,
        neo4j: graphStats !== null,
        rabbitmq: queues !== null,
      },
      documents: {
        total: documents.rows.length,
        byStatus: documents.byStatus,
        published: publishedIds.length,
      },
      index: {
        chunks: chunkStats?.count ?? null,
        chunkDocuments: chunkStats ? indexedIds.size : null,
        searchDocuments: searchCount,
        consistency,
        aliases: {
          chunk: chunkAlias,
          document: documentAlias,
        },
      },
      graph: graphStats ?? {
        nodes: null,
        relationships: null,
        labels: {},
      },
      queues: queues ?? [],
      queueSource: queues?.[0]?.source ?? null,
      tasks: taskStats,
      ai: aiStats,
    };
  }

  /**
   * 别名回滚：把 chunk / document 别名切到上一版本。
   * 只在确认新版本有问题时手动触发；两个索引分别回滚，互不阻塞。
   */
  async rollbackAliases(target: "chunk" | "document" | "both" = "both") {
    const result: Record<string, { ok: boolean; value?: unknown; error?: string }> =
      {};
    if (target === "chunk" || target === "both") {
      result.chunk = await this.runAliasAction(() =>
        this.vectorIndex.rollbackAlias(),
      );
    }
    if (target === "document" || target === "both") {
      result.document = await this.runAliasAction(() =>
        this.searchIndex.rollbackAlias(),
      );
    }
    return result;
  }

  private async runAliasAction(action: () => Promise<unknown>) {
    try {
      return { ok: true, value: await action() };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** 失败任务清单（默认最近失败，用于页面上的重试入口） */
  async listTasks(params: {
    status?: string;
    stage?: string;
    limit?: number;
  }): Promise<TaskItem[]> {
    const limit = Math.min(Math.max(params.limit ?? 20, 1), 100);
    const where: string[] = [];
    const values: unknown[] = [];
    if (params.status) {
      values.push(params.status);
      where.push(`t.status = $${values.length}`);
    }
    if (params.stage) {
      values.push(params.stage);
      where.push(`t.stage = $${values.length}`);
    }
    values.push(limit);
    const rows = await this.dataSource.query(
      `SELECT t.id::text AS id, t.document_id::text AS "documentId", d.title,
              t.stage, t.status, t.detail, t.error, t.latency_ms AS "latencyMs",
              t.created_at AS "createdAt"
         FROM kh_pipeline_task t
         LEFT JOIN kh_document d ON d.id = t.document_id
        ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY t.created_at DESC
        LIMIT $${values.length}`,
      values,
    );
    return rows as TaskItem[];
  }

  /** 最近一次问答的完整明细：问题、回答、阶段耗时、结构化摘要 */
  async getLastTrace() {
    try {
      const latest = (await this.dataSource.query(
        `SELECT trace_id AS "traceId"
           FROM (
             SELECT trace_id, created_at FROM kh_chat_trace_span
              WHERE created_at >= now() - interval '24 hours'
             UNION ALL
             SELECT trace_id, created_at FROM kh_ai_message
              WHERE trace_id IS NOT NULL
                AND created_at >= now() - interval '24 hours'
           ) t
          GROUP BY trace_id
          ORDER BY max(created_at) DESC
          LIMIT 1`,
      )) as Array<{ traceId: string }>;
      if (!latest.length) return null;
      return this.getTrace(latest[0].traceId);
    } catch (error) {
      this.logger.warn(
        `读取最近一次问答链路失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  /** 按 traceId 取单轮明细：能回答「这一问查了什么、答了什么、慢在哪」 */
  async getTrace(traceId: string) {
    const [spans, calls, messageRows] = await Promise.all([
      this.dataSource.query(
        `SELECT name, latency_ms AS "latencyMs", ok, detail
           FROM kh_chat_trace_span
          WHERE trace_id = $1
          ORDER BY created_at ASC`,
        [traceId],
      ) as Promise<
        Array<{
          name: string;
          latencyMs: number;
          ok: boolean;
          detail: string | null;
        }>
      >,
      this.dataSource.query(
        `SELECT scene, model, prompt_tokens AS "promptTokens",
                llm_calls AS "llmCalls",
                prompt_tokens_peak AS "promptTokensPeak",
                completion_tokens AS "completionTokens",
                latency_ms AS "latencyMs", ok
           FROM kh_ai_call_log
          WHERE trace_id = $1
          ORDER BY created_at ASC`,
        [traceId],
      ) as Promise<
        Array<{
          scene: string;
          model: string;
          promptTokens: number;
          llmCalls: number | null;
          promptTokensPeak: number | null;
          completionTokens: number;
          latencyMs: number;
          ok: boolean;
        }>
      >,
      this.dataSource.query(
        `SELECT m.id::text AS id, m.session_id::text AS "sessionId",
                m.content AS answer, m.meta, m.created_at AS "createdAt",
                (SELECT u.content FROM kh_ai_message u
                  WHERE u.session_id = m.session_id
                    AND u.role = 'user'
                    AND u.created_at <= m.created_at
                  ORDER BY u.created_at DESC
                  LIMIT 1) AS question
           FROM kh_ai_message m
          WHERE m.trace_id = $1 AND m.role = 'assistant'
          LIMIT 1`,
        [traceId],
      ) as Promise<
        Array<{
          id: string;
          sessionId: string;
          answer: string;
          meta: ChatTurnMeta | null;
          createdAt: Date;
          question: string | null;
        }>
      >,
    ]);

    const message = messageRows[0];
    if (!spans.length && !calls.length && !message) return null;

    const feedbackRows = message
      ? ((await this.dataSource.query(
          `SELECT rating, reason FROM kh_ai_feedback
            WHERE message_id = $1
            ORDER BY updated_at DESC
            LIMIT 1`,
          [message.id],
        )) as Array<{ rating: number; reason: string | null }>)
      : [];
    const feedback = feedbackRows[0] ?? null;
    const downFeedback =
      feedback && feedback.rating === -1
        ? feedback.reason || "未填写原因"
        : null;

    const meta = message?.meta ?? null;
    const totalMs =
      spans.find((item) => item.name === "chat.turn")?.latencyMs ?? null;
    // chat 场景记录的是整轮耗时，其余场景之和就是生成前的前置成本
    const prepMs = calls
      .filter((item) => item.scene !== "chat")
      .reduce((sum, item) => sum + item.latencyMs, 0);
    return {
      traceId,
      endedAt: message?.createdAt ?? null,
      sessionId: message?.sessionId ?? null,
      question: message?.question ?? null,
      answer: message?.answer ?? null,
      meta,
      feedback: feedback
        ? { rating: feedback.rating, reason: feedback.reason }
        : null,
      diagnosis: diagnoseTurn({
        meta,
        totalMs,
        prepMs: calls.length ? prepMs : null,
        downFeedback,
      }),
      totalMs,
      prepMs: calls.length ? prepMs : null,
      spans,
      calls,
      verdicts: judgeTrace({ totalMs, spans, calls, meta }),
    };
  }

  /** 近 N 天问答质量：命中率、拒答率、改写率、token 与延迟分位 */
  async getQuality(days = 7) {
    const span = Math.min(Math.max(days, 1), 30);
    try {
      const [turnRows, callRows, feedbackRows, negativeRows, contextRows] =
        await Promise.all([
          this.dataSource.query(
            `SELECT count(*)::int AS turns,
                  count(*) FILTER (WHERE meta->>'gradeOk' = 'true')::int AS "hitTurns",
                  count(*) FILTER (WHERE meta->>'refused' = 'true')::int AS "refusedTurns",
                  count(*) FILTER (
                    WHERE COALESCE((meta->>'rewriteCount')::int, 0) > 0
                  )::int AS "rewriteTurns",
                  count(*) FILTER (
                    WHERE COALESCE((meta->>'webUsed')::boolean, false)
                  )::int AS "webTurns",
                  count(*) FILTER (
                    WHERE COALESCE((meta->>'invalidCitations')::int, 0) > 0
                  )::int AS "invalidCitationTurns",
                  round(avg(COALESCE((meta->>'citations')::int, 0)))::int
                    AS "avgCitations"
             FROM kh_ai_message
            WHERE role = 'assistant'
              AND meta IS NOT NULL
              AND created_at >= now() - ($1 || ' days')::interval`,
            [span],
          ) as Promise<
            Array<{
              turns: number;
              hitTurns: number;
              refusedTurns: number;
              rewriteTurns: number;
              webTurns: number;
              invalidCitationTurns: number;
              avgCitations: number;
            }>
          >,
          this.dataSource.query(
            `SELECT count(*)::int AS calls,
                  round(avg(latency_ms))::int AS "avgLatencyMs",
                  percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)::int
                    AS "p95LatencyMs",
                  COALESCE(sum(prompt_tokens + completion_tokens), 0)::int
                    AS tokens
             FROM kh_ai_call_log
            WHERE scene = 'chat'
              AND created_at >= now() - ($1 || ' days')::interval`,
            [span],
          ) as Promise<
            Array<{
              calls: number;
              avgLatencyMs: number;
              p95LatencyMs: number;
              tokens: number;
            }>
          >,
          this.dataSource.query(
            `SELECT count(*) FILTER (WHERE rating = 1)::int AS up,
                  count(*) FILTER (WHERE rating = -1)::int AS down
             FROM kh_ai_feedback
            WHERE created_at >= now() - ($1 || ' days')::interval`,
            [span],
          ) as Promise<Array<{ up: number; down: number }>>,
          this.dataSource.query(
            `SELECT u.content AS question, f.reason,
                  f.created_at AS "createdAt"
             FROM kh_ai_feedback f
             JOIN kh_ai_message m ON m.id = f.message_id
             JOIN LATERAL (
               SELECT content FROM kh_ai_message p
                WHERE p.session_id = m.session_id
                  AND p.role = 'user'
                  AND p.created_at <= m.created_at
                ORDER BY p.created_at DESC
                LIMIT 1
             ) u ON true
            WHERE f.rating = -1
              AND f.created_at >= now() - ($1 || ' days')::interval
            ORDER BY f.created_at DESC
            LIMIT 10`,
            [span],
          ) as Promise<
            Array<{
              question: string;
              reason: string | null;
              createdAt: Date;
            }>
          >,
          // 上下文预算：有多少轮触发裁剪、平均占用多少 token
          this.dataSource.query(
            `SELECT count(*)::int AS turns,
                  count(*) FILTER (
                    WHERE jsonb_array_length(
                      COALESCE(meta->'context'->'degraded', '[]'::jsonb)
                    ) > 0
                  )::int AS "degradedTurns",
                  round(avg((meta->'context'->'parts'->>'total')::numeric))::int
                    AS "avgTokens",
                  round(avg((meta->'compression'->>'savedTokens')::numeric))::int
                    AS "avgSavedTokens"
             FROM kh_ai_message
            WHERE role = 'assistant'
              AND meta ? 'context'
              AND created_at >= now() - ($1 || ' days')::interval`,
            [span],
          ) as Promise<
            Array<{
              turns: number;
              degradedTurns: number;
              avgTokens: number;
              avgSavedTokens: number;
            }>
          >,
        ]);
      const cacheStats = await this.loadRetrievalCacheStats();

      const turns = turnRows[0]?.turns ?? 0;
      const calls = callRows[0]?.calls ?? 0;
      const pct = (part: number, total: number) =>
        total ? Math.round((part / total) * 1000) / 10 : null;
      const hitRate = pct(turnRows[0]?.hitTurns ?? 0, turns);
      const refusalRate = pct(turnRows[0]?.refusedTurns ?? 0, turns);
      const rewriteRate = pct(turnRows[0]?.rewriteTurns ?? 0, turns);
      const webRate = pct(turnRows[0]?.webTurns ?? 0, turns);
      const p95LatencyMs = callRows[0]?.p95LatencyMs ?? null;
      const upCount = feedbackRows[0]?.up ?? 0;
      const downCount = feedbackRows[0]?.down ?? 0;
      const downRate = pct(downCount, turns);
      const invalidCitationRate = pct(
        turnRows[0]?.invalidCitationTurns ?? 0,
        turns,
      );
      const ctxTurns = contextRows[0]?.turns ?? 0;
      const degradedTurns = contextRows[0]?.degradedTurns ?? 0;

      return {
        days: span,
        turns,
        hitRate,
        refusalRate,
        rewriteRate,
        webRate,
        invalidCitationRate,
        context: {
          turns: ctxTurns,
          degradedTurns,
          degradedRate: pct(degradedTurns, ctxTurns),
          avgTokens: contextRows[0]?.avgTokens ?? 0,
        },
        compression: {
          avgSavedTokens: contextRows[0]?.avgSavedTokens ?? 0,
        },
        retrievalCache: cacheStats,
        avgCitations: turnRows[0]?.avgCitations ?? 0,
        calls,
        avgTokens: calls ? Math.round((callRows[0]?.tokens ?? 0) / calls) : 0,
        avgLatencyMs: callRows[0]?.avgLatencyMs ?? 0,
        p95LatencyMs,
        downRate,
        feedback: { up: upCount, down: downCount },
        recentNegative: negativeRows,
        verdicts: judgeQuality({
          turns,
          hitRate,
          refusalRate,
          rewriteRate,
          p95LatencyMs,
          downRate,
          invalidCitationRate,
        }),
      };
    } catch (error) {
      this.logger.warn(
        `读取问答质量失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  /** 近 N 天无命中清单：检索不切题的问题按频次排序，用来补文档 */
  async getGaps(days = 7) {
    const span = Math.min(Math.max(days, 1), 30);
    try {
      const rows = (await this.dataSource.query(
        `SELECT u.content AS question,
                count(*)::int AS count,
                max(m.created_at) AS "lastAt",
                max((m.meta->>'retrieved')::int) AS "maxRetrieved",
                bool_or(COALESCE((m.meta->>'refused')::boolean, false))
                  AS refused,
                (array_agg(m.trace_id ORDER BY m.created_at DESC))[1]
                  AS "lastTraceId"
           FROM kh_ai_message m
           JOIN LATERAL (
             SELECT content FROM kh_ai_message p
              WHERE p.session_id = m.session_id
                AND p.role = 'user'
                AND p.created_at <= m.created_at
              ORDER BY p.created_at DESC
              LIMIT 1
           ) u ON true
          WHERE m.role = 'assistant'
            AND m.meta IS NOT NULL
            AND COALESCE((m.meta->>'allowRetrieve')::boolean, false)
            AND NOT COALESCE((m.meta->>'gradeOk')::boolean, false)
            AND m.created_at >= now() - ($1 || ' days')::interval
          GROUP BY u.content
          ORDER BY count(*) DESC, max(m.created_at) DESC
          LIMIT 20`,
        [span],
      )) as Array<{
        question: string;
        count: number;
        lastAt: Date;
        maxRetrieved: number;
        refused: boolean;
        lastTraceId: string | null;
      }>;
      return rows.map((row) => {
        // 三类缺口的原因不同，处理动作也不同，页面直接按这个给建议
        if (row.refused) {
          return {
            ...row,
            kind: "refused" as const,
            suggestion: "知识库没有可答资料：补一篇覆盖该问题的文档最直接",
          };
        }
        if ((row.maxRetrieved ?? 0) > 0) {
          return {
            ...row,
            kind: "mismatch" as const,
            suggestion:
              "召回到了相近但不切题的内容：补同义词/别名，或检查分块与 rerank 阈值",
          };
        }
        return {
          ...row,
          kind: "empty" as const,
          suggestion:
            "两路检索都 0 命中：先确认文档已发布并进索引，再补口语说法到同义词表",
        };
      });
    } catch (error) {
      this.logger.warn(
        `读取无命中清单失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return [];
    }
  }

  /** 近 N 天 AI 调用趋势（按天） */
  async getAiTrend(days = 7) {
    const span = Math.min(Math.max(days, 1), 30);
    const rows = await this.dataSource.query(
      `SELECT to_char(date_trunc('day', created_at), 'MM-DD') AS day,
              count(*)::int AS calls,
              sum(prompt_tokens + completion_tokens)::int AS tokens,
              sum(CASE WHEN ok THEN 0 ELSE 1 END)::int AS failed,
              round(avg(latency_ms))::int AS "avgLatencyMs"
         FROM kh_ai_call_log
        WHERE created_at >= now() - ($1 || ' days')::interval
        GROUP BY 1
        ORDER BY 1`,
      [span],
    );
    return rows as Array<{
      day: string;
      calls: number;
      tokens: number;
      failed: number;
      avgLatencyMs: number;
    }>;
  }

  /**
   * 直接调用管线重建，不经过 RabbitMQ：
   * 一是管理员操作要立刻看到任务记录，二是避免 MQ 挂掉时按钮无效。
   */
  async reindex(documentIds: string[], stage: ReindexStage) {
    const ids = [...new Set(documentIds.filter(Boolean))].slice(0, 50);
    if (!ids.length) {
      return { triggered: 0, stage };
    }
    void (async () => {
      try {
        if (stage === "rag" || stage === "all") {
          await this.orchestrator.handleRagReindex("BY_DOC_IDS", ids);
        }
        if (stage === "search" || stage === "all") {
          for (const id of ids) {
            await this.orchestrator
              .handleSearchIndex("INDEX", id)
              .catch((error: unknown) =>
                this.logger.warn(
                  `重建检索索引失败 documentId=${id}: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
                ),
              );
          }
        }
        if (stage === "kg" || stage === "all") {
          await this.orchestrator.handleKgBuild("BUILD_BY_DOC_IDS", ids);
        }
      } catch (error) {
        this.logger.warn(
          `重建索引失败：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    })();
    return { triggered: ids.length, stage };
  }

  private async loadDocuments(): Promise<{
    ok: boolean;
    rows: Array<{ id: string; status: number }>;
    byStatus: Record<string, number>;
    publishedIds: string[];
  }> {
    try {
      const rows = (await this.dataSource.query(
        `SELECT id::text AS id, status FROM kh_document`,
      )) as Array<{ id: string; status: number }>;
      const byStatus: Record<string, number> = {};
      for (const row of rows) {
        const label =
          DOCUMENT_STATUS_LABEL[Number(row.status) as DocumentStatus] ??
          `状态${row.status}`;
        byStatus[label] = (byStatus[label] ?? 0) + 1;
      }
      return {
        ok: true,
        rows,
        byStatus,
        publishedIds: rows
          .filter((row) => Number(row.status) === 1)
          .map((row) => row.id),
      };
    } catch (error) {
      this.logger.warn(
        `读取文档统计失败：${error instanceof Error ? error.message : String(error)}`,
      );
      return { ok: false, rows: [], byStatus: {}, publishedIds: [] };
    }
  }

  private async loadTaskStats() {
    try {
      const summary = (await this.dataSource.query(
        `SELECT status, count(*)::int AS count
           FROM kh_pipeline_task
          WHERE created_at >= now() - interval '24 hours'
          GROUP BY status`,
      )) as Array<{ status: string; count: number }>;
      const stats = { success: 0, failed: 0 };
      for (const row of summary) {
        if (row.status === "success") stats.success = row.count;
        if (row.status === "failed") stats.failed = row.count;
      }
      const failedRecent = await this.listTasks({
        status: "failed",
        limit: 10,
      });
      return { last24h: stats, failedRecent };
    } catch (error) {
      this.logger.warn(
        `读取管线任务统计失败：${error instanceof Error ? error.message : String(error)}`,
      );
      return { last24h: { success: 0, failed: 0 }, failedRecent: [] };
    }
  }

  /** 今日检索缓存命中率；Redis 不可用时返回 null，不影响其余聚合 */
  private async loadRetrievalCacheStats() {
    try {
      const keys = retrievalCacheStatKeys();
      const [hitRaw, missRaw] = await Promise.all([
        this.redis.get(keys.hit),
        this.redis.get(keys.miss),
      ]);
      const hits = Number(hitRaw ?? 0);
      const misses = Number(missRaw ?? 0);
      const total = hits + misses;
      return {
        hits,
        misses,
        hitRate: total ? Math.round((hits / total) * 1000) / 10 : null,
      };
    } catch (error) {
      this.logger.warn(
        `读取检索缓存统计失败：${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return { hits: 0, misses: 0, hitRate: null };
    }
  }

  private async loadAiStats() {
    try {
      const [today, scenes] = await Promise.all([
        this.dataSource.query(
          `SELECT count(*)::int AS calls,
                  sum(prompt_tokens + completion_tokens)::int AS tokens,
                  round(avg(latency_ms))::int AS "avgLatencyMs"
             FROM kh_ai_call_log
            WHERE created_at >= date_trunc('day', now())`,
        ) as Promise<
          Array<{ calls: number; tokens: number; avgLatencyMs: number }>
        >,
        this.dataSource.query(
          `SELECT scene, count(*)::int AS calls,
                  sum(prompt_tokens + completion_tokens)::int AS tokens,
                  round(avg(latency_ms))::int AS "avgLatencyMs"
             FROM kh_ai_call_log
            WHERE created_at >= date_trunc('day', now())
            GROUP BY scene
            ORDER BY calls DESC`,
        ) as Promise<
          Array<{
            scene: string;
            calls: number;
            tokens: number;
            avgLatencyMs: number;
          }>
        >,
      ]);
      return {
        today: today[0] ?? { calls: 0, tokens: 0, avgLatencyMs: 0 },
        scenes,
      };
    } catch (error) {
      this.logger.warn(
        `读取 AI 调用统计失败：${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        today: { calls: 0, tokens: 0, avgLatencyMs: 0 },
        scenes: [] as Array<{
          scene: string;
          calls: number;
          tokens: number;
          avgLatencyMs: number;
        }>,
      };
    }
  }
}
