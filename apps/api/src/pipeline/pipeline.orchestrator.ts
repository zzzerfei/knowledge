import { Injectable, Logger } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { EntityManager } from 'typeorm';
import {
  DocumentEntity,
  DocumentStatus,
} from '../document/entities/document.entity';
import {
  DocumentContent,
  DocumentContentDocument,
} from '../document/schemas/document-content.schema';
import { ChunkingService } from './chunking.service';
import { EmbeddingService } from './embedding.service';
import { GraphBuildService } from './graph-build.service';
import { SearchIndexService } from './search-index.service';
import { VectorIndexService } from './vector-index.service';
import { PipelineDocument } from './types/pipeline.types';

/**
 * 发布后知识管线编排器
 *
 * <p>RAG：分块 → Embedding → ES kh_chunk</p>
 * <p>Search：Mongo 全文 → ES kh_document</p>
 * <p>KG：分块 → 抽实体关系 → Neo4j</p>
 *
 * <p>由 {@link DocumentPipelineConsumer} 在消费到 MQ 消息后调用；</p>
 * <p>本类负责「加载文档 → 调具体服务」，不直接碰 RabbitMQ。</p>
 */
@Injectable()
export class PipelineOrchestrator {
  private readonly logger = new Logger(PipelineOrchestrator.name);
  /** 整库重建串行化：别名切换是全局操作，并发重建会互相覆盖 */
  private rebuildQueue: Promise<void> = Promise.resolve();

  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
    @InjectModel(DocumentContent.name)
    private readonly contentModel: Model<DocumentContentDocument>,
    private readonly chunkingService: ChunkingService,
    private readonly embeddingService: EmbeddingService,
    private readonly vectorIndexService: VectorIndexService,
    private readonly searchIndexService: SearchIndexService,
    private readonly graphBuildService: GraphBuildService,
  ) {}

  /**
   * 处理 RAG 重建 / 删除消息。
   *
   * 重建流水线（单文档）：清旧块 → Chunking → Embedding → 写入 ES kh_chunk
   */
  async handleRagReindex(
    type: string,
    documentIds?: string[],
    targetIndex?: string,
  ): Promise<{ total: number; failed: number }> {
    if (type === 'DELETE_BY_DOC_IDS' && documentIds?.length) {
      for (const id of documentIds) {
        await this.vectorIndexService.deleteByDocId(id, targetIndex);
      }
      return { total: documentIds.length, failed: 0 };
    }

    if (type !== 'BY_DOC_IDS' || !documentIds?.length) {
      this.logger.warn(`忽略未支持的 RAG 消息：type=${type}`);
      return { total: 0, failed: 0 };
    }

    const docs = await this.loadDocumentsByIds(documentIds);
    this.logger.log(`RAG 开始索引：type=${type}, total=${docs.length}`);
    let failed = 0;

    for (const doc of docs) {
      try {
        await this.reindexOne(doc, targetIndex);
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`RAG 索引失败：documentId=${doc.id}, ${message}`);
      }
    }
    return { total: docs.length, failed };
  }

  /**
   * 已发布文档改公开/所属团队：只同步三套索引上的可见性字段，
   * 不重跑 embedding / 抽实体。
   */
  async updateVisibility(doc: DocumentEntity) {
    const vis = {
      libraryId: doc.libraryId ?? null,
      isPublic: doc.isPublic ?? false,
      teamId: doc.teamId ?? null,
      authorId: doc.authorId ?? null,
    };
    this.logger.log(
      `同步可见性：documentId=${doc.id}, libraryId=${vis.libraryId ?? '-'}, ` +
        `isPublic=${vis.isPublic}, teamId=${vis.teamId ?? '-'}`,
    );
    await Promise.all([
      this.searchIndexService.updateVisibility(doc.id, vis),
      this.vectorIndexService.updateVisibility(doc.id, vis),
      this.graphBuildService.updateVisibility(doc.id, vis),
    ]);
  }

  /**
   * 整库重建使用：创建 rag/search 两个新版本（复制当前数据），
   * 调用方写入后 commit 原子切别名；失败 abort 保留旧版本。
   */
  async beginIndexRebuild(): Promise<{
    ragIndex: string;
    searchIndex: string;
    commit: () => Promise<void>;
    abort: () => Promise<void>;
  }> {
    const release = await this.acquireRebuildLock();
    try {
      const ragIndex = await this.vectorIndexService.beginRebuild();
      let searchIndex: string;
      try {
        searchIndex = await this.searchIndexService.beginRebuild();
      } catch (error) {
        await this.vectorIndexService.abortRebuild(ragIndex);
        throw error;
      }

      return {
        ragIndex,
        searchIndex,
        commit: async () => {
          try {
            const previousRag =
              await this.vectorIndexService.commitRebuild(ragIndex);
            try {
              await this.searchIndexService.commitRebuild(searchIndex);
            } catch (error) {
              if (previousRag) {
                await this.vectorIndexService
                  .switchAliasTo(previousRag)
                  .catch(() => undefined);
              }
              throw error;
            }
          } finally {
            release();
          }
        },
        abort: async () => {
          try {
            await Promise.allSettled([
              this.vectorIndexService.abortRebuild(ragIndex),
              this.searchIndexService.abortRebuild(searchIndex),
            ]);
          } finally {
            release();
          }
        },
      };
    } catch (error) {
      release();
      throw error;
    }
  }

  /** 简单互斥队列；单实例部署够用，多实例需换 Redis 分布式锁 */
  private async acquireRebuildLock(): Promise<() => void> {
    let resolveCurrent!: () => void;
    const current = new Promise<void>((resolve) => {
      resolveCurrent = resolve;
    });
    const previous = this.rebuildQueue;
    this.rebuildQueue = previous.then(() => current);
    await previous;

    let released = false;
    return () => {
      if (released) return;
      released = true;
      resolveCurrent();
    };
  }

  /**
   * 删除某文档在三套索引里的全部数据（库删除 / 归档 / 重建前调用）。
   * 单个索引失败不阻塞其余清理，但会记录错误。
   */
  async removeDocumentIndexes(documentId: string) {
    const results = await Promise.allSettled([
      this.vectorIndexService.deleteByDocId(documentId),
      this.searchIndexService.deleteDocument(documentId),
      this.graphBuildService.deleteForDocument(documentId),
    ]);
    const failed = results.filter((result) => result.status === 'rejected');
    if (failed.length) {
      this.logger.warn(
        `删除文档索引部分失败：documentId=${documentId}, failed=${failed.length}`,
      );
    }
  }

  /**
   * 处理 Search 索引消息。
   * INDEX：按 documentId 从 Postgres + Mongo 拉全文，写入 ES kh_document。
   * DELETE：按 documentId 删除。
   */
  async handleSearchIndex(
    type: string,
    documentId: string,
    targetIndex?: string,
  ) {
    if (type === 'DELETE') {
      await this.searchIndexService.deleteDocument(documentId, targetIndex);
      return;
    }

    if (type === 'INDEX') {
      const docs = await this.loadDocumentsByIds([documentId]);
      const doc = docs[0];
      if (!doc) {
        this.logger.warn(`Search INDEX 文档不存在：documentId=${documentId}`);
        return;
      }
      await this.searchIndexService.indexDocument(
        this.toSearchIndexDoc(doc),
        targetIndex,
      );
      return;
    }

    this.logger.warn(`忽略未支持的 Search 消息：type=${type}`);
  }

  /**
   * 处理 KG 建图消息。
   * BUILD_*：读正文 → 分块 → 抽实体关系 → 写 Neo4j
   * DELETE_*：删文档节点及其 chunk / 孤儿实体
   */
  async handleKgBuild(type: string, documentIds?: string[]) {
    if (type === 'DELETE_BY_DOC_IDS' && documentIds?.length) {
      for (const id of documentIds) {
        await this.graphBuildService.deleteForDocument(id);
      }
      return;
    }

    const docs =
      type === 'BUILD_BY_DOC_IDS' && documentIds?.length
        ? await this.loadDocumentsByIds(documentIds)
        : type === 'BUILD_ALL'
          ? await this.loadAllPublishedDocuments()
          : [];

    if (!docs.length) {
      this.logger.warn(`忽略未支持或空的 KG 消息：type=${type}`);
      return;
    }

    this.logger.log(`KG 开始建图：type=${type}, total=${docs.length}`);
    await this.graphBuildService.buildBatch(docs);
  }

  /** 单篇：分块 → 批量嵌入 → 落库 */
  private async reindexOne(doc: PipelineDocument, targetIndex?: string) {
    if (!doc.content?.trim()) {
      this.logger.warn(`文档内容为空，跳过 RAG：documentId=${doc.id}`);
      return;
    }

    // 先清旧块，避免重复发布时脏数据残留
    await this.vectorIndexService.deleteByDocId(doc.id, targetIndex);

    const chunks = await this.chunkingService.chunk({
      content: doc.content,
      documentId: doc.id,
      documentTitle: doc.title,
      categoryId: doc.categoryId,
      libraryId: doc.libraryId,
      authorId: doc.authorId,
      teamId: doc.teamId,
      isPublic: doc.isPublic,
      docStatus: doc.status,
      publishTime: this.toIsoDate(doc.publishTime),
    });

    if (!chunks.length) return;

    const embeddings = await this.embeddingService.embedBatch(
      chunks.map((c) => c.content),
    );
    for (let i = 0; i < chunks.length; i++) {
      chunks[i].embedding = embeddings[i];
    }

    await this.vectorIndexService.indexChunks(chunks, targetIndex);
    this.logger.log(
      `RAG 索引完成：documentId=${doc.id}, chunks=${chunks.length}`,
    );
  }

  /** ES date 字段需要 ISO-8601；Date#toString() 会被拒绝 */
  private toIsoDate(value?: Date | string | null): string | null {
    if (value == null) return null;
    if (value instanceof Date) {
      return Number.isNaN(value.getTime()) ? null : value.toISOString();
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  /** 按 ID 列表加载元数据 + Mongo 正文 */
  private async loadDocumentsByIds(ids: string[]): Promise<PipelineDocument[]> {
    const result: PipelineDocument[] = [];
    for (const id of ids) {
      const doc = await this.em.findOne(DocumentEntity, {
        where: { id, deleted: false },
      });
      if (!doc) continue;
      const contentDoc = await this.contentModel
        .findOne({ _id: doc.contentId, deleted: false })
        .lean();
      result.push(this.toPipelineDoc(doc, contentDoc?.content ?? ''));
    }
    return result;
  }

  /** 加载全部已发布且未删除的文档（BUILD_ALL） */
  private async loadAllPublishedDocuments(): Promise<PipelineDocument[]> {
    const docs = await this.em.find(DocumentEntity, {
      where: { deleted: false, status: DocumentStatus.Published },
    });
    const result: PipelineDocument[] = [];
    for (const doc of docs) {
      const contentDoc = await this.contentModel
        .findOne({ _id: doc.contentId, deleted: false })
        .lean();
      result.push(this.toPipelineDoc(doc, contentDoc?.content ?? ''));
    }
    return result;
  }

  /** Postgres 元数据 + Mongo 全文 → ES kh_document 文档 */
  private toSearchIndexDoc(doc: PipelineDocument): Record<string, unknown> {
    return {
      id: doc.id,
      title: doc.title,
      summary: doc.summary ?? null,
      content: doc.content ?? '',
      categoryId: doc.categoryId ?? null,
      libraryId: doc.libraryId ?? null,
      tags: doc.tags ?? null,
      status: doc.status,
      isPublic: doc.isPublic,
      viewCount: doc.viewCount,
      likeCount: doc.likeCount,
      commentCount: doc.commentCount,
      authorId: doc.authorId ?? null,
      teamId: doc.teamId ?? null,
      publishTime: this.toIsoDate(doc.publishTime),
      createdAt: this.toIsoDate(doc.createdAt),
      updatedAt: this.toIsoDate(doc.updatedAt),
    };
  }

  /** Postgres 实体 + Mongo 正文 → 管线统一 DTO */
  private toPipelineDoc(
    doc: DocumentEntity,
    content: string,
  ): PipelineDocument {
    return {
      id: doc.id,
      title: doc.title,
      content,
      summary: doc.summary,
      categoryId: doc.categoryId,
      libraryId: doc.libraryId ?? null,
      authorId: doc.authorId,
      teamId: doc.teamId,
      status: doc.status,
      tags: doc.tags,
      isPublic: doc.isPublic,
      viewCount: doc.viewCount,
      likeCount: doc.likeCount,
      commentCount: doc.commentCount,
      publishTime: doc.publishTime,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }
}
