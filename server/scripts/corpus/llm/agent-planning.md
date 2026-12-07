---
title: 规划模式：Plan-and-Execute 与 ReAct
category: llm
tags: 规划,ReAct,Plan-and-Execute,任务分解
summary: 先规划后执行与边想边做的适用边界和收敛控制。
---

# 规划模式：Plan-and-Execute 与 ReAct

## 一、它解决什么问题

单次模型调用只能完成一步动作。真实任务往往需要多步：查数据、算指标、写结论、发通知。没有规划，模型容易在第一步就陷入细节，或者反复调用同一个工具打转。

两种主流思路对应两种不确定性。ReAct 适合环境反馈强、路径无法预先确定的场景（调试、搜索）；Plan-and-Execute 适合步骤可枚举、需要全局最优的场景（报表生成、批量处理）。选错了，要么规划频繁失效，要么执行效率极低。

## 二、机制拆解

ReAct 是 Thought → Action → Observation 的循环，每轮把历史轨迹拼进上下文。优点是能根据观测即时修正，缺点是没有全局视图，长任务容易跑偏，且上下文随步数线性膨胀。工程上必须设 max_steps（常用 8–15）和重复动作检测。

Plan-and-Execute 先让规划器输出步骤列表（通常 3–8 步），再由执行器逐步完成，最后汇总。它把"想"和"做"分离，规划可以用更强的模型、执行用便宜模型。代价是计划一旦有误，后续全部偏离，所以需要 replan 机制：每完成 2–3 步或遇到失败时，把已完成结果回灌给规划器重新规划。

混合模式（ReWOO、LLMCompiler）进一步把无依赖的步骤并行化，规划阶段就标注 DAG 依赖，能显著降低总延迟。

## 三、工程取舍

| 模式 | 全局最优 | 即时纠错 | Token 成本 | 适用 |
|---|---|---|---|---|
| ReAct | 弱 | 强 | 随步数线性增长 | 探索型任务 |
| Plan-and-Execute | 强 | 弱（需 replan） | 规划一次性 | 流程明确 |
| 混合 DAG | 强 | 中 | 最低 | 多步可并行 |

```python
MAX_STEPS = 12
for step in range(MAX_STEPS):
    action = llm.decide(state)
    if action.type == "finish":
        break
    obs = tools.run(action)
    if state.repeated(action, window=3):
        state.force_replan()
    state.append(action, obs)
else:
    return fallback("步骤超限，转人工")
```

## 四、失败信号与验证

- 平均步数持续贴近 max_steps 上限，说明任务没被有效分解。
- 同一工具连续调用且参数几乎相同，是典型的原地打转。
- 计划步骤数与实际执行数差异超过 50%，规划质量存疑。
- 对比 ReAct 与 Plan 模式在同一任务集的成功率与 token 消耗。
- 为"中途工具失败"构造用例，验证 replan 能否换路径而非重试原路。
