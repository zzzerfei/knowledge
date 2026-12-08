import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import amqp from 'amqplib';
import { dlqQueueName, parseDlqEnvelope } from '../src/mq/dlq';
import {
  KG_GRAPH_QUEUE,
  PIPELINE_QUEUES,
  RAG_REINDEX_QUEUE,
  SEARCH_INDEX_QUEUE,
} from '../src/mq/mq.constants';

const logger = new Logger('DlqReplay');

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true })],
})
class DlqReplayModule {}

const QUEUE_ALIASES: Record<string, string> = {
  rag: RAG_REINDEX_QUEUE,
  search: SEARCH_INDEX_QUEUE,
  kg: KG_GRAPH_QUEUE,
};

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function resolveQueues(input: string): string[] {
  if (input === 'all') return [...PIPELINE_QUEUES];
  const queue = QUEUE_ALIASES[input] ?? input;
  if (!(PIPELINE_QUEUES as readonly string[]).includes(queue)) {
    throw new Error(
      `未知队列：${input}；可选 all / rag / search / kg 或完整队列名`,
    );
  }
  return [queue];
}

async function replayQueue(
  channel: amqp.ConfirmChannel,
  queue: string,
  limit: number,
): Promise<{ replayed: number; skipped: number; remaining: number }> {
  const dlq = dlqQueueName(queue);
  await channel.assertQueue(dlq, { durable: true });
  let replayed = 0;
  let skipped = 0;

  while (replayed < limit) {
    const message = await channel.get(dlq, { noAck: false });
    if (!message) break;

    const envelope = parseDlqEnvelope(message.content);
    if (!envelope) {
      logger.warn(`无法解析 DLQ 消息，丢弃：queue=${dlq}`);
      channel.nack(message, false, false);
      skipped += 1;
      continue;
    }

    try {
      channel.publish(
        envelope.exchange,
        envelope.routingKey,
        Buffer.from(JSON.stringify(envelope.payload) ?? 'null'),
        {
          contentType: 'application/json',
          persistent: true,
          messageId: envelope.messageId ?? undefined,
        },
      );
      await channel.waitForConfirms();
      channel.ack(message);
      replayed += 1;
    } catch (error) {
      channel.nack(message, false, true);
      throw error;
    }
  }

  const remaining = (await channel.checkQueue(dlq)).messageCount;
  return { replayed, skipped, remaining };
}

async function main() {
  const app = await NestFactory.createApplicationContext(DlqReplayModule, {
    logger: ['error', 'warn'],
  });
  const config = app.get(ConfigService);
  const queueInput = argValue('queue') ?? 'all';
  const limit = Math.max(1, Number(argValue('limit') ?? '1000'));
  const queues = resolveQueues(queueInput);
  const url = config.get<string>(
    'RABBITMQ_URL',
    'amqp://guest:guest@localhost:5672',
  );

  const connection = await amqp.connect(url);
  const channel = await connection.createConfirmChannel();
  try {
    for (const queue of queues) {
      const result = await replayQueue(channel, queue, limit);
      logger.log(
        `DLQ 重放完成 queue=${queue}: replayed=${result.replayed}, ` +
          `skipped=${result.skipped}, remaining=${result.remaining}`,
      );
      console.log(JSON.stringify({ queue, ...result }));
    }
  } finally {
    await channel.close().catch(() => undefined);
    await connection.close().catch(() => undefined);
    await app.close();
  }
}

main().catch((error) => {
  logger.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
