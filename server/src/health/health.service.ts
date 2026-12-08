import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { GraphBuildService } from '../pipeline/graph-build.service';
import { VectorIndexService } from '../pipeline/vector-index.service';
import { RabbitMqService } from '../mq/rabbitmq.service';
import { RedisService } from '../redis/redis.service';

export type HealthCheck = {
  name: 'postgresql' | 'elasticsearch' | 'redis' | 'neo4j' | 'rabbitmq';
  required: boolean;
  ok: boolean;
  degraded: boolean;
  latencyMs: number;
  error?: 'unreachable' | 'timeout';
};

export type ReadinessResult = {
  ok: boolean;
  checks: HealthCheck[];
  timestamp: string;
};

const CHECK_TIMEOUT_MS = 1500;

/**
 * 就绪探针：关键依赖 PG / ES / Redis；Neo4j / RabbitMQ 只标 degraded。
 *
 * <p>只返回状态与耗时，不返回连接串、账号或原始异常，避免探针变成信息泄漏面。</p>
 */
@Injectable()
export class HealthService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly redis: RedisService,
    private readonly vectorIndex: VectorIndexService,
    private readonly graph: GraphBuildService,
    private readonly rabbitmq: RabbitMqService,
  ) {}

  async readiness(): Promise<ReadinessResult> {
    const checks = await Promise.all([
      this.check('postgresql', true, () => this.dataSource.query('SELECT 1')),
      this.check('elasticsearch', true, () => this.vectorIndex.ping()),
      this.check('redis', true, () => this.redis.ping()),
      this.check('neo4j', false, () => this.graph.ping()),
      this.check('rabbitmq', false, () => this.rabbitmq.ping()),
    ]);

    return {
      ok: checks.filter((item) => item.required).every((item) => item.ok),
      checks,
      timestamp: new Date().toISOString(),
    };
  }

  private async check(
    name: HealthCheck['name'],
    required: boolean,
    run: () => Promise<unknown>,
  ): Promise<HealthCheck> {
    const startedAt = Date.now();
    try {
      await withTimeout(Promise.resolve().then(run), CHECK_TIMEOUT_MS);
      return {
        name,
        required,
        ok: true,
        degraded: false,
        latencyMs: Date.now() - startedAt,
      };
    } catch (error) {
      return {
        name,
        required,
        ok: false,
        degraded: !required,
        latencyMs: Date.now() - startedAt,
        error: error instanceof Error && error.message === 'timeout'
          ? 'timeout'
          : 'unreachable',
      };
    }
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}
