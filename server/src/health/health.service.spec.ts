import type { DataSource } from 'typeorm';
import type { GraphBuildService } from '../pipeline/graph-build.service';
import type { VectorIndexService } from '../pipeline/vector-index.service';
import type { RabbitMqService } from '../mq/rabbitmq.service';
import type { RedisService } from '../redis/redis.service';
import { HealthService } from './health.service';

type Fakes = {
  dataSource: { query: jest.Mock };
  redis: { ping: jest.Mock };
  vector: { ping: jest.Mock };
  graph: { ping: jest.Mock };
  rabbit: { ping: jest.Mock };
};

function build(): { service: HealthService; fakes: Fakes } {
  const fakes: Fakes = {
    dataSource: { query: jest.fn().mockResolvedValue([{ '?column?': 1 }]) },
    redis: { ping: jest.fn().mockResolvedValue('PONG') },
    vector: { ping: jest.fn().mockResolvedValue(undefined) },
    graph: { ping: jest.fn().mockResolvedValue(undefined) },
    rabbit: { ping: jest.fn().mockResolvedValue(undefined) },
  };
  const service = new HealthService(
    fakes.dataSource as unknown as DataSource,
    fakes.redis as unknown as RedisService,
    fakes.vector as unknown as VectorIndexService,
    fakes.graph as unknown as GraphBuildService,
    fakes.rabbit as unknown as RabbitMqService,
  );
  return { service, fakes };
}

describe('HealthService', () => {
  it('关键依赖全正常时 ready，可选依赖也正常', async () => {
    const { service } = build();

    const result = await service.readiness();

    expect(result.ok).toBe(true);
    expect(result.checks.map((item) => item.name)).toEqual([
      'postgresql',
      'elasticsearch',
      'redis',
      'neo4j',
      'rabbitmq',
    ]);
    expect(result.checks.every((item) => item.ok)).toBe(true);
    expect(result.checks.every((item) => item.degraded === false)).toBe(true);
  });

  it('关键依赖 ES 故障时整体 not ready', async () => {
    const { service, fakes } = build();
    fakes.vector.ping.mockRejectedValue(new Error('es down'));

    const result = await service.readiness();

    expect(result.ok).toBe(false);
    expect(result.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'elasticsearch',
          required: true,
          ok: false,
          degraded: false,
          error: 'unreachable',
        }),
      ]),
    );
  });

  it('Neo4j / RabbitMQ 故障只标 degraded，不让整体 503', async () => {
    const { service, fakes } = build();
    fakes.graph.ping.mockRejectedValue(new Error('neo4j down'));
    fakes.rabbit.ping.mockRejectedValue(new Error('rabbit down'));

    const result = await service.readiness();

    expect(result.ok).toBe(true);
    expect(result.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'neo4j',
          required: false,
          ok: false,
          degraded: true,
        }),
        expect.objectContaining({
          name: 'rabbitmq',
          required: false,
          ok: false,
          degraded: true,
        }),
      ]),
    );
  });

  it('错误信息不泄漏连接串 / 密码', async () => {
    const { service, fakes } = build();
    fakes.dataSource.query.mockRejectedValue(
      new Error('postgres://user:super-secret@localhost:5432/db'),
    );

    const result = await service.readiness();

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain('super-secret');
    expect(JSON.stringify(result)).not.toContain('postgres://');
  });
});
