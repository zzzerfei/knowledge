---
title: 多智能体协作与消息总线
category: llm
tags: 多智能体,消息总线,编排,协作
summary: 角色分工、消息传递与死锁规避的工程要点。
---

# 多智能体协作与消息总线

## 一、它解决什么问题

单 Agent 承担所有角色时，prompt 会变成"既要严谨审计、又要发散创意"的矛盾体，效果互相拉扯。多智能体把角色拆开：规划者、执行者、评审者各用独立 prompt 与工具集，通过消息协作。它也能让不同团队维护各自的专家，而不必合并进一个巨型 prompt。

但多智能体不是免费的午餐。每多一个 Agent 就多一轮模型调用、多一份上下文同步成本，且引入了分布式系统才有的问题：消息丢失、循环等待、责任不清。

## 二、机制拆解

主流拓扑有三种。Orchestrator-Worker：一个编排者分派任务、汇总结果，控制流集中，最易调试。Peer-to-Peer：Agent 之间直接对话，灵活但难以预测。Blackboard：共享一块"黑板"（共享状态），各 Agent 读写自己关心的部分，适合异步协作。

消息总线负责解耦。消息包含 sender、receiver、intent、payload、correlation_id、trace_id。correlation_id 把同一条任务链上的消息串起来，trace_id 用于全链路追踪。消息必须幂等，因为投递语义通常是 at-least-once。

死锁常见于两个 Agent 互相等待对方结果。防护手段是设置会话轮数上限（如 6 轮）和超时，超时后由编排者强制裁决，而不是继续对话。

## 三、工程取舍

| 拓扑 | 可调试性 | 灵活性 | 成本 | 适用 |
|---|---|---|---|---|
| Orchestrator-Worker | 高 | 中 | 中 | 生产默认 |
| Peer-to-Peer | 低 | 高 | 高 | 研究、开放任务 |
| Blackboard | 中 | 高 | 中 | 异步长任务 |
| 单 Agent 多角色 | 最高 | 低 | 低 | 简单流程 |

```python
msg = {
    "correlation_id": task.id,
    "sender": "planner",
    "receiver": "researcher",
    "intent": "collect_evidence",
    "payload": {"question": q, "max_sources": 5},
    "deadline_ms": 30000,
}
bus.publish("agent.research", msg)
```

## 四、失败信号与验证

- 同一任务的消息数远超预期，通常是两个 Agent 在互相确认。
- 结果里出现互相矛盾的结论且无人裁决，说明缺少最终仲裁角色。
- 用 trace_id 串起来的链路出现断点，检查消息是否被消费后未确认。
- 多 Agent 相比单 Agent 成功率提升低于 5 个点，不值得增加复杂度。
- 为"Worker 超时"构造用例，验证编排者能降级而不是整体挂起。
