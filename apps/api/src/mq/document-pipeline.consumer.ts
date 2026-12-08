import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConsumeMessage } from 'amqplib';
import { PipelineOrchestrator } from '../pipeline/pipeline.orchestrator';
import { RedisService } from '../redis/redis.service';
import {
  KG_GRAPH_QUEUE,
  RAG_REINDEX_QUEUE,
  SEARCH_INDEX_QUEUE,
} from './mq.constants';
import {
  KgBuildMessage,
  ReindexMessage,
  SearchIndexMessage,
} from './messages/pipeline.messages';
import { RabbitMqService } from './rabbitmq.service';

/**
 * 文档发布后管线的 MQ 消费者
 *
 * <p>消费：RAG 向量化 + Search 全文索引 + KG 建图。</p>
 * <p>幂等：成功处理后把 messageId 写入 Redis（带 TTL）；重复投递直接跳过。
 * 重试 / DLQ 由 {@link RabbitMqService} 统一处理。</p>
 */
@Injectable()
export class DocumentPipelineConsumer {
  private readonly logger = new Logger(DocumentPipelineConsumer.name);
  private readonly idempotencyTtl: number;
  private readonly processingTtl: number;

  constructor(
    private readonly rabbit: RabbitMqService,
    private readonly orchestrator: PipelineOrchestrator,
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.idempotencyTtl = Math.max(
      60,
      Number(config.get<string>('MQ_IDEMPOTENCY_TTL_SECONDS', '604800')),
    );
    this.processingTtl = Math.max(
      30,
      Number(config.get<string>('MQ_PROCESSING_TTL_SECONDS', '600')),
    );

    this.rabbit.registerHandler(RAG_REINDEX_QUEUE, (msg) =>
      this.handleRag(msg),
    );
    this.rabbit.registerHandler(SEARCH_INDEX_QUEUE, (msg) =>
      this.handleSearch(msg),
    );
    this.rabbit.registerHandler(KG_GRAPH_QUEUE, (msg) => this.handleKg(msg));
  }

  /** RAG：分块 → 向量化 → ES kh_chunk（dense_vector） */
  private async handleRag(msg: ConsumeMessage) {
    const body = this.parseRag(msg);
    const messageId = this.messageIdOf(body);
    await this.processOnce(
      RAG_REINDEX_QUEUE,
      messageId,
      msg.fields.redelivered,
      '[RAG]',
      async () => {
        this.logger.log(
          `[RAG] type=${body.type}, messageId=${messageId ?? '-'}, ` +
            `documentIds=${JSON.stringify(body.documentIds ?? [])}`,
        );
        await this.orchestrator.handleRagReindex(body.type, body.documentIds);
      },
    );
  }

  /** Search：文档级关键词索引（Elasticsearch kh_document） */
  private async handleSearch(msg: ConsumeMessage) {
    const body = this.parseSearch(msg);
    const messageId = this.messageIdOf(body);
    await this.processOnce(
      SEARCH_INDEX_QUEUE,
      messageId,
      msg.fields.redelivered,
      '[Search]',
      async () => {
        this.logger.log(
          `[Search] type=${body.type}, messageId=${messageId ?? '-'}, ` +
            `documentId=${body.documentId}`,
        );
        await this.orchestrator.handleSearchIndex(body.type, body.documentId);
      },
    );
  }

  /** KG：分块 → 抽实体关系 → Neo4j */
  private async handleKg(msg: ConsumeMessage) {
    const body = this.parseKg(msg);
    const messageId = this.messageIdOf(body);
    await this.processOnce(
      KG_GRAPH_QUEUE,
      messageId,
      msg.fields.redelivered,
      '[KG]',
      async () => {
        this.logger.log(
          `[KG] type=${body.type}, messageId=${messageId ?? '-'}, ` +
            `documentIds=${JSON.stringify(body.documentIds ?? [])}`,
        );
        await this.orchestrator.handleKgBuild(body.type, body.documentIds);
      },
    );
  }

