import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Button,
  Card,
  Popconfirm,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  message,
} from "antd";
import {
  ApartmentOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { observabilityApi } from "../../api";
import { ApiError } from "../../api/client";
import type {
  AiTrendItem,
  ObservabilityAliasState,
  ObservabilityGap,
  ObservabilityOverview,
  ObservabilityQuality,
  ObservabilityTask,
  ObservabilityTrace,
} from "../../types";
import { formatTime } from "../../utils";

const STAGE_LABEL: Record<string, string> = {
  rag: "RAG 分块向量",
  search: "检索索引",
  kg: "图谱抽取",
};

const INTENT_LABEL: Record<string, string> = {
  chitchat: "闲聊",
  profile: "个人信息",
  kb: "知识库",
  web: "联网",
  kb_then_web: "知识库+联网",
};

const SCENE_LABEL: Record<string, string> = {
  chat: "对话生成",
  intent: "意图识别",
  grade: "切题评估",
  rewrite: "检索改写",
  kg_extract: "图谱抽取",
  embedding: "文本向量化",
};

/** 自建 span 名 → 页面文案；重复出现时按轮次分组 */
const TRACE_STAGE_LABEL: Record<string, string> = {
  embed: "query 向量化",
  bm25: "关键词召回",
  knn: "向量召回",
  rrf: "RRF 融合",
  rerank: "rerank 精排",
};

/** 每次 embed 视为新一轮检索，方便看出「改写后又查了一次」 */
function traceRows(spans: ObservabilityTrace["spans"]) {
  let round = 0;
  return spans.map((span) => {
    if (span.name === "embed") round += 1;
    const retrieval = Boolean(TRACE_STAGE_LABEL[span.name]);
    return { ...span, round: retrieval ? round : null };
  });
}

const NEEDS_ACTION_LABEL: Record<string, string> = {
  none: "不需要处理",
  optional: "可选优化",
  required: "需要处理",
};

const DIAGNOSIS_LABEL: Record<string, string> = {
  good: "质量正常",
  warn: "建议优化",
  bad: "需要处理",
};

const DIAGNOSIS_COLOR: Record<string, string> = {
  good: "green",
  warn: "orange",
  bad: "red",
};

/** 无命中原因的三种类型：两路空召回 / 召回了但不切题 / 直接拒答 */
const GAP_KIND_LABEL: Record<ObservabilityGap["kind"], string> = {
  empty: "0 命中",
  mismatch: "不切题",
  refused: "拒答",
};

const GAP_KIND_COLOR: Record<ObservabilityGap["kind"], string> = {
  empty: "red",
  mismatch: "orange",
  refused: "gold",
};

/** 结论级别 → 圆点颜色，和 antd 的语义色保持一致 */
const VERDICT_COLOR: Record<string, string> = {
  ok: "#16a34a",
  warn: "#d97706",
  bad: "#dc2626",
};

function VerdictList(props: {
  items: Array<{ level: string; title: string; detail: string }>;
}) {
  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      {props.items.map((item, index) => (
        <div
          key={`${item.title}-${index}`}
          style={{ display: "flex", gap: 10 }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              marginTop: 6,
              flexShrink: 0,
              background: VERDICT_COLOR[item.level] ?? "var(--kh-sub)",
            }}
          />
          <div>
            <div style={{ fontSize: 13, fontWeight: 500 }}>{item.title}</div>
            <div style={{ fontSize: 12, color: "var(--kh-sub)", marginTop: 2 }}>
              {item.detail}
            </div>
          </div>
        </div>
      ))}
    </Space>
  );
}

function StatCard(props: {
  icon: ReactNode;
  label: string;
  value: string;
  foot: string;
}) {
  return (
    <div className="kh-stat-card">
      <div className="kh-stat-icon">{props.icon}</div>
      <div>
        <div className="kh-stat-label">{props.label}</div>
        <div className="kh-stat-value">{props.value}</div>
        <div className="kh-stat-foot">{props.foot}</div>
      </div>
    </div>
  );
}

