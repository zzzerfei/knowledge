import { Client } from '@elastic/elasticsearch';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  libraryVisibilityFilter,
  type LibraryAccessScope,
} from '../library/library-visibility';
import {
  IndexAliasManager,
  type IndexAliasState,
} from './index-alias.manager';

/** ES 文档级全文检索别名；实际写入版本索引 kh_document_vN */
const ES_ALIAS = 'kh_document';
const ES_ALIAS_PREFIX = 'kh_document';

/**
 * 文档级全文搜索索引
 *
 * <p>与 RAG 向量索引的区别：</p>
 * - 这里是「整篇文档」一条记录（标题/摘要/全文），给关键词搜索用
 * - RAG 是「多块 + 向量」，给后续对话检索预留
 *
 * <p>仅写入 Elasticsearch `kh_document`；ES 不可用时跳过写入并打日志。</p>
 */
@Injectable()
export class SearchIndexService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SearchIndexService.name);
  private es: Client | null = null;
  private aliasManager: IndexAliasManager | null = null;
  private readonly esEnabled: boolean;

  constructor(private readonly config: ConfigService) {
    this.esEnabled =
      this.config.get<string>('ELASTICSEARCH_ENABLED', 'true') !== 'false';
  }

  async onModuleInit() {
    if (!this.esEnabled) {
      this.logger.warn('Elasticsearch 已禁用，搜索索引将跳过写入');
      return;
    }

    const node = this.config.get(
      'ELASTICSEARCH_NODE',
      'http://localhost:9200',
    );
    this.es = new Client({ node });
    try {
      const health = await this.es.cluster.health();
      this.logger.log(`SearchIndex ES 已连接：${node}, status=${health.status}`);
      this.aliasManager = new IndexAliasManager(
        this.es,
        ES_ALIAS,
        ES_ALIAS_PREFIX,
        (index) => this.createVersionIndex(index),
        this.logger,
      );
      await this.aliasManager.ensure();
      await this.ensureVisibilityMapping();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Elasticsearch 不可用，搜索索引将跳过写入：${message}`);
      this.es = null;
    }
  }

  async onModuleDestroy() {
    await this.es?.close();
  }

  /** 创建包含当前数据的新版本，供整库重建写入。 */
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

  /**
   * Upsert 一篇文档的搜索记录（含 Mongo 全文）。
   */
  async indexDocument(
    doc: Record<string, unknown>,
    targetIndex = ES_ALIAS,
  ) {
    if (!this.es) {
      this.logger.warn(
        `跳过搜索索引写入（ES 不可用）：documentId=${String(doc.id)}`,
      );
      return;
    }

    const id = String(doc.id);
    await this.es.index({
      index: targetIndex,
      id,
      document: {
        ...doc,
        indexedAt: new Date().toISOString(),
      },
      refresh: true,
    });

    this.logger.log(`搜索索引已写入 ES：documentId=${id}`);
  }

  /** 已发布文档只改库/公开/团队时，补写可见性字段，不必整篇重索引 */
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
        `跳过搜索可见性更新（ES 不可用）：documentId=${documentId}`,
      );
      return;
    }
    try {
      await this.es.update({
        index: ES_ALIAS,
        id: documentId,
        doc: {
          libraryId: vis.libraryId,
          isPublic: vis.isPublic,
          teamId: vis.teamId,
          authorId: vis.authorId,
        },
        refresh: true,
      });
      this.logger.log(`搜索索引可见性已更新：documentId=${documentId}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `搜索索引可见性更新失败：documentId=${documentId}, ${message}`,
      );
    }
  }

  /** 下架 / 删除时从 ES 移除 */
  async deleteDocument(documentId: string, targetIndex = ES_ALIAS) {
    if (!this.es) {
      this.logger.warn(
        `跳过搜索索引删除（ES 不可用）：documentId=${documentId}`,
      );
      return;
    }

    try {
      await this.es.delete({
        index: targetIndex,
        id: documentId,
        refresh: true,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('404')) {
        this.logger.warn(`ES 删除失败：documentId=${documentId}, ${message}`);
      }
    }

    this.logger.log(`搜索索引已删除：documentId=${documentId}`);
  }

  /**
   * 关键词检索 kh_document。
   * ES 不可用时返回空分页，不抛错。
   */
  /** 文档级索引条数；ES 不可用时返回 null。 */
  async getDocumentCount(): Promise<number | null> {
    if (!this.es) return null;
    const result = await this.es.count({ index: ES_ALIAS });
    return result.count;
  }

  async searchDocuments(params: {
    keyword: string;
    page?: number;
    pageSize?: number;
    categoryId?: string;
    libraryId?: string;
    authorId?: string;
    scope?: LibraryAccessScope;
  }) {
    const page = params.page ?? 1;
    const pageSize = Math.min(params.pageSize ?? 10, 50);
    const from = (page - 1) * pageSize;

    if (!this.es) {
      this.logger.warn('跳过搜索查询（ES 不可用）');
      return { items: [], total: 0, page, pageSize };
    }

    const filters: Record<string, unknown>[] = [];
    const vis = params.scope
      ? libraryVisibilityFilter(params.scope, {
          libraryField: 'libraryId',
          authorField: 'authorId',
        })
      : null;
    if (vis) filters.push(vis);
    if (params.categoryId) {
      filters.push({ term: { categoryId: params.categoryId } });
    }
    if (params.libraryId) {
      filters.push({ term: { libraryId: params.libraryId } });
    }
    if (params.authorId) {
      filters.push({ term: { authorId: params.authorId } });
    }

    const keyword = params.keyword.trim();
    // title^3 / summary^2：标题、摘要命中比正文权重大；filter 只筛不参与打分
    const query =
      filters.length > 0
        ? {
            bool: {
              must: [
                    {
                  multi_match: {
                    query: keyword,
                    fields: ['title^3', 'summary^2', 'content'],
                    analyzer: 'ik_smart',
                  },
                },
              ],
              filter: filters,
            },
          }
        : {
            multi_match: {
              query: keyword,
              fields: ['title^3', 'summary^2', 'content'],
              analyzer: 'ik_smart',
            },
          };

    try {
      const response = await this.es.search({
        index: ES_ALIAS,
        from,
        size: pageSize,
        query,
        // 列表不回传全文，仍用 content 做匹配与高亮
        _source: {
          excludes: ['content'],
        },
        // 命中片段打 <em>，给前端做摘要；正文最多 3 段、标题整段不高亮切片
        highlight: {
          fields: {
            title: { number_of_fragments: 0 },
            content: { fragment_size: 160, number_of_fragments: 3 },
            summary: { fragment_size: 120, number_of_fragments: 1 },
          },
        },
      });

      const totalRaw = response.hits.total;
      const total =
        typeof totalRaw === 'number' ? totalRaw : (totalRaw?.value ?? 0);

      const items = (response.hits.hits ?? []).map((hit) => {
        const src = (hit._source ?? {}) as Record<string, unknown>;
        const highlight = hit.highlight ?? {};
        return {
          id: String(src.id ?? hit._id),
          title: src.title ?? '',
          summary: src.summary ?? null,
          categoryId: src.categoryId ?? null,
          libraryId: src.libraryId ?? null,
          tags: src.tags ?? null,
          authorId: src.authorId ?? null,
          teamId: src.teamId ?? null,
          isPublic: src.isPublic ?? null,
          status: src.status ?? null,
          publishTime: src.publishTime ?? null,
          score: hit._score ?? 0,
          highlight: {
            title: highlight.title ?? [],
            summary: highlight.summary ?? [],
            content: highlight.content ?? [],
          },
        };
      });

      return { items, total, page, pageSize };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`搜索查询失败：${message}`);
      return { items: [], total: 0, page, pageSize };
    }
  }

  /** 中文：写入细切（ik_max_word），检索粗切（ik_smart） */
  private readonly ikText = {
    type: 'text' as const,
    analyzer: 'ik_max_word',
    search_analyzer: 'ik_smart',
  };

  /** 创建版本索引（title / summary / content 用 IK） */
  private async createVersionIndex(index: string) {
    if (!this.es) return;
    await this.es.indices.create({
      index,
      mappings: {
        properties: {
          id: { type: 'keyword' },
          title: this.ikText,
          summary: this.ikText,
          content: this.ikText,
          tags: { type: 'keyword' },
          status: { type: 'integer' },
          categoryId: { type: 'keyword' },
          libraryId: { type: 'keyword' },
          authorId: { type: 'keyword' },
          teamId: { type: 'keyword' },
          isPublic: { type: 'boolean' },
          publishTime: { type: 'date' },
        },
      },
    });
    this.logger.log(`已创建 ES 版本索引：${index}`);
  }

  /** 已有索引补可见性字段（旧 mapping 没有 isPublic） */
  private async ensureVisibilityMapping() {
    if (!this.es) return;
    try {
      const state = await this.aliasManager?.status();
      await this.es.indices.putMapping({
        index: state?.currentIndex ?? ES_ALIAS,
        properties: {
          libraryId: { type: 'keyword' },
          isPublic: { type: 'boolean' },
          teamId: { type: 'keyword' },
          authorId: { type: 'keyword' },
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`kh_document 可见性 mapping 更新失败：${message}`);
    }
  }
}
