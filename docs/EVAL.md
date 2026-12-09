# 评测指南

> 评测是质量门禁，不是单元测试。单测 fake 外部模型；评测才调真实模型。
> 设计背景见 [AI 友好设计](specs/2026-12-08-ai-friendly-design.md) 和
> [ADR-0006](adr/0006-eval-baseline-gate.md)。

## 1. 当前状态

| 项 | 状态 |
| --- | --- |
| 检索消融代码 | 已有：`apps/api/src/ai/eval/retrieval-runner.ts` |
| 端到端 judge | 已有：`apps/api/src/ai/eval/evaluators.ts` |
| baseline | 已有：`apps/api/eval-baseline.json`、`apps/api/eval-baseline-tech.json` |
| 门禁纯函数 | 已有：`apps/api/src/ai/eval/gate.ts` |
| `eval:retrieval` / `eval:ci` / `eval:cases:export` 脚本 | 已接入 `apps/api/package.json` |
| `run-eval-ci.ts` | 已修：改用 `AGENT_EVALUATOR_FNS`，并区分 skipped / failed；会读取反馈用例文件 |
| 反馈用例 | 管理端提升写 `kh_eval_case`；`eval:cases:export` 导出累积 JSON；`eval:ci` / `eval:retrieval` 自动加载；重复提升 / 重复导出幂等 |
| 当前工作区 | 2026-12-09：`tsc` 0、118 个单测 / 38 个 e2e、BOT 10 条、client 构建通过；baseline 已重跑（b8445b9） |

当前 baseline 生成于 `b8445b9`（2026-12-09），语料 101 篇；policy 带 1 条反馈用例，
数据集版本 `retrieval-v2+feedback-1`。旧 baseline（`47a5d02`）保留在 §4.3 做对比。

## 2. 数据集

| 数据集 | 语料 | 题目 | 版本 | 用途 |
| --- | --- | --- | --- | --- |
| policy（公司制度） | 23 篇 | 22（可答 18 / 不可答 4） | `retrieval-v2` | 检索消融 + 端到端 |
| tech（技术笔记） | 100 篇 | 26（可答 20 / 不可答 6） | `retrieval-tech-v1` | 只跑检索 |

两套语料分开评测：混跑会让“同域干扰”失效，指标看着变好但没有意义。

### 2.1 反馈用例（阶段 A 批次 2）

管理员在 `/admin/feedback` 把点踩反馈提升为评测用例，写进 `kh_eval_case`；导出命令把
工作集写成累积的 `apps/api/eval-feedback-cases.json`（不存在时视为空）：

```bash
pnpm --dir apps/api eval:cases:export
```

- 文件包含 `version` / `generatedAt` / `cases`，`cases` 是 `GoldenItem` 形态；
- `eval:ci` 把它追加到端到端 golden 集；
- `eval:retrieval` 把可答题并入 policy 检索集，数据集版本会带 `+feedback-N` 后缀；
- 数据库只做工作流，评测读文件，保证结果可复现。
- 批次 6d 实测：同一反馈重复提升返回同一条用例；没有新用例时重复导出不重写文件，
  `version` / `cases` 保持稳定。当前导出文件版本 `2026-12-08-1`，1 条用例。
- BOT / 本地演示导出用 `EVAL_FEEDBACK_CASES_OUT` 指向临时文件，不写入仓库数据集。

### 2.2 题目格式

```ts
type RetrievalItem = {
  id: string;
  query: string;
  answerable: boolean;
  /** 金标文档标题；answerable=false 时为空数组 */
  relevantDocTitles: string[];
  /** 不可答题里最容易误召回的文档标题 */
  hardNegativeTitles: string[];
  expectedIntent?: 'chitchat' | 'profile' | 'kb' | 'web' | 'kb_then_web';
  expectRefusal?: boolean;
  expectRewrite?: boolean;
  keyPoints?: string[];
  mustNotContain?: string[];
};
```

标题必须能在语料里解析成 `documentId`；找不到直接报错，不静默跳过——
静默跳过只会得到好看的假指标。

### 2.3 目标

policy 扩到 50–100 题，覆盖：

- 单文档事实题；
- 多文档综合题；
- 同域硬干扰（问加班餐补却命中差旅报销）；
- 需要改写才能答对的题；
- 库空 / 不可答题；
- 闲聊 / 个人偏好（不应检索）。

只有 22 题时，Recall@5 已经 100%，指标没有区分度。

## 3. 指标

### 3.1 检索层

