---
title: MCP 快速上手：从 stdio 到第一个 Server
category: llm
tags: MCP,JSON-RPC,stdio,工具协议
summary: 手写 stdio 传输跑通 MCP 初始化与工具调用
---

# MCP 快速上手：从 stdio 到第一个 Server

## 一、它解决什么问题

在 MCP（Model Context Protocol）出现之前，每接入一个数据源或工具，都要为特定客户端写一份私有适配：Claude Desktop 一套、IDE 一套、自研 Agent 又一套。工具的作者被迫面对 N×M 的适配矩阵，且每个实现的安全模型、能力声明、错误格式都不一致。

MCP 把这层抽象成协议：服务端只负责按规范暴露能力，客户端负责连接与转译，模型侧通过统一的工具描述看到所有能力。协议基于 JSON-RPC 2.0，消息是 UTF-8 编码的单行 JSON，天然可以跨进程、跨语言、跨机器。

## 二、机制拆解

启动分三步：传输建立、初始化握手、能力协商。stdio 传输下，客户端把 Server 作为子进程拉起，通过 stdin 写请求、stdout 读响应，stderr 留给日志——这一点很关键，任何往 stdout 打印调试信息的行为都会破坏消息流。

握手是客户端发 `initialize`，带上 `protocolVersion`（如 `2025-06-18`）、`capabilities` 和 `clientInfo`；Server 回自己的 `protocolVersion`、`capabilities`（tools/resources/prompts 三类）和 `serverInfo`；客户端再发 `notifications/initialized` 完成。之后才能调用 `tools/list` 和 `tools/call`。

请求必须带 `jsonrpc: "2.0"`、`id`（字符串或数字）、`method`、`params`。响应要么是 `result`，要么是 `error`，错误码沿用 JSON-RPC：`-32601` 方法不存在、`-32602` 参数非法。工具调用的结果放在 `content` 数组里，元素类型可以是 `text`、`image`、`resource`。

消息以换行分隔，不允许内嵌裸换行，单条长度上限由双方约定（常见 4MB），超出时连接应直接断开而不是截断解析。工具执行失败有两种表达：协议层错误用 `error` 字段，业务层失败放在 `result.isError = true` 并把原因写进 `content`，后者能让模型看到失败原因并自行调整参数重试。版本协商同样要注意：双方声明的 `protocolVersion` 不一致时，Server 应回退到共同支持的版本，直接拒绝会让升级期的新旧客户端互相踢下线。

## 三、工程取舍

```python
import json, sys

TOOLS = [{
    "name": "add",
    "description": "两数相加",
    "inputSchema": {"type": "object",
        "properties": {"a": {"type": "number"}, "b": {"type": "number"}},
        "required": ["a", "b"]},
}]

def handle(req):
    m, rid = req.get("method"), req.get("id")
    if m == "initialize":
        return {"protocolVersion": "2025-06-18",
                "capabilities": {"tools": {}},
                "serverInfo": {"name": "demo", "version": "0.1.0"}}
    if m == "tools/list":
        return {"tools": TOOLS}
    if m == "tools/call":
        a = req["params"]["arguments"]
        return {"content": [{"type": "text", "text": str(a["a"] + a["b"])}]}
    return {"error": {"code": -32601, "message": "method not found"}}

for line in sys.stdin:
    req = json.loads(line)
    if "id" not in req:            # notification 不回包
        continue
    resp = {"jsonrpc": "2.0", "id": req["id"], "result": handle(req)}
    print(json.dumps(resp), flush=True)
```

| 传输            | 启动方式    | 适用          | 注意            |
| --------------- | ----------- | ------------- | --------------- |
| stdio           | 子进程      | 本地 IDE/桌面 | stdout 只放协议 |
| Streamable HTTP | HTTP POST   | 远程多租户    | 需鉴权与限流    |
| SSE（旧）       | HTTP 长连接 | 兼容旧版      | 已逐步废弃      |

## 四、失败信号与验证

- 握手失败：客户端报 `protocolVersion` 不兼容，需检查双方声明版本，Server 应回退到客户端版本或明确拒绝。
- stdout 污染：Server 里用了 `print()` 打日志，导致客户端 JSON 解析失败，日志一律走 stderr。
- 缺少 initialized 通知：部分客户端在未收到该通知前不发送业务请求，Server 不应在此之前暴露工具。
- 阻塞式读取：同步 `input()` 在读大 payload 时会截断，应使用按行读取并设置最大消息长度（如 4MB）。
- 验证方式：用官方 Inspector 或手写 JSON-RPC 管道依次发 initialize → tools/list → tools/call，确认每个响应 id 对齐且无多余输出。
