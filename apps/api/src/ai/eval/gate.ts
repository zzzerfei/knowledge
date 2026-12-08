import {
  GATE_THRESHOLDS,
  type AgentMetricSnapshot,
  type RetrievalMetricSnapshot,
} from './eval-baseline.types';

/**
 * 回归门禁：纯函数，输入两份快照，输出违规列表。
 * 只拦「明显退化」，不追小数点波动；没有 baseline 的指标跳过而不是报错，
 * 否则第一次跑、或者新加指标时门禁会直接挂掉。
 */
export type GateViolation = {
  scope: 'retrieval' | 'agent';
  metric: string;
  baseline: number;
  current: number;
  delta: number;
  rule: string;
};

function checkDrop(
  scope: GateViolation['scope'],
  metric: string,
  baseline: number | null | undefined,
  current: number | null | undefined,
  limit: number,
  label = '下降',
): GateViolation | null {
  if (baseline == null || current == null) return null;
  const delta = current - baseline;
  if (delta < -limit) {
    return {
      scope,
      metric,
      baseline,
      current,
      delta,
      rule: `${label}超过 ${limit}`,
    };
  }
  return null;
}

function checkRise(
  scope: GateViolation['scope'],
  metric: string,
  baseline: number | null | undefined,
  current: number | null | undefined,
  limit: number,
): GateViolation | null {
  if (baseline == null || current == null) return null;
  const delta = current - baseline;
  if (delta > limit) {
    return {
      scope,
      metric,
      baseline,
      current,
      delta,
      rule: `上涨超过 ${limit}`,
    };
  }
  return null;
}

function checkRelativeRise(
  scope: GateViolation['scope'],
  metric: string,
  baseline: number | null | undefined,
  current: number | null | undefined,
  limit: number,
): GateViolation | null {
  if (baseline == null || current == null || baseline <= 0) return null;
  const ratio = (current - baseline) / baseline;
  if (ratio > limit) {
    return {
      scope,
      metric,
      baseline,
      current,
      delta: current - baseline,
      rule: `相对上涨超过 ${(limit * 100).toFixed(0)}%`,
    };
  }
  return null;
}

const RETRIEVAL_CHECKS: Array<{
  key: keyof RetrievalMetricSnapshot;
  check: (
    metric: string,
    baseline: number | null,
    current: number | null,
  ) => GateViolation | null;
}> = [
  {
    key: 'recallAt5',
    check: (metric, b, c) =>
      checkDrop('retrieval', metric, b, c, GATE_THRESHOLDS.retrievalDrop),
  },
  {
    key: 'mrrAt10',
    check: (metric, b, c) =>
      checkDrop('retrieval', metric, b, c, GATE_THRESHOLDS.retrievalDrop),
  },
  {
    key: 'ndcgAt10',
    check: (metric, b, c) =>
      checkDrop('retrieval', metric, b, c, GATE_THRESHOLDS.retrievalDrop),
  },
  {
    key: 'hardNegativeTop1Rate',
    check: (metric, b, c) =>
      checkRise('retrieval', metric, b, c, GATE_THRESHOLDS.hardNegativeRise),
  },
  {
    key: 'p95LatencyMs',
    check: (metric, b, c) =>
      checkRelativeRise('retrieval', metric, b, c, GATE_THRESHOLDS.p95Rise),
  },
];

/** 检索门禁：只比较生产链路用的那个模式。 */
export function compareRetrieval(
  baseline: RetrievalMetricSnapshot | undefined,
  current: RetrievalMetricSnapshot | undefined,
  mode: string,
): GateViolation[] {
  if (!baseline || !current) return [];
  const violations: GateViolation[] = [];
  for (const { key, check } of RETRIEVAL_CHECKS) {
    const hit = check(`retrieval.${mode}.${String(key)}`, baseline[key], current[key]);
    if (hit) violations.push(hit);
  }
  return violations;
}

/** 生成层里「越高越好」的指标；方向相反的单独处理。 */
const AGENT_DROP_METRICS = ['groundedness', 'citation_support', 'false_hit'];

/** judge 失败要单列：失败率高说明分数本身不可信，比指标掉一点更严重。 */
const AGENT_GRADER_METRICS = ['groundedness', 'completeness', 'refusal_quality'];

function failureRate(snapshot: AgentMetricSnapshot | undefined): number | null {
  if (!snapshot) return null;
  const attempts = snapshot.n + snapshot.failed;
  if (!attempts) return null;
  return snapshot.failed / attempts;
}

export function compareAgent(
  baseline: Record<string, AgentMetricSnapshot> | undefined,
  current: Record<string, AgentMetricSnapshot> | undefined,
): GateViolation[] {
  if (!baseline || !current) return [];
  const violations: GateViolation[] = [];

  for (const metric of AGENT_DROP_METRICS) {
    const hit = checkDrop(
      'agent',
      `agent.${metric}`,
      baseline[metric]?.mean,
      current[metric]?.mean,
      GATE_THRESHOLDS.agentDrop,
    );
    if (hit) violations.push(hit);
  }

  for (const metric of AGENT_GRADER_METRICS) {
    const hit = checkRise(
      'agent',
      `agent.${metric}.judge_failure_rate`,
      failureRate(baseline[metric]),
      failureRate(current[metric]),
      GATE_THRESHOLDS.graderFailureRise,
    );
    if (hit) violations.push(hit);
  }

  return violations;
}