| 指标 | 定义 |
| --- | --- |
| `Recall@5` | 可答题里，金标文档出现在 Top-5 的比例 |
| `Recall@10` | 同上，Top-10 |
| `MRR@10` | 第一个金标文档排名的倒数均值，只看 Top-10 |
| `nDCG@10` | 文档级排序质量，考虑位置折扣 |
| `hardNegativeTop1Rate` | 不可答题里，Top-1 落在同域干扰文档的比例；越低越好 |
| `P50/P95` | 单 query 检索延迟分位数 |

当前实现是**文档级去重**后算指标；Phase 3 补 chunk 级和引用级指标。

### 3.2 生成层

| 指标 | 说明 |
| --- | --- |
| `intent_match` | 实际意图 == 金标意图 |
| `tool_policy` | 该检索/该联网/禁止工具是否符合预期 |
| `rewrite_loop` | 不足后是否改写出不同检索词再查 |
| `hit_at_5` | rerank 后 Top-5 是否出现金标文档 |
| `precision_at_5` | Top-5 里标题对上金标的比例 |
| `false_hit` | 库空题是否把不相关资料当切题喂给模型 |
| `completeness` | 回答覆盖金标要点的比例；误含禁用事实直接 0 |
| `groundedness` | 制度性断言是否能被检索资料 / 联网摘录支撑 |
| `citation_coverage` | 回答是否有引用 |
| `citation_support` | 引用是否真的支撑对应断言 |
| `refusal_quality` | 库空时是否明确承认没有且不编造 |

> 注：当前 `evaluators.ts` 只导出 groundedness 等指标，没有 `citation_coverage` /
> `citation_support`。不要在 walkthrough 或简历里声称已输出这两个指标；要补就补评估器，
> 不要只写文档。

### 3.3 端到端 / 线上

- 端到端：可答率、任务成功率、转人工率、延迟、成本。
- 线上：点赞 / 点踩、引用点击、零结果率、拒答率、追问率。

## 4. 当前 baseline

来源：`apps/api/eval-baseline.json`、`apps/api/eval-baseline-tech.json`
（gitSha `b8445b9`，2026-12-09，语料 101 篇）。

### 4.1 policy（`retrieval-v2+feedback-1`，22 题 + 1 条反馈用例）

| 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰 Top1 | P50 | P95 |
| --- | --- | --- | --- | --- | --- | --- |
| bm25 | 94.7% | 0.829 | 0.859 | 0.0% | 3ms | 14ms |
| vector | 89.5% | 0.833 | 0.849 | 25.0% | 119ms | 405ms |
| hybrid | 94.7% | 0.861 | 0.895 | 0.0% | 126ms | 321ms |
| hybrid-rerank | 100% | 0.895 | 0.922 | 25.0% | 440ms | 652ms |

端到端 Agent：10 题；intent / tool / groundedness 1.000，hit@5 0.750，
precision@5 0.667，completeness 0.875。

### 4.2 tech（`retrieval-tech-v1`，26 题）

| 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰 Top1 | P50 | P95 |
| --- | --- | --- | --- | --- | --- | --- |
| bm25 | 90.0% | 0.712 | 0.782 | 16.7% | 4ms | 5ms |
| vector | 100.0% | 0.807 | 0.853 | 0.0% | 202ms | 249ms |
| hybrid | 100.0% | 0.817 | 0.864 | 33.3% | 111ms | 232ms |
| hybrid-rerank | 100.0% | 0.883 | 0.913 | 16.7% | 365ms | 548ms |

### 4.3 旧 baseline（`47a5d02`，2026-11-04，历史）

<details>
<summary>展开旧值做对比</summary>

policy（语料 23 篇）：

| 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰 Top1 | P50 | P95 |
| --- | --- | --- | --- | --- | --- | --- |
| bm25 | 1.000 | 0.928 | 0.945 | 0.00 | 25ms | 53ms |
| vector | 1.000 | 0.935 | 0.952 | 0.25 | 349ms | 800ms |
| hybrid | 1.000 | 0.944 | 0.959 | 0.00 | 235ms | 298ms |
| hybrid-rerank | 1.000 | 1.000 | 1.000 | 0.50 | 618ms | 1007ms |

tech（语料 100 篇）：

| 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰 Top1 | P50 | P95 |
| --- | --- | --- | --- | --- | --- | --- |
| bm25 | 0.900 | 0.703 | 0.775 | 0.17 | 11ms | 16ms |
| vector | 1.000 | 0.812 | 0.857 | 0.00 | 248ms | 860ms |
| hybrid | 1.000 | 0.817 | 0.864 | 0.33 | 236ms | 352ms |
| hybrid-rerank | 1.000 | 0.883 | 0.913 | 0.17 | 1009ms | 1552ms |

</details>

### 4.4 已知问题

