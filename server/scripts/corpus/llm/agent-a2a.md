---
title: A2A 协议与跨系统协作
category: llm
tags: A2A,Agent Card,协议,跨系统
summary: 让不同厂商的 Agent 互相发现、委派任务并回传产物。
---

# A2A 协议与跨系统协作

## 一、它解决什么问题

企业里每个团队各建 Agent：财务有报销助手，IT 有运维助手，采购有比价助手。用户却希望"一句话把事办完"。让这些 Agent 互相调用，缺的不是 HTTP，而是统一的发现方式、任务语义和产物格式。各家用自定义接口，集成本质上是点对点的 N×N 工作量。

A2A（Agent-to-Agent）协议的目标是把这个矩阵压成 N+N：每个 Agent 只需按一份规范暴露能力，就能被任何遵循规范的调用方使用。

## 二、机制拆解

发现靠 Agent Card，通常暴露在 `/.well-known/agent.json`，包含名称、描述、服务端点、支持的输入输出模态、认证方式与技能列表。调用方先拉 Card，再决定是否委派，避免盲调。

任务生命周期是核心抽象：`submitted → working → input-required → completed / failed / canceled`。`input-required` 让远端 Agent 能中途索要补充信息，这是与普通 RPC 最大的区别。每个任务有 taskId，消息以 Message 和 Artifact 区分——Message 是过程性对话，Artifact 是最终产物（文件、结构化数据）。

传输基于 JSON-RPC 2.0，长任务通过 SSE 推送状态更新，避免轮询。鉴权复用 OAuth2 / mTLS，Card 里声明所需的 scope。跨系统时还要约定 artifact 的 MIME 类型与 schema，否则收到文件也不知道怎么解析。

## 三、工程取舍

| 集成方式 | 工作量 | 灵活性 | 可控性 | 适用 |
|---|---|---|---|---|
| 点对点自定义 API | N×N | 高 | 高 | 2–3 个系统 |
| 统一网关代理 | N | 中 | 高 | 内部系统 |
| A2A 协议 | N+N | 高 | 中 | 跨厂商 |
| 共享消息队列 | N | 中 | 中 | 异步批处理 |

```json
{
  "jsonrpc": "2.0",
  "method": "tasks/send",
  "params": {
    "taskId": "t-9f2c",
    "message": {"role": "user", "parts": [{"type": "text", "text": "查询订单 A123 的退款状态"}]}
  },
  "id": 1
}
```

## 四、失败信号与验证

- Card 描述的技能与实际行为不符，调用方会持续误派任务。
- 任务卡在 `working` 超过约定超时，需要心跳或 TTL 机制。
- Artifact 的 schema 版本不一致，接收方解析失败率上升。
- 用两个不同实现互调做兼容性测试，只测自家客户端会漏掉协议细节。
- 跨系统链路必须透传 trace_id，否则故障无法定位在哪个 Agent。