  private async processOnce(
    queue: string,
    messageId: string | undefined,
    redelivered: boolean,
    label: string,
    run: () => Promise<void>,
  ) {
    if (!messageId) {
      this.logger.warn(`${label} 消息缺少 messageId/taskId，跳过幂等检查`);
      await run();
      return;
    }

    const key = `kh:mq:done:${queue}:${messageId}`;
    try {
      if ((await this.redis.get(key)) === 'done') {
        this.logger.log(`${label} 重复消息已处理，跳过：${messageId}`);
        return;
      }
    } catch (error) {
      this.logger.warn(`${label} 幂等检查失败：${this.reason(error)}`);
    }

    // SET NX 抢占：并发重复投递时只有一个消费者真正执行
    let claimed = true;
    try {
      claimed = await this.redis.setIfAbsent(
        key,
        'processing',
        this.processingTtl,
      );
    } catch (error) {
      this.logger.warn(`${label} 幂等抢占失败，继续处理：${this.reason(error)}`);
    }
    // 崩溃后 RabbitMQ 会带 redelivered 重投；此时旧的 processing 声明已无主，允许接管
    if (!claimed && redelivered) {
      await this.release(key, label);
      try {
        claimed = await this.redis.setIfAbsent(
          key,
          'processing',
          this.processingTtl,
        );
      } catch (error) {
        claimed = true;
        this.logger.warn(
          `${label} 幂等接管失败，继续处理：${this.reason(error)}`,
        );
      }
    }
    if (!claimed) {
      this.logger.log(`${label} 重复消息处理中，跳过：${messageId}`);
      return;
    }

    try {
      await run();
      await this.markDone(key, label);
    } catch (error) {
      await this.release(key, label);
      throw error;
    }
  }

  private messageIdOf(body: {
    messageId?: string;
    taskId?: string;
  }): string | undefined {
    return body.messageId || body.taskId || undefined;
  }

  private async markDone(key: string, label: string): Promise<void> {
    try {
      await this.redis.set(key, 'done', this.idempotencyTtl);
    } catch (error) {
      this.logger.warn(`${label} 幂等标记写入失败：${this.reason(error)}`);
    }
  }

  /** 处理失败释放抢占，交给上层重试；避免 10 分钟内不能再处理 */
  private async release(key: string, label: string): Promise<void> {
    try {
      await this.redis.del(key);
    } catch (error) {
      this.logger.warn(`${label} 幂等标记释放失败：${this.reason(error)}`);
    }
  }

  private reason(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  /**
   * 运行时校验：JSON 可解析不代表业务字段正确。
   * 非法消息抛错，交给 RabbitMqService 重试后进 DLQ，不再静默忽略。
   */
  private parseRag(msg: ConsumeMessage): ReindexMessage {
    const body = this.parseObject(msg, 'RAG') as Partial<ReindexMessage>;
    this.assertMessageId(body, 'RAG');
    if (body.type !== 'BY_DOC_IDS' && body.type !== 'DELETE_BY_DOC_IDS') {
      throw new Error(`RAG 消息 type 非法：${String(body.type)}`);
    }
    if (body.documentIds !== undefined && !Array.isArray(body.documentIds)) {
      throw new Error('RAG 消息 documentIds 必须是数组');
    }
    return body as ReindexMessage;
  }

  private parseSearch(msg: ConsumeMessage): SearchIndexMessage {
    const body = this.parseObject(msg, 'Search') as Partial<SearchIndexMessage>;
    this.assertMessageId(body, 'Search');
    if (body.type !== 'INDEX' && body.type !== 'DELETE') {
      throw new Error(`Search 消息 type 非法：${String(body.type)}`);
    }
    if (typeof body.documentId !== 'string' || !body.documentId) {
      throw new Error('Search 消息缺少 documentId');
    }
    return body as SearchIndexMessage;
  }

  private parseKg(msg: ConsumeMessage): KgBuildMessage {
    const body = this.parseObject(msg, 'KG') as Partial<KgBuildMessage>;
    this.assertMessageId(body, 'KG');
    if (
      body.type !== 'BUILD_ALL' &&
      body.type !== 'BUILD_BY_DOC_IDS' &&
      body.type !== 'DELETE_BY_DOC_IDS'
    ) {
      throw new Error(`KG 消息 type 非法：${String(body.type)}`);
    }
    if (body.documentIds !== undefined && !Array.isArray(body.documentIds)) {
      throw new Error('KG 消息 documentIds 必须是数组');
    }
    return body as KgBuildMessage;
  }

  private parseObject(msg: ConsumeMessage, label: string): object {
    let body: unknown;
    try {
      body = JSON.parse(msg.content.toString('utf8'));
    } catch {
      throw new Error(`${label} 消息不是合法 JSON`);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error(`${label} 消息必须是 JSON 对象`);
    }
    return body;
  }

  private assertMessageId(
    body: { messageId?: unknown; taskId?: unknown },
    label: string,
  ) {
    if (
      typeof body.messageId !== 'string' &&
      typeof body.taskId !== 'string'
    ) {
      throw new Error(`${label} 消息缺少 messageId/taskId`);
    }
  }
}