1. **canary 已闭环（2026-12-09）**：`上线前如何做金丝雀验证？` 四模式全 miss；
   根因是金标 policy 文档写“灰度”、query 写“金丝雀”，词面不重合，“金丝雀”
   只出现在干扰项《Agent 服务部署、限流与灰度》。给 BM25 + rerank query 加同义扩展后，
   canary 从 miss→#2；hybrid-rerank Recall@5 94.7→100%，MRR 0.868→0.895，
   nDCG 0.889→0.922。
2. **rerank 放大硬干扰**：policy / tech 的 hybrid-rerank 干扰 Top1 都是 25% / 16.7%，
   需要继续排查阈值和同域干扰。
3. **rerank 延迟高**：policy P95 652ms、tech P95 548ms；演示时要说明成本。
4. **policy 指标仍有天花板**：Recall@5 已到 100%，但题库仍偏容易；扩到 50–100 题前
   不要用单点提升证明优化有效。

## 5. 门禁

阈值来自 `apps/api/src/ai/eval/eval-baseline.types.ts`：

| 规则 | 阈值 |
| --- | --- |
| 检索主指标下降 | > 0.02 → 失败 |
| 干扰 Top1 上涨 | > 0.05 → 失败 |
| P95 相对上涨 | > 50% → 失败 |
| 生成层指标下降 | > 0.15 → 失败 |
| judge 失败率上涨 | > 0.10 → 失败 |

门禁只比较生产链路模式（默认 `hybrid-rerank`，可用 `EVAL_GATE_MODE` 覆盖）；
其他模式只展示，不拦合并。

小样本下不要收紧阈值：22 题时 P95 只由最差 2 个样本决定；9 题端到端时一题翻转
均值就动 0.14。

## 6. 怎么跑

### 6.1 命令

```bash
# 端到端实验（Langfuse / judge）
pnpm --dir apps/api eval:rag

# 只跑检索消融
pnpm --dir apps/api eval:retrieval

# 检索 + 端到端 + 门禁
pnpm --dir apps/api eval:ci
pnpm --dir apps/api eval:ci -- --suite=all
pnpm --dir apps/api eval:ci -- --update   # 确认口径后更新 baseline

# 把管理端提升的反馈用例导出为版本化 JSON
pnpm --dir apps/api eval:cases:export

# BOT / 演示数据清理；默认 dry-run
pnpm --dir apps/api eval:clean
pnpm --dir apps/api eval:clean -- --apply
```

`eval:ci` 需要真实 Postgres / ES / 模型 Key；不要放进单测或普通 CI。
`pnpm test:all` 只跑 fake / 小样本测试，不调真实模型。
生成 baseline 前先 `eval:clean -- --apply`，避免 BOT 文档成为干扰项；
`eval:ci -- --update` 只在确认口径后执行。

## 7. 失败分析

每次评测后，把失败样例填进下表。没有失败样例的评测报告不算完成。

| query | 期望 | 实际 | 原因 | 修复 | 前后指标 |
| --- | --- | --- | --- | --- | --- |
| 上线前如何做金丝雀验证？ | Top-5 命中《生产环境变更与发布流程》 | 四模式全 miss；rerank miss | 词面缺口：政策文档写“灰度”，query 写“金丝雀”；“金丝雀”只出现在干扰技术文档 | BM25 + rerank query 加同义扩展（金丝雀→灰度/灰度发布） | canary miss→#2；hybrid-rerank Recall@5 94.7→100%，MRR 0.868→0.895，nDCG 0.889→0.922 |

分析顺序：

1. 是检索没召回，还是召回但排序错？
2. 是 grader 误判，还是生成没用好资料？
3. 是数据问题（金标过窄 / 语料缺失），还是模型问题？
4. 修复后重跑同一数据集，记录指标变化。

## 8. 作品集证据

- before / after 指标表（同一数据集、同一配置）。
- 一个失败案例：现象 → 定位 → 修复 → 指标。
- 一张 trace 截图：Query 改写、召回、rerank、grader、引用。

## 9. 相关代码

- `apps/api/src/ai/eval/retrieval-runner.ts`
- `apps/api/src/ai/eval/retrieval-metrics.ts`
- `apps/api/src/ai/eval/evaluators.ts`
- `apps/api/src/ai/eval/gate.ts`
- `apps/api/src/ai/eval/run-retrieval-benchmark.ts`
- `apps/api/src/ai/eval/run-eval-ci.ts`
- `apps/api/src/ai/eval/feedback-eval-cases.ts`
- `apps/api/src/ai/eval/export-feedback-cases.ts`
- `apps/api/eval-feedback-cases.json`（导出后生成）
- `apps/api/eval-baseline.json`
- `apps/api/eval-baseline-tech.json`
