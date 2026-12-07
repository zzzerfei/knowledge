---
title: MCP 核心概念：Host、Client 与 Server
category: llm
tags: MCP,Host,Client,能力协商
summary: 厘清三类角色与三层能力的职责边界，避免把编排逻辑错放位置
---

# MCP 核心概念：Host、Client 与 Server

## 一、它解决什么问题

初学者最容易把 MCP 当成"工具 HTTP 接口"来理解，结果把权限、会话、工具编排全塞进 Server，最后发现无法复用于第二家客户端。MCP 的规范价值恰恰在于角色分离：Host 是用户面对的应用，Client 是 Host 内部为每个 Server 维护的协议连接器，Server 是能力提供方。

三者职责一旦混淆，就会出现典型反模式：Server 里硬编码"先查用户再查订单"的编排逻辑，导致换一个 Host 就需要重写；Client 里缓存业务数据，导致多设备状态不一致；Host 把原始凭据透传给 Server，导致权限无法按会话收敛。

## 二、机制拆解

Host 负责三件事：管理多个 Client 实例、决定何时把哪些工具暴露给模型、执行人机确认。它持有用户身份和授权状态，是唯一有权发起 OAuth 或 API Key 交换的角色。Client 是协议层的一对一连接，保持与单个 Server 的 JSON-RPC 2.0 会话，处理 `initialize` 握手、请求 id 分发、超时与重连。

Server 暴露三类能力：tools（模型可调用的动作）、resources（可被读取的上下文数据，用 URI 标识）、prompts（预置的提示模板）。这三类不是互斥的，一个 Server 可以同时提供。Server 不应该知道模型是谁，也不应该做跨 Server 的编排。

能力协商发生在握手阶段，双方各报 `capabilities`。Server 声明 `{"tools": {"listChanged": true}}` 表示工具列表会动态变化，Client 需监听 `notifications/tools/list_changed`。Client 可以声明 `sampling: {}` 表示支持反向采样请求，Server 才能在 `tools/call` 执行过程中发起 `sampling/createMessage` 反向调用模型。

Host 还可以在运行时调整可见工具集，比如按当前页面上下文只暴露三个工具。这是降低模型误选最有效的手段，也是 MCP 相比固定函数列表的优势所在：能力在 Server 侧全量存在，但暴露给模型的那一份由 Host 按场景裁剪。

## 三、工程取舍

| 角色   | 持有状态                | 不该做的事      | 典型实现             |
| ------ | ----------------------- | --------------- | -------------------- |
| Host   | 用户身份、会话、确认 UI | 直接拼 JSON-RPC | Claude Desktop、IDE  |
| Client | 单连接、请求 id、超时   | 业务数据缓存    | SDK 内部 1:1 连接    |
| Server | 工具实现、资源索引      | 跨 Server 编排  | 文件系统、数据库网关 |

```text
Host
 ├─ Client A ── stdio ──> Server: filesystem
 ├─ Client B ── HTTP  ──> Server: postgres
 └─ Client C ── stdio ──> Server: github
      ▲
      └─ 工具清单汇总给模型；Host 决定可见性与确认策略
```

## 四、失败信号与验证

- 编排错位：Server 的 tool 描述里出现"请先调用另一个 Server 的工具"，说明职责越界，应把编排上移到 Host 或 Agent 层。
- 凭据透传：Server 收到的是用户长期 token 而非短期 scoped token，一旦 Server 被攻破即全量泄露。
- 会话串扰：两个 Client 共用一个 Server 进程且未隔离上下文，导致 A 用户的资源出现在 B 的列表里。
- 能力声明不符：Server 声明支持 resources 但 `resources/list` 返回 -32601，客户端会在启动时报能力错误。
- 验证方式：为每个 Server 画一张"能力—依赖—鉴权"三列表，若某行的依赖指向另一个 Server，即为边界设计问题。
