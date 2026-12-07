---
title: 稳定输出 JSON 的工程方法
category: llm
tags: JSON输出,结构化生成,校验重试,约束解码
summary: 从提示约束到解码期 mask，逐层保证机器可解析的结构化输出
---

# 稳定输出 JSON 的工程方法

## 一、它解决什么问题

只要下游要写数据库、调 API、渲染前端，就必须拿到可解析的结构化结果。模型默认输出的是自然语言，会习惯性加"好的，这是您要的结果：""希望对您有帮助"以及 markdown 代码围栏，这些都会让 `json.loads` 直接抛异常。

更隐蔽的问题是语义合法而结构不合法：字段名用了 `orderId` 而不是约定的 `order_id`，数值被写成字符串 `"123"`，枚举值写成"已支付（paid）"这种混合表达，数组为空时返回 `null` 而不是 `[]`。这些问题不会报错，但会在下游静默写坏数据。

## 二、机制拆解

稳定性由四道闸门逐级保证。第一道是提示：明确"只输出 JSON、不加代码块、不加解释"，并给出一个字段齐全的示例。第二道是 API 级 schema：OpenAI 的 `response_format={"type":"json_schema","strict":true}`、Anthropic 的工具 `input_schema`、或 Gemini 的 `responseSchema`，由服务端在解码时施加约束。

第三道是解码期约束：Outlines、llguidance、XGrammar 这类库把 JSON Schema 编译成有限状态机，在每个 token 生成时对 logits 做 mask，只允许能继续构成合法前缀的 token。这条路能做到 100% 语法合法，但会牺牲少量生成多样性，且 schema 越复杂编译和推理开销越大。

第四道是应用层校验与重试：用 Pydantic 或 ajv 做类型、范围、枚举校验，失败时把校验错误信息作为下一轮输入回传，最多重试 2 次。重试时要降低温度并显式指出哪个字段出错，否则模型容易重复同样的错误。

还有一个容易忽略的细节：模型对字段顺序敏感。把必填字段放在 schema 前部、可选字段后置，能降低截断时缺失关键字段的概率；同时给每个字段写 `description`，比在提示里另起一段解释更有效，因为描述会随 schema 一起进入工具定义。

## 三、工程取舍

```python
from pydantic import BaseModel, Field, field_validator

class Order(BaseModel):
    order_id: str = Field(pattern=r"^[A-Z]{2}\d{10}$")
    amount: float = Field(gt=0)
    status: str
    items: list[str] = Field(default_factory=list)

    @field_validator("status")
    @classmethod
    def check_status(cls, v):
        assert v in {"paid", "pending", "shipped", "refunded"}
        return v

def extract(text, retries=2):
    for i in range(retries + 1):
        raw = llm(text, temperature=0 if i else 0.2)
        try:
            return Order.model_validate_json(strip_fence(raw))
        except Exception as e:
            text = f"{text}\n上次输出校验失败：{e}，请修正后只输出 JSON"
    raise ValueError("schema unsatisfied")
```

| 方案            | 语法合法率 | 额外延迟   | 适用     |
| --------------- | ---------- | ---------- | -------- |
| 提示 + 示例     | 85%~95%    | 0          | 内部工具 |
| API json_schema | 99%+       | 低         | 主流 API |
| 约束解码        | 100%       | 中         | 自部署   |
| 校验 + 重试     | 99%+       | 失败时翻倍 | 兜底层   |

## 四、失败信号与验证

- 代码围栏残留：输出以 ``` 开头，说明提示未禁绝且未做 `strip_fence`，这是最高频的低级故障。
- 类型漂移：金额出现字符串，需在 schema 中显式声明 `number` 且禁止 `additionalProperties`。
- 截断：`max_tokens` 太小导致 JSON 未闭合，应设置上限并检测 `finish_reason == "length"`。
- 空值语义：列表返回 `null` 会让前端崩溃，用 Pydantic 的 `default_factory=list` 归一化。
- 重试放大：重试率超过 5% 说明提示或 schema 设计有问题，不要靠加次数掩盖，应回归到 schema 定义本身。
