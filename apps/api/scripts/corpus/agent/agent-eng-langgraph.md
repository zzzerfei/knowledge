---
title: LangGraph 状态图编排与中断恢复
category: agent
tags: 状态图, 编排, 断点恢复, 工作流
summary: 用状态图管理 Agent 流程，靠检查点实现中断恢复。
---

# LangGraph 状态图编排与中断恢复

## 一、它解决什么问题

早期 Agent 大多写成一个大 `while` 循环，靠 if/else 判断下一步该调工具还是该回答。流程一长就不可维护：审批、重试、人工介入、并行分支全部挤在同一个函数里，任何一次改动都可能破坏原有的状态流转。LangGraph 的思路是把 Agent 抽象成一张有向状态图，节点是纯函数，边是显式路由，状态在图里流动，流程因此可读、可测、可回放。

更棘手的是"长事务"场景。比如退款工单 Agent 查到订单后需要人工审批，审批人可能两小时后才点同意，而进程早已重启。如果没有持久化，恢复时只能从头再跑一遍：重复查询订单、重复发送通知，甚至重复扣款。LangGraph 的 checkpoint 机制就是为这类跨请求、跨进程的恢复设计的。

还有一个隐性问题是可观测性。状态图把每一步变成命名节点，天然对应一个 span，排障时能直接看出卡在 `plan` 还是 `tools`，而不是面对一团黑盒循环。

## 二、机制拆解

一个典型的图结构如下：

```
START → plan ─┬─(有 tool_calls)→ tools → reflect → plan
              └─(无 tool_calls)→ answer → END
                         ↑
                   interrupt(审批)
```

关键构件与参数：

- **State**：通常用 `TypedDict` 定义，字段合并依赖 reducer。消息列表用 `add_messages`，普通计数用 `operator.add`，默认是覆盖写，写错 reducer 会静默丢数据。
- **Node**：签名 `state -> partial_state`，只返回增量，不返回全量。
- **Conditional Edge**：路由函数返回下一个节点名，返回 `END` 表示终止。
- **Checkpointer**：以 `thread_id` 为主键落盘，生产环境用 Postgres 或 Redis，单机可用 `MemorySaver`。每次节点执行后写一次快照，粒度是"超级步"。
- **interrupt / resume**：节点内调用 `interrupt(payload)` 抛出中断，状态写入 checkpoint，前端拿到 payload 展示审批 UI；恢复时用 `Command(resume=value)` 携带结果继续。
- **recursion_limit**：默认 25 步，超过直接抛错。业务侧还应自设 `maxSteps`，比如检索类 Agent 限制 8 步，防止死循环烧钱。

```python
graph = StateGraph(AgentState)
graph.add_node("plan", plan_node)
graph.add_node("tools", tool_node)
graph.add_conditional_edges("plan", route, {"tools": "tools", "answer": "answer"})
graph.add_edge("tools", "plan")
app = graph.compile(checkpointer=PostgresSaver(pool), interrupt_before=["tools"])
config = {"configurable": {"thread_id": order_id}, "recursion_limit": 20}
```

`interrupt_before=["tools"]` 表示执行高危工具前暂停，适合"写操作必须人工确认"的策略；只读工具则不必中断。

## 三、工程取舍

| 方案                  | 优点                          | 代价                         | 适用                       |
| --------------------- | ----------------------------- | ---------------------------- | -------------------------- |
| 手写状态机            | 零依赖、可控                  | 恢复、并行、可视化都要自己造 | 步骤少于 5 的固定流程      |
| LangGraph             | checkpoint 开箱即用，图可导出 | 版本升级快，API 有破坏性变更 | 多分支、需人工介入的 Agent |
| Temporal 等工作流引擎 | 重试与持久化极强              | 学习成本高，LLM 流式集成别扭 | 跨系统长事务编排           |

实践中的取舍是：**只把需要恢复的边界做成节点**。如果把每个 LLM 调用都拆成节点，checkpoint 写入次数会随轮次线性增长，Postgres 很快成为瓶颈。常见做法是把"一次 plan + 一次工具批处理"合并为一个超级步，减少落盘频率；同时对 checkpoint 设 TTL（如 7 天），并定期归档已完成线程。

## 四、失败信号与验证

- **恢复后重复副作用**：监控同一 `thread_id` 下工具调用次数，若恢复后 `send_email` 出现两次，说明副作用没有幂等键。验证方式是用 `checkpoint_id` 定点回放，对比调用序列。
- **checkpoint 写入失败**：关注写库错误率与 P95 写入延迟，超过 200ms 要告警，否则会拖慢整条流。
- **状态被覆盖**：给 State 加断言，节点返回的 key 必须在白名单内；上线前用单元测试跑一遍 reducer 合并。
- **中断滞留**：统计 `interrupt` 到 `resume` 的时长 P95，超过 24 小时的任务应自动过期并通知发起人。
- **步数打满**：`recursion_limit` 触发次数是重要指标，突增通常意味着路由条件写错或工具一直返回空结果。

回放时固定 `thread_id` 与初始 state，逐节点对比输出 diff，就能把"偶发失败"变成可复现的用例。
