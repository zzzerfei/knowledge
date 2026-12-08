---
title: Agent 线上监控与可观测性
category: llm
tags: 可观测性,Tracing,指标,告警
summary: 用轨迹追踪和指标看住线上 Agent 的行为漂移。
---

# Agent 线上监控与可观测性

## 一、它解决什么问题

Agent 上线后最怕"悄悄变差"。模型供应商升级了版本、某个工具接口改字段、用户提问分布漂移，都可能让成功率下降而不触发任何 5xx。传统 APM 只看延迟和错误率，看不见"调用对了但答案是错的"。

可观测性要回答三个问题：这次请求发生了什么（轨迹）、整体趋势如何（指标）、失败样本长什么样（日志与回放）。

## 二、机制拆解

轨迹追踪用 span 组织：一次用户请求是 root span，每次模型调用、工具调用、检索都是子 span，带 model、token 数、耗时、输入摘要、输出摘要。遵循 OpenTelemetry 语义约定，trace_id 贯穿全链路，跨服务调用时透传。

关键指标分四组。质量：任务成功率、拒答率、用户追问率、点赞/点踩。成本：每任务 token、每任务工具调用次数。性能：P50/P95 延迟、首 token 延迟。稳定性：工具错误率、重试率、熔断次数、降级触发数。

告警不要只看绝对值，要看同比与环比。成功率从 92% 掉到 88% 可能只是流量结构变化，但一周内持续下滑 5 个点就是真问题。对无答案率、越权拦截次数这类安全指标设绝对阈值。

采样策略：全量存指标，轨迹按 10%–20% 采样加全量存失败样本。失败样本是调优的主要素材，不能省。

## 三、工程取舍

| 方案 | 成本 | 定位能力 | 适用 |
|---|---|---|---|
| 只打日志 | 低 | 差 | 原型 |
| APM + 自定义指标 | 中 | 中 | 通用 |
| 全链路 tracing | 高 | 强 | 生产推荐 |
| tracing + 回放 | 最高 | 最强 | 复杂 Agent |

```python
with tracer.start_as_current_span("agent.step") as span:
    span.set_attribute("agent.tool", action.name)
    span.set_attribute("llm.tokens.input", usage.prompt_tokens)
    span.set_attribute("llm.tokens.output", usage.completion_tokens)
    result = tools.run(action)
    span.set_attribute("tool.ok", result.ok)
```

敏感字段（手机号、密钥）在写入前脱敏，trace 系统往往权限更宽。

## 四、失败信号与验证

- 成功率平稳但追问率上升，说明答案"看起来对但不好用"。
- 单任务 token 中位数缓慢上涨，通常是上下文或历史压缩失效。
- 某工具错误率突增，优先检查上游接口变更而非模型。
- 轨迹采样里出现长尾步数（>20 步），需要单独分析是否死循环。
- 定期用历史 trace 回放做回归，验证模型升级没有引入行为漂移。
