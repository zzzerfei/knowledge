---
title: Agent Runtime 与状态机设计
category: llm
tags: Runtime,状态机,检查点,编排
summary: 用显式状态与检查点让 Agent 可恢复、可中断、可审计。
---

# Agent Runtime 与状态机设计

## 一、它解决什么问题

用 while 循环加 if-else 写 Agent，原型阶段很快，上线后寸步难行：进程重启任务就丢、无法在中途插入审批、多个分支的状态散落在局部变量里、出了事故无法回答"它当时为什么这么走"。

Runtime 的本质是把"隐式控制流"变成"显式状态机"：每个节点是一个纯函数式的步骤，状态集中存放，转移条件可枚举，每次转移可持久化。这样才谈得上恢复、中断、回放。

## 二、机制拆解

状态设计要包含：messages（对话与工具结果）、scratchpad（中间产物）、step_count、status（running / waiting / done / failed）、以及业务槽位。状态必须可序列化，不能塞数据库连接或函数对象。

图结构由节点和条件边组成。节点负责一件事（调模型、执行工具、校验），边根据状态决定下一个节点。循环通过条件边回到规划节点实现，但要有 step_count 上限。

检查点在每个节点执行后落库：`(thread_id, checkpoint_id, state)`。恢复时从最近检查点加载，而不是从头重跑。这让长任务可以跨进程、跨机器迁移。

幂等性由节点保证：工具节点用 step_no 作为幂等键，重复执行不产生重复副作用。节点内部抛出的异常应转为状态字段，由边决定重试、跳过还是失败，而不是直接冒泡终止。

## 三、工程取舍

| 设计 | 可恢复 | 可调试 | 复杂度 | 适用 |
|---|---|---|---|---|
| while 循环 | 否 | 差 | 低 | 原型 |
| 状态机（内存） | 否 | 好 | 中 | 单进程 |
| 状态机 + 检查点 | 是 | 好 | 中高 | 生产 |
| 持久化工作流引擎 | 是 | 好 | 高 | 长任务、多租户 |

```python
class State(TypedDict):
    messages: list
    step_count: int
    status: str

def route(s: State) -> str:
    if s["status"] in ("done", "failed"):
        return END
    if s["step_count"] >= 12:
        return "escalate"
    return "plan" if needs_plan(s) else "act"
```

## 四、失败信号与验证

- 服务重启后大量任务消失，说明检查点没落库或只在结束时写。
- 同一 thread 被并发恢复两次，产生重复工具调用，需要加锁或版本号。
- 状态对象越来越大（塞入全量文档），序列化与传输成本失控。
- 为每个节点写单测，输入固定状态断言输出状态，而不是只测整链。
- 用故障注入在节点间 kill 进程，验证恢复后步数与副作用都正确。
