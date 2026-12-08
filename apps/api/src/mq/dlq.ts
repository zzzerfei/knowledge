/** 死信交换机；业务队列不配 broker DLX，重试耗尽后显式投递到这里 */
export const MQ_DLX = 'kh.dlx';

const DLQ_SUFFIX = '.dlq';

/** 业务队列对应的死信队列，如 kh.rag.reindex.queue.dlq */
export function dlqQueueName(queue: string): string {
  return `${queue}${DLQ_SUFFIX}`;
}

/** 死信路由键与队列同名，direct 交换机直接投递 */
export function dlqRoutingKey(queue: string): string {
  return dlqQueueName(queue);
}

/** 进入 DLQ 的完整上下文；重放时按 exchange/routingKey 原样投回业务队列 */
export type DlqEnvelope = {
  queue: string;
  exchange: string;
  routingKey: string;
  messageId: string | null;
  attempts: number;
  error: string;
  failedAt: string;
  payload: unknown;
};

export function buildDlqEnvelope(params: {
  queue: string;
  exchange: string;
  routingKey: string;
  messageId?: string | null;
  attempts: number;
  error: unknown;
  payload: unknown;
}): DlqEnvelope {
  return {
    queue: params.queue,
    exchange: params.exchange,
    routingKey: params.routingKey,
    messageId: params.messageId ?? null,
    attempts: params.attempts,
    error: params.error instanceof Error ? params.error.message : String(params.error),
    failedAt: new Date().toISOString(),
    payload: params.payload,
  };
}

export function parseDlqEnvelope(raw: Buffer | string): DlqEnvelope | null {
  try {
    const value = JSON.parse(raw.toString('utf8')) as Partial<DlqEnvelope>;
    if (
      !value ||
      typeof value !== 'object' ||
      typeof value.exchange !== 'string' ||
      typeof value.routingKey !== 'string' ||
      !('payload' in value)
    ) {
      return null;
    }
    return value as DlqEnvelope;
  } catch {
    return null;
  }
}
