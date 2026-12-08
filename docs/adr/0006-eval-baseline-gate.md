# ADR-0006：评测 baseline + 回归门禁，作为检索改动的合并条件

- 状态：已接受
- 日期：2026-12-08
- 相关：[设计 spec](../specs/2026-12-08-ai-friendly-design.md) · [评测](../EVAL.md)

## 背景

仓库里已经有检索消融、端到端 judge、baseline 和 gate 代码，但：

- `apps/api/package.json` 没有 `eval:retrieval` / `eval:ci` 脚本。
- `run-eval-ci.ts` 引用了不存在的 `AGENT_EVALUATOR_FNS`。
- 文档里写的评测命令跑不了，baseline 停留在旧 git SHA。

没有门禁时，改分块 / RRF / rerank / 模型只能靠感觉；作品集也无法证明“变好了”。

## 决策

- 评测作为代码：数据集、指标、baseline、gate 都在仓库里。
- 两个入口：
  - `eval:retrieval`：只跑检索消融，快，改检索 / 分块 / 模型必跑。
  - `eval:ci`：检索 + 端到端 agent，按 baseline 比较，退化时退出码非 0。
- baseline 记录：git SHA、数据集版本、语料规模、模型版本、检索参数、answerTopK。
- 阈值（来自 `eval-baseline.types.ts`）：
  - 检索主指标下降 > 0.02；
  - 干扰 Top1 上涨 > 0.05；
  - P95 相对上涨 > 50%；
  - 生成层指标下降 > 0.15；
  - judge 失败率上涨 > 0.10。
- 真实模型调用只进评测流水线 / nightly，不进单测和默认 PR CI；
  `eval:ci` 是独立质量门禁，不是 `pnpm test` 的一部分。
- 失败样例写进 `docs/EVAL.md`，没有失败分析的评测报告不算完成。

## 后果

- 正面：每次检索改动有可复现的涨跌证据；作品集有 before / after 材料。
- 负面：数据集维护成本；LLM judge 有抖动，需要跟踪失败率。
- 负面：小样本下阈值不能太紧，否则会频繁误报；当前阈值就是按“拦明显退化”设的。

## 备选

- **人工评测**：不可复现，拒绝作为合并条件。
- **只看 LLM judge**：不稳定，且无法定位是检索还是生成的问题。
- **不做门禁**：现状，改动无法证明，拒绝。
