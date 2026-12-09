import { Client } from '@elastic/elasticsearch';
import type { estypes } from '@elastic/elasticsearch';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ChunkHit, DocumentChunk } from './types/pipeline.types';
import {
  libraryVisibilityFilter,
  type LibraryAccessScope,
} from '../library/library-visibility';
import { wrapEsQuery } from '../document/document-access';
import { expandRetrievalQuery } from '../ai/retrieval-query';
import {
  IndexAliasManager,
  type IndexAliasState,
} from './index-alias.manager';

/** RAG 分块向量索引别名；实际写入版本索引 kh_chunk_vN */
const CHUNK_ALIAS = 'kh_chunk';
const CHUNK_ALIAS_PREFIX = 'kh_chunk';

/**
 * 向量索引存储
 *
 * <p>写入 Elasticsearch `kh_chunk`，字段含 dense_vector(embedding)，供后续 kNN / 混合检索。</p>
 *
 * <p>职责：</p>
 * - 启动时确保索引 mapping 存在（含 dense_vector）
 * - 按 document_id 删除旧块（重建前先清）
 * - bulk 写入带 embedding 的 chunk
 */
@Injectable()
export class VectorIndexService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(VectorIndexService.name);
  private es: Client | null = null;
  private aliasManager: IndexAliasManager | null = null;
  private readonly esEnabled: boolean;
  private readonly embeddingDims: number;

  constructor(private readonly config: ConfigService) {
    this.esEnabled =
      this.config.get<string>('ELASTICSEARCH_ENABLED', 'true') !== 'false';
    this.embeddingDims = Number(config.get('EMBEDDING_DIMENSION', 1024));
  }

  async onModuleInit() {
    if (!this.esEnabled) {
      this.logger.warn('Elasticsearch 已禁用，RAG 向量索引将跳过写入');
      return;
    }

    const node = this.config.get(
      'ELASTICSEARCH_NODE',
      'http://localhost:9200',
    );
    this.es = new Client({ node });
    try {
      const health = await this.es.cluster.health();
      this.logger.log(
        `VectorIndex ES 已连接：${node}, status=${health.status}`,
      );
      this.aliasManager = new IndexAliasManager(
        this.es,
        CHUNK_ALIAS,
        CHUNK_ALIAS_PREFIX,
        (index) => this.createVersionIndex(index),
        this.logger,
      );
      await this.aliasManager.ensure();
      await this.ensureVisibilityMapping();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Elasticsearch 不可用，RAG 向量写入将跳过：${message}`);
      this.es = null;
    }
  }

  /** 就绪探针用；ES 初始化失败或禁用时直接报不可用 */
  async ping(): Promise<void> {
    if (!this.es) throw new Error('Elasticsearch 未连接');
    await this.es.ping();
  }

  async onModuleDestroy() {
    await this.es?.close();
  }

  /** 创建一个包含当前数据的新版本，供整库重建写入；失败保留旧别名。 */
  async beginRebuild(): Promise<string> {
    if (!this.es || !this.aliasManager) {
      throw new Error('Elasticsearch 未就绪，无法重建索引');
    }
    const state = await this.aliasManager.status();
    if (state.legacyConcrete) {
      throw new Error('当前仍是旧 concrete 索引，请先运行 es:aliases:migrate');
    }
    const index = await this.aliasManager.beginVersion();
    try {
      await this.aliasManager.copyCurrent(index);
      return index;
    } catch (error) {
      await this.aliasManager.abortVersion(index);
      throw error;
    }
  }

  async commitRebuild(index: string): Promise<string | null> {
    if (!this.aliasManager) throw new Error('Elasticsearch 未就绪');
    return this.aliasManager.switchTo(index);
  }

  async abortRebuild(index: string): Promise<void> {
    await this.aliasManager?.abortVersion(index);
  }

  async switchAliasTo(index: string): Promise<string | null> {
    return this.commitRebuild(index);
  }

  async rollbackAlias() {
    if (!this.aliasManager) throw new Error('Elasticsearch 未就绪');
    return this.aliasManager.rollback();
  }

  async aliasStatus(): Promise<IndexAliasState | null> {
    return this.aliasManager?.status() ?? null;
  }

  async migrateLegacyAlias(): Promise<IndexAliasState> {
    if (!this.aliasManager) throw new Error('Elasticsearch 未就绪');
    return this.aliasManager.migrateLegacy();
  }

  /** 已发布文档只改库/公开/团队时，批量改 chunk 可见性，不必重算向量 */
  async updateVisibility(
    documentId: string,
    vis: {
      libraryId: string | null;
      isPublic: boolean;
      teamId: string | null;
      authorId: string | null;
    },
  ) {
    if (!this.es) {
      this.logger.warn(
        `跳过向量可见性更新（ES 不可用）：documentId=${documentId}`,
      );
      return;
    }
    try {
      const result = await this.es.updateByQuery({
        index: CHUNK_ALIAS,
        refresh: true,
        query: { term: { document_id: documentId } },
        script: {
          source:
            'ctx._source.library_id = params.library_id; ctx._source.is_public = params.is_public; ctx._source.team_id = params.team_id; ctx._source.author_id = params.author_id;',
          params: {
            library_id: vis.libraryId,
            is_public: vis.isPublic,
            team_id: vis.teamId,
            author_id: vis.authorId,
          },
        },
      });
      this.logger.log(
        `向量块可见性已更新：documentId=${documentId}, updated=${result.updated ?? 0}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `向量块可见性更新失败：documentId=${documentId}, ${message}`,
      );
    }
  }

  /** 删除某文档全部向量块（发布重建 / 下架时调用）。 */
  async deleteByDocId(documentId: string, targetIndex = CHUNK_ALIAS) {
    if (!this.es) {
      this.logger.warn(
        `跳过删除向量块（ES 不可用）：documentId=${documentId}`,
      );
      return;
    }

    try {
      await this.es.deleteByQuery({
        index: targetIndex,
        query: {
          term: { document_id: documentId },
        },
        refresh: true,
      });
      this.logger.log(`已从 ES 删除文档向量块：documentId=${documentId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 索引尚不存在时忽略
      if (message.includes('index_not_found')) {
        return;
      }
      this.logger.error(
        `ES 删除文档块失败：documentId=${documentId}, error=${message}`,
      );
    }
  }

  /** bulk 写入 / 覆盖 chunk（_id = chunkId）。 */
  async indexChunks(chunks: DocumentChunk[], targetIndex = CHUNK_ALIAS) {
    if (!chunks.length) return;

    if (!this.es) {
      this.logger.warn(
        `跳过向量索引写入（ES 不可用）：chunks=${chunks.length}`,
      );
      return;
    }

    const operations = chunks.flatMap((chunk) => [
      { index: { _index: targetIndex, _id: chunk.chunkId } },
      this.buildDocMap(chunk),
    ]);

    const response = await this.es.bulk({
      refresh: true,
      operations,
    });

    if (response.errors) {
      const failed = response.items
        .filter((item) => item.index?.error)
        .map(
          (item) =>
            `${item.index?._id}: ${item.index?.error?.reason ?? 'unknown'}`,
        );
      this.logger.error(`ES 批量索引部分失败：${failed.join(', ')}`);
      throw new Error(`ES 批量索引部分失败：${failed.length} 条`);
    }

    this.logger.log(`ES 批量索引成功：${chunks.length} chunks → ${targetIndex}`);
  }

  /**
   * BM25 关键词检索（content + document_title，ik_smart）。
   * ES 不可用时返回 []。
   */
  async keywordSearch(
    query: string,
    topK = 20,
    scope?: LibraryAccessScope,
  ): Promise<ChunkHit[]> {
    if (!this.es) {
      this.logger.warn('跳过关键词检索（ES 不可用）');
      return [];
    }
    const trimmed = expandRetrievalQuery(query).trim();
    if (!trimmed) return [];

    const k = this.clampTopK(topK);
    const vis = scope
      ? libraryVisibilityFilter(scope, {
          libraryField: 'library_id',
          authorField: 'author_id',
        })
      : null;
    try {
      const response = await this.es.search({
        index: CHUNK_ALIAS,
        size: k,
        query: wrapEsQuery(
          {
            multi_match: {
              query: trimmed,
              fields: ['document_title^2', 'content'],
              analyzer: 'ik_smart',
            },
          },
          vis,
        ) as estypes.QueryDslQueryContainer,
        _source: [
          'chunk_id',
          'document_id',
          'document_title',
          'content',
          'heading',
        ],
      });
      return this.mapHits(response.hits.hits);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`关键词检索失败：${message}`);
      return [];
    }
  }

  /**
   * kNN 检索知识块（cosine）。
   * ES 不可用或索引为空时返回 []。
   */
  async knnSearch(
    queryVector: number[],
    topK = 20,
    scope?: LibraryAccessScope,
  ): Promise<ChunkHit[]> {
    if (!this.es) {
      this.logger.warn('跳过向量检索（ES 不可用）');
      return [];
    }
    if (!queryVector.length) return [];

    const k = this.clampTopK(topK);
    const vis = scope
      ? libraryVisibilityFilter(scope, {
          libraryField: 'library_id',
          authorField: 'author_id',
        })
      : null;
    try {
      const knn: estypes.KnnSearch = {
        field: 'embedding',
        query_vector: queryVector,
        k,
        num_candidates: Math.max(k * 10, 50),
      };
      if (vis) knn.filter = vis as estypes.QueryDslQueryContainer;
      const response = await this.es.search({
        index: CHUNK_ALIAS,
        size: k,
        knn,
        _source: [
          'chunk_id',
          'document_id',
          'document_title',
          'content',
          'heading',
        ],
      });
      return this.mapHits(response.hits.hits);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`向量检索失败：${message}`);
      return [];
    }
  }

  /**
   * 混合检索粗排：关键词 + 向量并行召回，再按 chunkId 做 RRF 融合。
   * 嵌入失败或未传入时只走关键词。
   */
  async searchHybrid(params: {
    query: string;
    queryVector?: number[] | null;
    hybridTopK?: number;
    rrfC?: number;
    scope?: LibraryAccessScope;
  }): Promise<ChunkHit[]> {
    const hybridTopK = this.clampTopK(params.hybridTopK ?? 20);
    const rrfC = params.rrfC && params.rrfC > 0 ? params.rrfC : 60;

    const [keywordHits, vectorHits] = await Promise.all([
      this.keywordSearch(params.query, hybridTopK, params.scope),
      params.queryVector?.length
        ? this.knnSearch(params.queryVector, hybridTopK, params.scope)
        : Promise.resolve([] as ChunkHit[]),
    ]);

    const fused = this.rrfFuse(keywordHits, vectorHits, rrfC);
    this.logger.log(
      `混合检索 RRF：keyword=${keywordHits.length}, vector=${vectorHits.length}, fused=${fused.length}`,
    );
    return fused;
  }

  /** 库维度 chunk 数；ES 不可用时返回 null，供观测页降级。 */
  async getChunkStatsByLibrary(): Promise<Map<string, number> | null> {
    if (!this.es) return null;
    const response = await this.es.search({
      index: CHUNK_ALIAS,
      size: 0,
      aggs: {
        by_library: { terms: { field: 'library_id', size: 1000 } },
      },
    });
    const aggs = response.aggregations as
      | {
          by_library?: {
            buckets?: Array<{ key: string | number; doc_count: number }>;
          };
        }
      | undefined;
    return new Map(
      (aggs?.by_library?.buckets ?? []).map((bucket) => [
        String(bucket.key),
        bucket.doc_count,
      ]),
    );
  }

  /** 全量 chunk 数与覆盖的 documentId；ES 不可用时返回 null。 */
  async getChunkStats(): Promise<{
    count: number;
    documentIds: string[];
  } | null> {
    if (!this.es) return null;
    const [count, documents] = await Promise.all([
      this.es.count({ index: CHUNK_ALIAS }),
      this.es.search({
        index: CHUNK_ALIAS,
        size: 0,
        aggs: {
          documents: { terms: { field: 'document_id', size: 10000 } },
        },
      }),
    ]);
    const aggs = documents.aggregations as
      | {
          documents?: { buckets?: Array<{ key: string | number }> };
        }
      | undefined;
    return {
      count: count.count,
      documentIds: (aggs?.documents?.buckets ?? []).map((bucket) =>
        String(bucket.key),
      ),
    };
  }

  private clampTopK(topK: number): number {
    return Math.min(Math.max(topK, 1), 50);
  }

  private mapHits(
    hits: Array<{
      _id?: string;
      _score?: number | null;
      _source?: unknown;
    }>,
  ): ChunkHit[] {
    return hits.map((hit) => {
      const src = (hit._source ?? {}) as Record<string, unknown>;
      return {
        chunkId: String(src.chunk_id ?? hit._id),
        documentId: String(src.document_id ?? ''),
        documentTitle: String(src.document_title ?? ''),
        content: String(src.content ?? ''),
        heading: (src.heading as string | null) ?? null,
        score: hit._score ?? 0,
      };
    });
  }

  /**
   * Reciprocal Rank Fusion：score(d) = Σ 1 / (C + rank_r(d))
   * 两路各自按原始得分排序后再算排名。
   */
  private rrfFuse(
    keywordHits: ChunkHit[],
    vectorHits: ChunkHit[],
    rrfC: number,
  ): ChunkHit[] {
    const fused = new Map<string, ChunkHit>();

    const addChannel = (
      hits: ChunkHit[],
      channel: 'keyword' | 'vector',
    ) => {
      const sorted = [...hits].sort((a, b) => b.score - a.score);
      sorted.forEach((hit, rank) => {
        const rrf = 1 / (rrfC + rank + 1);
        const existing = fused.get(hit.chunkId);
        if (!existing) {
          fused.set(hit.chunkId, {
            ...hit,
            score: rrf,
            bm25Score: channel === 'keyword' ? hit.score : 0,
            vectorScore: channel === 'vector' ? hit.score : 0,
          });
          return;
        }
        existing.score += rrf;
        if (channel === 'keyword') existing.bm25Score = hit.score;
        if (channel === 'vector') existing.vectorScore = hit.score;
      });
    };

    addChannel(keywordHits, 'keyword');
    addChannel(vectorHits, 'vector');

    return [...fused.values()].sort((a, b) => b.score - a.score);
  }

  /**
   * 创建版本索引（dense_vector + IK）。
   * document_id 用 keyword：雪花 ID 以字符串传递，避免 JS long 精度问题。
   */
  private async createVersionIndex(index: string) {
    if (!this.es) return;
    await this.es.indices.create({
      index,
      settings: {
        number_of_shards: 1,
        number_of_replicas: 0,
        refresh_interval: '5s',
      },
      mappings: {
        properties: {
          chunk_id: { type: 'keyword' },
          document_id: { type: 'keyword' },
          library_id: { type: 'keyword' },
          document_title: {
            type: 'text',
            analyzer: 'ik_max_word',
            search_analyzer: 'ik_smart',
            fields: { keyword: { type: 'keyword' } },
          },
          content: {
            type: 'text',
            analyzer: 'ik_max_word',
            search_analyzer: 'ik_smart',
          },
          heading: { type: 'keyword' },
          chunk_index: { type: 'integer' },
          total_chunks: { type: 'integer' },
          category_id: { type: 'keyword' },
          author_id: { type: 'keyword' },
          team_id: { type: 'keyword' },
          is_public: { type: 'boolean' },
          doc_status: { type: 'integer' },
          publish_time: { type: 'date' },
          indexed_at: { type: 'date' },
          embedding: {
            type: 'dense_vector',
            dims: this.embeddingDims,
            index: true,
            similarity: 'cosine',
          },
        },
      },
    });
    this.logger.log(`ES 版本索引创建成功：index=${index}`);
  }

  /** 已有索引补可见性字段（旧 mapping 没有 is_public） */
  private async ensureVisibilityMapping() {
    if (!this.es) return;
    try {
      const state = await this.aliasManager?.status();
      await this.es.indices.putMapping({
        index: state?.currentIndex ?? CHUNK_ALIAS,
        properties: {
          library_id: { type: 'keyword' },
          is_public: { type: 'boolean' },
          author_id: { type: 'keyword' },
          team_id: { type: 'keyword' },
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`kh_chunk 可见性 mapping 更新失败：${message}`);
    }
  }

  private buildDocMap(chunk: DocumentChunk): Record<string, unknown> {
    const doc: Record<string, unknown> = {
      chunk_id: chunk.chunkId,
      document_id: chunk.documentId,
      document_title: chunk.documentTitle,
      content: chunk.content,
      heading: chunk.heading ?? null,
      chunk_index: chunk.chunkIndex,
      total_chunks: chunk.totalChunks,
      category_id: chunk.categoryId ?? null,
      library_id: chunk.libraryId ?? null,
      author_id: chunk.authorId ?? null,
      team_id: chunk.teamId ?? null,
      is_public: chunk.isPublic ?? false,
      doc_status: chunk.docStatus ?? null,
      publish_time: chunk.publishTime ?? null,
      indexed_at: new Date().toISOString(),
    };
    if (chunk.embedding?.length) {
      doc.embedding = chunk.embedding;
    }
    return doc;
  }
}
