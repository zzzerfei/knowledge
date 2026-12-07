---
title: 工具调用：Schema 设计与错误处理
category: llm
tags: 工具调用,Function Calling,JSON Schema,错误处理
summary: 工具描述、参数约束与失败反馈的工程规范。
---

# 工具调用：Schema 设计与错误处理

## 一、它解决什么问题

让模型调用外部能力，难点不在"能不能调"，而在"调得对、调失败能恢复"。工具描述写得含糊，模型会挑错工具；参数没有约束，会传 `"明天"` 这种自然语言日期；返回体是一大段 HTML，模型读完就丢了上下文。

工具层实际上是模型与真实系统之间的契约。契约设计得好，模型只需理解少量语义；设计得差，就要在 prompt 里堆大量补丁，且每次换模型都要重调。

## 二、机制拆解

Schema 设计遵循几条硬规则。名称用动词开头、语义唯一，如 `search_orders` 而不是 `query`；描述写清"什么时候用、什么时候不要用"，并给出一到两个正例；参数尽量扁平，嵌套不超过两层；枚举值必须显式列出，不要让模型自由发挥。

JSON Schema 的 `required` 要克制：把所有字段都设必填，模型会编造缺失值。可选参数给默认值，并在描述里说明默认行为。`strict: true`（OpenAI Structured Outputs）能保证输出符合 schema，但要求所有字段都 required 且 `additionalProperties: false`，需要权衡。

错误处理的关键是"把错误变成模型能理解的自然语言"。不要直接抛 500 堆栈，而是返回结构化错误：`{"error_code": "ORDER_NOT_FOUND", "message": "订单号不存在", "retryable": false}`。`retryable` 字段直接决定模型是否重试，缺了它模型会盲目重试同一调用。

## 三、工程取舍

| 设计 | 优点 | 代价 | 建议 |
|---|---|---|---|
| 单一大工具多参数 | 工具数量少 | 参数易错 | 不推荐 |
| 细粒度多工具 | 语义清晰 | 选择困难 | 控制在 10–20 个 |
| 严格 schema | 输出可控 | 灵活性低 | 写操作必用 |
| 宽松 schema | 灵活 | 需二次校验 | 读操作可用 |

```json
{
  "name": "create_ticket",
  "description": "在工单系统创建故障单。仅在用户确认故障无法自助解决时调用。",
  "parameters": {
    "type": "object",
    "properties": {
      "title": {"type": "string", "maxLength": 80},
      "severity": {"type": "string", "enum": ["P0", "P1", "P2", "P3"]},
      "idempotency_key": {"type": "string"}
    },
    "required": ["title", "severity", "idempotency_key"],
    "additionalProperties": false
  }
}
```

## 四、失败信号与验证

- 统计工具选择准确率与参数合法率，后者低于 95% 说明 schema 约束不足。
- 观察同一工具被连续调用 3 次以上，通常是错误信息没让模型理解失败原因。
- 写操作必须带幂等键，检查重复提交率是否因重试而上升。
- 用"不该调用工具"的样本测试，模型越权调用率应接近 0。
- 每次新增工具后回归全部旧用例，工具描述相近会互相干扰。
