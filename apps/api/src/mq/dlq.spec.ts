import {
  buildDlqEnvelope,
  dlqQueueName,
  dlqRoutingKey,
  parseDlqEnvelope,
} from './dlq';

describe('DLQ envelope', () => {
  it('拼出队列名与路由键', () => {
    expect(dlqQueueName('kh.rag.reindex.queue')).toBe(
      'kh.rag.reindex.queue.dlq',
    );
    expect(dlqRoutingKey('kh.rag.reindex.queue')).toBe(
      'kh.rag.reindex.queue.dlq',
    );
  });

  it('构建后可解析，保留原 payload 和投递目标', () => {
    const envelope = buildDlqEnvelope({
      queue: 'kh.rag.reindex.queue',
      exchange: 'rag.reindex.exchange',
      routingKey: 'rag.reindex.by_ids',
      messageId: 'm1',
      attempts: 4,
      error: new Error('boom'),
      payload: { messageId: 'm1', taskId: 't1', type: 'BY_DOC_IDS' },
    });

    expect(parseDlqEnvelope(JSON.stringify(envelope))).toEqual({
      ...envelope,
      error: 'boom',
    });
  });

  it('非法内容返回 null，重放时按毒消息处理', () => {
    expect(parseDlqEnvelope('not-json')).toBeNull();
    expect(parseDlqEnvelope('{"payload":{}}')).toBeNull();
  });
});
