---
title: MCP 高级能力：资源、采样与进度通知
category: llm
tags: MCP,resources,sampling,进度通知
summary: 用资源、采样与进度通知实现双向协作
---

# MCP 高级能力：资源、采样与进度通知

## 一、它解决什么问题

只做工具调用的 MCP 是单向的：宿主问、Server 答。但真实场景需要三种反向能力。第一，Server 想把数据作为上下文交给模型，而不是让模型主动去"调一个读文件的工具"——这就是 resources。第二，Server 在执行中需要模型帮忙做判断（比如摘要一段日志再决定是否告警），但它自己没有模型凭据——这就是 sampling。第三，长任务需要让宿主看到进度并支持取消——这就是 progress notification。

没有这三项，Server 要么被迫内嵌一个模型客户端（重复建设、凭据扩散），要么把长任务做成同步阻塞（超时、无法中断），要么把上下文读取伪装成工具调用（污染工具列表、占用模型决策）。

## 二、机制拆解

Resources 用 URI 寻址，支持 `file://`、`db://` 或自定义 scheme，并提供两类接口：`resources/list` 返回静态列表，`resources/templates/list` 返回带占位符的模板（如 `file:///logs/{date}.log`）。Server 在列表变化时发 `notifications/resources/list_changed`。资源可以被订阅，`resources/subscribe` 后变更时推送 `notifications/resources/updated`。

Sampling 是反向请求：Server 在 `tools/call` 处理过程中，向 Client 发 `sampling/createMessage`，携带 `messages`、`maxTokens`（如 1024）、可选的 `systemPrompt` 和 `modelPreferences`。Host 拥有最终决定权：可以拒绝、可以改模型、可以在展示给人确认后再返回。这是 MCP 安全模型的关键——Server 永远不能直接接触模型凭据。另一个隐含约束是内容审核：Host 在把 Server 提供的 messages 送进模型前，应做与用户输入同等级的安全检查，否则 Server 可以借采样通道绕过提示注入防护。

进度通知用 `progressToken`。Client 在请求的 `_meta` 里塞入 token，Server 在执行中发 `notifications/progress`，带 `progress`、`total` 和 `message`。取消则用 `notifications/cancelled` 带原请求 id，Server 应在检查点轮询取消状态。

## 三、工程取舍

```python
# Server: 长任务中上报进度并请求采样
for i, chunk in enumerate(chunks):
    if cancels.get(req_id):
        break
    await session.send_notification("notifications/progress", {
        "progressToken": token, "progress": i, "total": len(chunks),
        "message": f"处理第 {i+1} 段"})
    summary = await session.request("sampling/createMessage", {
        "messages": [{"role": "user", "content": {"type": "text", "text": chunk}}],
        "maxTokens": 256, "modelPreferences": {"hints": [{"name": "haiku"}]}})
```

| 能力      | 方向            | 需 Host 介入          | 常见误用               |
| --------- | --------------- | --------------------- | ---------------------- |
| resources | Server → Client | 读取前确认            | 把动态数据做成静态列表 |
| sampling  | Server → Client | 必须，模型凭据在 Host | 高频调用导致成本失控   |
| progress  | Server → Client | 否                    | 只在结束时发 100%      |
| cancelled | Client → Server | 否                    | Server 不检查导致空转  |

## 四、失败信号与验证

- 资源即工具：工具列表里出现 `read_file`、`list_dir` 这类只读操作，应改为 resources，减少模型决策负担。
- 采样风暴：一个 `tools/call` 触发数十次 `sampling/createMessage`，Host 需设配额并对同一 Server 限速。
- 进度不可见：进度只在 0 和 100 两个点上报，用户感知不到，应按 5%~10% 粒度或按条目上报。
- 取消失效：发出 `notifications/cancelled` 后 Server 仍继续写入，验证时要在处理循环中埋检查点，而非只在入口判断。
- 订阅泄漏：`resources/subscribe` 后未在会话结束时清理，长连接会累积推送目标，需在 disconnect 时统一回收。