/** 质量指标：数值在上、口径在下，和 StatCard 区分开，避免抢主视觉 */
function Metric(props: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.2 }}>
        {props.value}
      </div>
      <div style={{ fontSize: 12, color: "var(--kh-sub)", marginTop: 2 }}>
        {props.label}
      </div>
    </div>
  );
}

function pct(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

/** 别名当前指向 / 可回滚版本；legacy 时提示先迁移，不展示回滚 */
function AliasLine(props: {
  label: string;
  state: ObservabilityAliasState | null;
  testId: string;
}) {
  const state = props.state;
  if (!state) return null;
  return (
    <span data-testid={props.testId}>
      {props.label}：
      {state.legacyConcrete ? (
        <Tag color="orange">旧索引待迁移 {state.currentIndex}</Tag>
      ) : (
        <Tag color="blue">{state.currentIndex ?? "—"}</Tag>
      )}
      {state.previousIndex ? (
        <span style={{ color: "var(--kh-sub)", fontSize: 12, marginLeft: 8 }}>
          可回滚至 {state.previousIndex}
        </span>
      ) : null}
    </span>
  );
}

export default function ObservabilityPage() {
  const [params] = useSearchParams();
  const requestedTrace = params.get("trace");
  const [data, setData] = useState<ObservabilityOverview>();
  const [trend, setTrend] = useState<AiTrendItem[]>([]);
  const [trace, setTrace] = useState<ObservabilityTrace | null>(null);
  const [latestTrace, setLatestTrace] = useState<ObservabilityTrace | null>(
    null,
  );
  const [quality, setQuality] = useState<ObservabilityQuality | null>(null);
  const [gaps, setGaps] = useState<ObservabilityGap[]>([]);
  const [loading, setLoading] = useState(false);
  const [rebuilding, setRebuilding] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [overview, aiTrend, lastTrace, qualityData, gapRows] =
        await Promise.all([
          observabilityApi.overview(),
          observabilityApi.aiTrend(7),
          observabilityApi.lastTrace(),
          observabilityApi.quality(7),
          observabilityApi.gaps(7),
        ]);
      setData(overview);
      setTrend(aiTrend);
      setLatestTrace(lastTrace);
      setQuality(qualityData);
      setGaps(gapRows);
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  /** 从无命中清单点开某一条，直接看那一轮的完整链路 */
  async function openTrace(traceId: string | null) {
    if (!traceId) return;
    setLoading(true);
    try {
      const detail = await observabilityApi.trace(traceId);
      if (!detail) {
        message.warning("该轮链路明细已过期");
        return;
      }
      setTrace(detail);
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (requestedTrace) {
      void openTrace(requestedTrace);
      return;
    }
    if (latestTrace) setTrace(latestTrace);
    // openTrace 只依赖 traceId，不需要进依赖数组
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedTrace, latestTrace]);

  async function rollbackAliases() {
    setRollingBack(true);
    try {
      const result = await observabilityApi.rollbackAliases("both");
      const failed = Object.entries(result).filter(([, item]) => !item.ok);
      if (failed.length) {
        message.error(
          `回滚失败：${failed
            .map(([key, item]) => `${key} ${item.error ?? ""}`)
            .join("；")}`,
        );
      } else {
        message.success("已回滚到上一版本");
      }
      await load();
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : "回滚失败");
    } finally {
      setRollingBack(false);
    }
  }

  async function rebuild(
    documentIds: string[],
    stage: "rag" | "search" | "kg" | "all",
  ) {
    if (!documentIds.length) return;
    setRebuilding(true);
    try {
      const res = await observabilityApi.reindex(documentIds, stage);
      message.success(
        `已触发 ${res.triggered} 篇文档的重建，稍后刷新可看到结果`,
      );
    } catch (error) {
      message.error(error instanceof ApiError ? error.message : "重建失败");
    } finally {
      setRebuilding(false);
    }
  }

  if (!data) {
    return (
      <div className="kh-page">
        <Spin spinning={loading}>
          <div style={{ height: 320 }} />
        </Spin>
      </div>
    );
  }

  const services = [
    { name: "PostgreSQL", ok: data.services.postgres },
    { name: "Elasticsearch", ok: data.services.elasticsearch },
    { name: "Neo4j", ok: data.services.neo4j },
    { name: "RabbitMQ", ok: data.services.rabbitmq },
  ];

  // 条形图按本次链路里最慢的一段做满格；整轮耗时不参与，否则各段都被压成细线
  const traceMax = Math.max(
    ...(trace?.spans ?? [])
      .filter((item) => item.name !== "chat.turn")
      .map((item) => item.latencyMs),
    1,
  );

  return (
    <div className="kh-page">
      <div className="kh-page-head">
        <div>
          <div className="kh-page-title">系统状态</div>
          <div className="kh-page-desc">
            业务运行可见性：索引覆盖、管线成败、模型用量。只读视图，写操作仅「重建索引」。
          </div>
        </div>
        <div className="kh-page-actions">
          <span style={{ color: "var(--kh-sub)", fontSize: 12 }}>
            更新于 {formatTime(data.generatedAt)}
          </span>
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => void load()}
          >
            刷新
          </Button>
        </div>
      </div>

      <div className="kh-stat-grid" style={{ marginBottom: 18 }}>
        <StatCard
          icon={<FileTextOutlined />}
          label="文档"
          value={String(data.documents.total)}
          foot={`已发布 ${data.documents.published}`}
        />
        <StatCard
          icon={<DatabaseOutlined />}
          label="向量块"
          value={data.index.chunks === null ? "—" : String(data.index.chunks)}
          foot={`覆盖 ${data.index.chunkDocuments ?? "—"} 篇文档`}
        />
        <StatCard
          icon={<ApartmentOutlined />}
          label="图谱节点"
          value={data.graph.nodes === null ? "—" : String(data.graph.nodes)}
          foot={`关系 ${data.graph.relationships ?? "—"}`}
        />
        <StatCard
          icon={<ThunderboltOutlined />}
          label="今日 AI 调用"
          value={String(data.ai.today.calls)}
          foot={`token ${data.ai.today.tokens ?? 0}`}
        />
      </div>

      <div className="kh-section-title">诊断结论</div>
      <Card size="small" style={{ marginBottom: 18 }}>
        <VerdictList items={data.verdicts} />
        {data.index.consistency.missing.length ? (
          <div style={{ marginTop: 14 }}>
            <div
              style={{ fontSize: 12, color: "var(--kh-sub)", marginBottom: 6 }}
            >
              漏索引文档：
              {data.index.consistency.missing.slice(0, 5).join("、")}
              {data.index.consistency.missing.length > 5 ? " …" : ""}
            </div>
            <Button
              size="small"
              loading={rebuilding}
              onClick={() =>
                void rebuild(data.index.consistency.missing, "all")
              }
            >
              重建缺失文档（全阶段）
            </Button>
          </div>
        ) : null}
      </Card>

      <Card size="small" style={{ marginBottom: 18 }}>
        <Space size={[18, 8]} wrap>
          {services.map((item) => (
            <span key={item.name}>
              <Tag color={item.ok ? "green" : "red"}>
                {item.ok ? "正常" : "不可用"}
              </Tag>
              {item.name}
            </span>
          ))}
        </Space>
        <div style={{ marginTop: 12 }}>
          <Space size={[24, 8]} wrap>
            <AliasLine
              label="RAG 索引"
              state={data.index.aliases.chunk}
              testId="alias-chunk"
            />
            <AliasLine
              label="搜索索引"
              state={data.index.aliases.document}
              testId="alias-document"
            />
            {data.index.aliases.chunk?.previousIndex ||
            data.index.aliases.document?.previousIndex ? (
              <Popconfirm
                title="确认回滚到上一版本？"
                description="回滚后新版本索引不再对外服务，请确认已定位问题。"
                onConfirm={() => void rollbackAliases()}
              >
                <Button size="small" danger loading={rollingBack}>
                  回滚别名
                </Button>
              </Popconfirm>
            ) : null}
          </Space>
        </div>
      </Card>

      <div className="kh-section-title">问答质量（近 7 天）</div>
      <Card size="small" style={{ marginBottom: 18 }}>
        {quality ? (
          <>
            <Space size={[32, 12]} wrap style={{ marginBottom: 16 }}>
              <Metric label="回答数" value={String(quality.turns)} />
              <Metric label="检索命中率" value={pct(quality.hitRate)} />
              <Metric
                label="上下文降级率"
                value={pct(quality.context?.degradedRate)}
              />
              <Metric
                label="平均上下文 token"
                value={String(quality.context?.avgTokens ?? 0)}
              />
              <Metric
                label="检索缓存命中率"
                value={pct(quality.retrievalCache?.hitRate)}
              />
              <Metric
                label="单轮压缩节省 token"
                value={String(quality.compression?.avgSavedTokens ?? 0)}
              />
              <Metric label="拒答率" value={pct(quality.refusalRate)} />
              <Metric label="改写触发率" value={pct(quality.rewriteRate)} />
              <Metric
                label="引用异常率"
                value={pct(quality.invalidCitationRate)}
              />
              <Metric label="点踩率" value={pct(quality.downRate)} />
              <Metric
                label="点赞 / 点踩"
                value={`${quality.feedback?.up ?? 0} / ${
                  quality.feedback?.down ?? 0
                }`}
              />
              <Metric label="平均引用" value={String(quality.avgCitations)} />
              <Metric
                label="单次调用 token"
                value={String(quality.avgTokens)}
              />
              <Metric
                label="P95 延迟"
                value={
                  quality.p95LatencyMs === null
                    ? "—"
                    : `${quality.p95LatencyMs} ms`
                }
              />
            </Space>
            <div className="kh-stat-foot" style={{ marginBottom: 12 }}>
              口径：命中率、拒答率、改写率、引用异常率、点踩率、上下文降级率、压缩节省
              token 按轮统计；token
              与延迟按单次模型调用统计；缓存命中率为今日实时值
            </div>
            <VerdictList items={quality.verdicts} />
          </>
        ) : (
          <span style={{ color: "var(--kh-sub)" }}>暂无可聚合的问答数据</span>
        )}
      </Card>

      <div className="kh-section-title">无命中清单（近 7 天）</div>
      <Table<ObservabilityGap>
        rowKey="question"
        size="small"
        pagination={false}
        style={{ marginBottom: 18 }}
        dataSource={gaps}
        locale={{
          emptyText: "近 7 天没有检索不切题的提问",
        }}
        columns={[
          { title: "问题", dataIndex: "question", ellipsis: true },
          {
            title: "类型",
            dataIndex: "kind",
            width: 100,
            render: (kind: ObservabilityGap["kind"]) => (
              <Tag color={GAP_KIND_COLOR[kind]}>{GAP_KIND_LABEL[kind]}</Tag>
            ),
          },
          { title: "出现次数", dataIndex: "count", width: 100 },
          {
            title: "命中",
            dataIndex: "maxRetrieved",
            width: 90,
            render: (value: number) => `${value} 条`,
          },
          {
            title: "建议",
            dataIndex: "suggestion",
            ellipsis: true,
            render: (value: string) => (
              <Tooltip title={value}>
                <span style={{ fontSize: 12, color: "var(--kh-sub)" }}>
                  {value}
                </span>
              </Tooltip>
            ),
          },
          {
            title: "最近一次",
            dataIndex: "lastAt",
            width: 170,
            render: formatTime,
          },
          {
            title: "链路",
            dataIndex: "lastTraceId",
            width: 80,
            render: (traceId: string | null) =>
              traceId ? (
                <a onClick={() => void openTrace(traceId)}>查看</a>
              ) : (
                "-"
              ),
          },
        ]}
      />

      <div className="kh-section-title">最近点踩（近 7 天）</div>
      <Table
        rowKey={(row) => `${row.question}-${row.createdAt}`}
        size="small"
        pagination={false}
        style={{ marginBottom: 18 }}
        dataSource={quality?.recentNegative ?? []}
        locale={{ emptyText: "近 7 天没有点踩记录" }}
        columns={[
          { title: "问题", dataIndex: "question", ellipsis: true },
          {
            title: "原因",
            dataIndex: "reason",
            width: 130,
            render: (reason: string | null) =>
              reason ? <Tag color="red">{reason}</Tag> : "—",
          },
          {
            title: "时间",
            dataIndex: "createdAt",
            width: 170,
            render: formatTime,
          },
        ]}
      />

      <div className="kh-section-title">索引管线</div>
      <Table
        rowKey="queue"
        size="small"
        pagination={false}
        style={{ marginBottom: 18 }}
        dataSource={data.queues}
        columns={[
          { title: "队列", dataIndex: "queue" },
          { title: "待消费", dataIndex: "ready", width: 100 },
          {
            title: "处理中",
            dataIndex: "unacked",
            width: 100,
            render: (value: number, row) =>
              row.source === "management" ? value : "—",
          },
          { title: "消费者", dataIndex: "consumers", width: 100 },
        ]}
        locale={{ emptyText: "RabbitMQ 不可用或未启用" }}
      />
      {data.queueSource === "channel" ? (
        <div
          className="kh-stat-foot"
          style={{ marginTop: -10, marginBottom: 18 }}
        >
          队列数据来自 AMQP checkQueue，不区分处理中消息
        </div>
      ) : null}

      <div className="kh-section-title">管线任务（近 24 小时）</div>
      <Space style={{ marginBottom: 12 }} size={16}>
        <span>成功 {data.tasks.last24h.success}</span>
        <span
          style={{ color: data.tasks.last24h.failed ? "#dc2626" : undefined }}
        >
          失败 {data.tasks.last24h.failed}
        </span>
        <span style={{ color: "var(--kh-sub)", fontSize: 12 }}>
          失败任务会记录错误原因，可直接重建
        </span>
      </Space>
      <Table<ObservabilityTask>
        rowKey="id"
        size="small"
        pagination={false}
        style={{ marginBottom: 18 }}
        dataSource={data.tasks.failedRecent}
        locale={{ emptyText: "近 24 小时没有失败任务" }}
        columns={[
          {
            title: "文档",
            render: (_, row) => row.title || row.documentId || "-",
            ellipsis: true,
          },
          {
            title: "阶段",
            dataIndex: "stage",
            width: 130,
            render: (stage: string) => STAGE_LABEL[stage] ?? stage,
          },
          {
            title: "错误",
            dataIndex: "error",
            ellipsis: true,
            render: (error?: string | null) => (
              <Tooltip title={error}>
                <span style={{ color: "#dc2626" }}>{error || "-"}</span>
              </Tooltip>
            ),
          },
          {
            title: "耗时",
            dataIndex: "latencyMs",
            width: 90,
            render: (value: number) => `${value} ms`,
          },
          {
            title: "时间",
            dataIndex: "createdAt",
            width: 170,
            render: formatTime,
          },
          {
            title: "操作",
            width: 90,
            render: (_, row) =>
              row.documentId ? (
                <a
                  onClick={() =>
                    void rebuild(
                      [row.documentId as string],
                      (row.stage as "rag" | "search" | "kg") ?? "all",
                    )
                  }
                >
                  重建
                </a>
              ) : (
                "-"
              ),
          },
        ]}
      />

      <div className="kh-section-title">
        单轮问答明细
        {trace && latestTrace && trace.traceId !== latestTrace.traceId ? (
          <a
            style={{ marginLeft: 12, fontSize: 12, fontWeight: 400 }}
            onClick={() => setTrace(latestTrace)}
          >
            回到最近一次
          </a>
        ) : null}
      </div>
      {trace ? (
        <Card size="small" style={{ marginBottom: 18 }}>
          <div className="kh-stat-foot" style={{ marginBottom: 10 }}>
            trace {trace.traceId.slice(0, 8)} ·{" "}
            {trace.endedAt ? formatTime(trace.endedAt) : "—"} · 整轮{" "}
            {trace.totalMs ?? "—"} ms
            {trace.prepMs !== null ? ` · 前置 ${trace.prepMs} ms` : ""}
          </div>
          {trace.question ? (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, color: "var(--kh-sub)" }}>问题</div>
              <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                {trace.question}
              </div>
              {trace.answer ? (
                <>
                  <div
                    style={{
                      fontSize: 12,
                      color: "var(--kh-sub)",
                      marginTop: 8,
                    }}
                  >
                    回答
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      lineHeight: 1.7,
                      display: "-webkit-box",
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: "vertical",
                      overflow: "hidden",
                    }}
                  >
                    {trace.answer}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
          {trace.meta ? (
            <Space size={[8, 6]} wrap style={{ marginBottom: 10 }}>
              <Tag>
                {trace.meta.intent
                  ? (INTENT_LABEL[trace.meta.intent] ?? trace.meta.intent)
                  : "—"}
              </Tag>
              <Tag
                color={
                  trace.meta.gradeOk
                    ? "green"
                    : trace.meta.refused
                      ? "orange"
                      : "red"
                }
              >
                {trace.meta.gradeOk
                  ? `切题 · 命中 ${trace.meta.retrieved}`
                  : trace.meta.refused
                    ? "拒答"
                    : `未切题 · 命中 ${trace.meta.retrieved}`}
              </Tag>
              {trace.meta.rewriteCount ? (
                <Tag color="orange">改写 {trace.meta.rewriteCount} 次</Tag>
              ) : null}
              {trace.meta.invalidCitations ? (
                <Tag color="red">越界引用 {trace.meta.invalidCitations} 处</Tag>
              ) : null}
              {trace.meta.graphUsed ? <Tag color="blue">图谱</Tag> : null}
              {trace.meta.webUsed ? <Tag color="cyan">联网</Tag> : null}
              <Tag>{`引用 ${trace.meta.citations} 处`}</Tag>
            </Space>
          ) : null}
          {trace.meta?.hitTitles.length ? (
            <div className="kh-stat-foot" style={{ marginBottom: 10 }}>
              命中：{trace.meta.hitTitles.slice(0, 4).join("、")}
              {trace.meta.hitTitles.length > 4 ? " …" : ""}
            </div>
          ) : null}
          {trace.diagnosis ? (
            <div className={`kh-diagnosis ${trace.diagnosis.level}`}>
              <div className="kh-diagnosis-head">
                <Tag color={DIAGNOSIS_COLOR[trace.diagnosis.level]}>
                  {DIAGNOSIS_LABEL[trace.diagnosis.level]}
                </Tag>
                <span className="kh-diagnosis-summary">
                  {trace.diagnosis.summary}
                </span>
                {trace.feedback?.rating === -1 ? (
                  <Tag color="red">
                    用户点踩 · {trace.feedback.reason || "未填原因"}
                  </Tag>
                ) : null}
              </div>
              {trace.diagnosis.issues.length ? (
                <>
                  <div className="kh-diagnosis-label">问题</div>
                  <ul className="kh-diagnosis-list">
                    {trace.diagnosis.issues.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              {trace.diagnosis.actions.length ? (
                <>
                  <div className="kh-diagnosis-label">建议</div>
                  <ul className="kh-diagnosis-list">
                    {trace.diagnosis.actions.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </>
              ) : null}
              <div className="kh-diagnosis-foot">
                是否需要优化：
                {NEEDS_ACTION_LABEL[trace.diagnosis.needsAction]}
              </div>
            </div>
          ) : null}
          {trace.meta?.retrieves?.length ? (
            <div className="kh-retrieves">
              <div className="kh-diagnosis-label">检索历程</div>
              {trace.meta.retrieves.map((step, index) => (
                <div key={`${step.query}-${index}`} className="kh-retrieve-row">
                  <span className="kh-retrieve-index">{index + 1}</span>
                  <span className="kh-retrieve-query" title={step.query}>
                    {step.query}
                  </span>
                  {step.retried ? <Tag color="orange">改写后</Tag> : null}
                  <Tag color={step.gradeOk ? "green" : "red"}>
                    {step.gradeOk ? "切题" : "不切题"}
                  </Tag>
                  <span className="kh-retrieve-meta">命中 {step.hits} 条</span>
                </div>
              ))}
            </div>
          ) : null}
          {traceRows(trace.spans).map((row, index) => (
            <div
              key={`${row.name}-${index}`}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  width: 128,
                  flexShrink: 0,
                  fontSize: 12,
                  color: "var(--kh-sub)",
                }}
              >
                {row.round
                  ? `第 ${row.round} 轮 · ${TRACE_STAGE_LABEL[row.name] ?? row.name}`
                  : (TRACE_STAGE_LABEL[row.name] ?? row.name)}
              </span>
              <div
                style={{
                  flex: "1 1 80px",
                  minWidth: 60,
                  height: 14,
                  background: "var(--kh-line-soft)",
                  borderRadius: 7,
                  overflow: "hidden",
                }}
              >
                <div
                  style={{
                    width: `${Math.max(
                      (row.latencyMs / (traceMax || 1)) * 100,
                      2,
                    )}%`,
                    height: "100%",
                    borderRadius: 7,
                    background:
                      row.ok === false ? "#dc2626" : "var(--kh-primary)",
                  }}
                />
              </div>
              <span
                style={{
                  width: 68,
                  flexShrink: 0,
                  textAlign: "right",
                  fontSize: 12,
                }}
              >
                {row.latencyMs} ms
              </span>
              <span
                style={{
                  flex: "0 1 120px",
                  minWidth: 0,
                  fontSize: 12,
                  color: "var(--kh-sub)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {row.detail ?? ""}
              </span>
            </div>
          ))}
          {trace.verdicts.length ? (
            <div
              style={{
                marginTop: 14,
                borderTop: "1px solid var(--kh-line)",
                paddingTop: 12,
              }}
            >
              <VerdictList items={trace.verdicts} />
            </div>
          ) : null}
          {trace.calls.length ? (
            <div className="kh-stat-foot" style={{ marginTop: 6 }}>
              模型调用：
              {trace.calls
                .map(
                  (call) =>
                    `${SCENE_LABEL[call.scene] ?? call.scene} ${call.latencyMs}ms（${call.promptTokens}+${call.completionTokens} token）`,
                )
                .join(" · ")}
            </div>
          ) : null}
        </Card>
      ) : (
        <Card size="small" style={{ marginBottom: 18 }}>
          <span style={{ color: "var(--kh-sub)" }}>
            还没有问答记录，去问答页提一个问题后刷新
          </span>
        </Card>
      )}

      <div className="kh-section-title">AI 用量</div>
      <Space size={24} style={{ marginBottom: 12 }} wrap>
        <span>今日调用 {data.ai.today.calls}</span>
        <span>今日 token {data.ai.today.tokens ?? 0}</span>
        <span>平均延迟 {data.ai.today.avgLatencyMs ?? 0} ms</span>
        <span style={{ color: "var(--kh-sub)", fontSize: 12 }}>
          只记录计数与耗时，不存 prompt 与正文
        </span>
      </Space>
      <Table
        rowKey="scene"
        size="small"
        pagination={false}
        style={{ marginBottom: 18 }}
        dataSource={data.ai.scenes}
        locale={{ emptyText: "今天还没有 AI 调用记录" }}
        columns={[
          {
            title: "场景",
            dataIndex: "scene",
            render: (scene: string) => SCENE_LABEL[scene] ?? scene,
          },
          { title: "调用", dataIndex: "calls", width: 100 },
          { title: "token", dataIndex: "tokens", width: 120 },
          {
            title: "平均延迟",
            dataIndex: "avgLatencyMs",
            width: 120,
            render: (value: number) => `${value} ms`,
          },
        ]}
      />

      <div className="kh-section-title">近 7 天调用趋势</div>
      <Table
        rowKey="day"
        size="small"
        pagination={false}
        dataSource={trend}
        locale={{ emptyText: "暂无趋势数据" }}
        columns={[
          { title: "日期", dataIndex: "day", width: 100 },
          { title: "调用", dataIndex: "calls", width: 100 },
          { title: "token", dataIndex: "tokens", width: 120 },
          {
            title: "失败",
            dataIndex: "failed",
            width: 90,
            render: (value: number) =>
              value ? <span style={{ color: "#dc2626" }}>{value}</span> : 0,
          },
          {
            title: "平均延迟",
            dataIndex: "avgLatencyMs",
            width: 120,
            render: (value: number) => `${value} ms`,
          },
        ]}
      />
    </div>
  );
}
