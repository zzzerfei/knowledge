---
title: 链路追踪与评测闭环
category: agent
tags: 可观测性, 链路追踪, 离线评测, 回归门禁
summary: 用 trace 串起全链路，把线上问题沉淀成评测集。
---

# 链路追踪与评测闭环

## 一、它解决什么问题

Agent 出问题时，用户只会说"它答错了"。你打开日志，看到的是几十条散落的模型请求和工具调用，没有关联 ID，拼不出当时的完整上下文。更麻烦的是"改了一个 prompt，整体是变好还是变坏"这个问题——靠人工抽查十几条样本，根本没有统计意义。

链路追踪解决"单次请求发生了什么"，评测闭环解决"一批请求整体表现如何"。两者必须打通：线上 trace 里失败的样本要能自动沉淀进评测集，离线评测的分数要能反过来标注线上质量。缺了任何一半，团队都会陷入"凭感觉调 prompt"的状态。

## 二、机制拆解

追踪层用 OpenTelemetry 统一埋点，导出到 Jaeger 或 Grafana Tempo。一次请求的 span 树大致是：

```
http.request (gateway)
 └─ agent.run (session_id, tenant_id)
     ├─ llm.call (model, prompt_tokens, completion_tokens, ttft_ms)
     ├─ retrieval.search (top_k, recall_hits, latency_ms)
     ├─ tool.call (tool_name, status, sandbox_ms)
     └─ llm.call (第二次，带工具结果)
```

关键属性统一命名，缺一不可：`trace_id`、`span_id`、`parent_span_id`、`tenant_id`、`session_id`、`message_id`、`model`、`prompt_tokens`、`completion_tokens`、`ttft_ms`、`tool_name`、`tool_status`、`retrieval_doc_ids`。没有 `message_id` 就无法和用户反馈对上，没有 `retrieval_doc_ids` 就无法判断是检索错还是生成错。

采样策略要分层：正常请求头部采样 10%，错误与超时 100% 全采，慢请求用尾部采样（tail sampling）保留超过 P95 的样本。全量存储成本太高，但错误样本一条都不能丢。

评测层维护一个 200 到 500 条的金标准集，覆盖问答、工具调用、多轮、拒答四类。指标包括 `recall@5`、答案忠实度、`pass@1`、工具调用准确率。判分用 LLM-as-judge 加人工抽检校准，judge 与人工的一致率需持续监控，低于 85% 就要重写评分 prompt。

```json
{
  "trace_id": "7f3a...",
  "span": "llm.call",
  "attributes": {
    "model": "gpt-4o-mini",
    "prompt_tokens": 3821,
    "completion_tokens": 412,
    "ttft_ms": 680,
    "cache_hit": true
  }
}
```

## 三、工程取舍

| 指标       | 定义                     | 告警阈值 | 用途     |
| ---------- | ------------------------ | -------- | -------- |
| 端到端 P95 | 请求进入到 `done`        | 8s       | 体验兜底 |
| TTFT P95   | 首 token 时间            | 2s       | 感知速度 |
| 工具失败率 | `tool_status=error` 占比 | 3%       | 依赖健康 |
| 引用准确率 | 答案中引用可溯源比例     | 90%      | 幻觉控制 |
| 评测回归   | 相对基线的 pass 率变化   | 下降 3%  | 发版门禁 |

取舍点在于**评测成本**。全量跑 500 条、每条平均 4k token，一次约 200 万 token，CI 每次提交都跑不现实。常见做法是分层：PR 阶段跑 80 条冒烟集（3 分钟内出结果），合并到主干跑全量，每日定时跑一次并对比历史曲线。另一个取舍是 judge 模型的选择——用同款大模型判分更准但更贵，用小模型便宜但漂移大，折中是用大模型标注一批、蒸馏出规则加小模型。

## 四、失败信号与验证

- **trace 断链**：同一 `trace_id` 下 span 数少于预期，常见于异步任务没传递 context，需在队列消息里显式带上 `traceparent`。
- **采样偏差**：对比采样集与全量集的错误率，偏差超过 2 倍说明采样策略有问题。
- **judge 漂移**：每周用 50 条人工标注复核，一致率跌破 85% 立即停用自动评分。
- **评测集泄漏**：检查评测问题是否出现在训练或提示示例中，泄漏会让分数虚高。
- **回归无声通过**：门禁要跑固定随机种子并输出逐条 diff，否则平均值持平会掩盖局部退化。

闭环的关键动作是：线上错误 trace 一键转成评测用例，补上期望答案，进入下一轮回归。这样每次事故都会变成一条永久防线。
