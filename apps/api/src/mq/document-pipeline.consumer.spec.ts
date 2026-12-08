import { ConfigService } from '@nestjs/config';
import { ConsumeMessage } from 'amqplib';
import { PipelineOrchestrator } from '../pipeline/pipeline.orchestrator';
import { RedisService } from '../redis/redis.service';
import { DocumentPipelineConsumer } from './document-pipeline.consumer';
import { RAG_REINDEX_QUEUE, SEARCH_INDEX_QUEUE } from './mq.constants';
import { RabbitMqService } from './rabbitmq.service';

class FakeRabbit {
  handlers = new Map<string, (msg: ConsumeMessage) => Promise<void> | void>();

  registerHandler(queue: string, handler: (msg: ConsumeMessage) => unknown) {
    this.handlers.set(queue, handler as (msg: ConsumeMessage) => void);
  }
}

class FakeRedis {
  store = new Map<string, string>();
  failing = false;

  async get(key: string): Promise<string | null> {
    if (this.failing) throw new Error('redis down');
    return this.store.get(key) ?? null;
  }

  async set(key: string, value: string): Promise<void> {
    if (this.failing) throw new Error('redis down');
    this.store.set(key, value);
  }

  async setIfAbsent(key: string, value: string): Promise<boolean> {
    if (this.failing) throw new Error('redis down');
    if (this.store.has(key)) return false;
    this.store.set(key, value);
    return true;
  }

  async del(key: string): Promise<void> {
    if (this.failing) throw new Error('redis down');
    this.store.delete(key);
  }
}

function message(body: unknown): ConsumeMessage {
  return {
    content: Buffer.from(JSON.stringify(body)),
    properties: {},
    fields: {},
  } as unknown as ConsumeMessage;
}

function build() {
  const rabbit = new FakeRabbit();
  const redis = new FakeRedis();
  const orchestrator = {
    handleRagReindex: jest.fn().mockResolvedValue({ total: 1, failed: 0 }),
    handleSearchIndex: jest.fn().mockResolvedValue(undefined),
    handleKgBuild: jest.fn().mockResolvedValue(undefined),
  };
  const config = new ConfigService({ MQ_IDEMPOTENCY_TTL_SECONDS: '60' });
  const consumer = new DocumentPipelineConsumer(
    rabbit as unknown as RabbitMqService,
    orchestrator as unknown as PipelineOrchestrator,
    redis as unknown as RedisService,
    config,
  );
  const rag = rabbit.handlers.get(RAG_REINDEX_QUEUE);
  const search = rabbit.handlers.get(SEARCH_INDEX_QUEUE);
  if (!rag || !search) throw new Error('consumer 未注册 handler');
  return { consumer, rabbit, redis, orchestrator, rag, search };
}

describe('DocumentPipelineConsumer 幂等', () => {
  it('相同 messageId 只处理一次', async () => {
    const { redis, orchestrator, rag } = build();
    const body = {
      messageId: 'm1',
      taskId: 't1',
      type: 'BY_DOC_IDS',
      documentIds: ['d1'],
    };

    await rag(message(body));
    await rag(message(body));

    expect(orchestrator.handleRagReindex).toHaveBeenCalledTimes(1);
    expect(redis.store.has(`kh:mq:done:${RAG_REINDEX_QUEUE}:m1`)).toBe(true);
  });

  it('并发重复投递只处理一次', async () => {
    const { orchestrator, rag } = build();
    const body = {
      messageId: 'm-concurrent',
      taskId: 't-concurrent',
      type: 'BY_DOC_IDS',
      documentIds: ['d1'],
    };

    await Promise.all([rag(message(body)), rag(message(body))]);

    expect(orchestrator.handleRagReindex).toHaveBeenCalledTimes(1);
  });

  it('崩溃后 redelivered 消息可接管残留 processing 标记', async () => {
    const { redis, orchestrator, rag } = build();
    const body = {
      messageId: 'm-crash',
      taskId: 't-crash',
      type: 'BY_DOC_IDS',
      documentIds: ['d1'],
    };
    redis.store.set(`kh:mq:done:${RAG_REINDEX_QUEUE}:m-crash`, 'processing');
    const redelivered = message(body);
    redelivered.fields.redelivered = true;

    await rag(redelivered);

    expect(orchestrator.handleRagReindex).toHaveBeenCalledTimes(1);
    expect(
      redis.store.get(`kh:mq:done:${RAG_REINDEX_QUEUE}:m-crash`),
    ).toBe('done');
  });

  it('旧消息没有 messageId 时回退 taskId', async () => {
    const { orchestrator, rag } = build();
    const body = { taskId: 'legacy-1', type: 'BY_DOC_IDS', documentIds: ['d1'] };

    await rag(message(body));
    await rag(message(body));

    expect(orchestrator.handleRagReindex).toHaveBeenCalledTimes(1);
  });

  it('Search 消息同样幂等', async () => {
    const { orchestrator, search } = build();
    const body = { messageId: 's1', taskId: 's1', type: 'INDEX', documentId: 'd1' };

    await search(message(body));
    await search(message(body));

    expect(orchestrator.handleSearchIndex).toHaveBeenCalledTimes(1);
  });

  it('处理失败不写幂等标记，交给上层重试', async () => {
    const { redis, orchestrator, rag } = build();
    orchestrator.handleRagReindex.mockRejectedValueOnce(new Error('boom'));
    const body = {
      messageId: 'm2',
      taskId: 't2',
      type: 'BY_DOC_IDS',
      documentIds: ['d1'],
    };

    await expect(rag(message(body))).rejects.toThrow('boom');
    expect(redis.store.has(`kh:mq:done:${RAG_REINDEX_QUEUE}:m2`)).toBe(false);
  });

  it('非法消息抛错，不写幂等标记', async () => {
    const { redis, orchestrator, rag } = build();

    await expect(rag(message('not-an-object'))).rejects.toThrow(
      '必须是 JSON 对象',
    );
    await expect(
      rag(
        message({
          messageId: 'bad-type',
          taskId: 'bad-type',
          type: 'NOPE',
          documentIds: [],
        }),
      ),
    ).rejects.toThrow('type 非法');

    expect(orchestrator.handleRagReindex).not.toHaveBeenCalled();
    expect(redis.store.size).toBe(0);
  });

  it('Redis 不可用时仍继续处理', async () => {
    const { redis, orchestrator, rag } = build();
    redis.failing = true;
    const body = {
      messageId: 'm3',
      taskId: 't3',
      type: 'BY_DOC_IDS',
      documentIds: ['d1'],
    };

    await expect(rag(message(body))).resolves.toBeUndefined();
    expect(orchestrator.handleRagReindex).toHaveBeenCalledTimes(1);
  });
});
