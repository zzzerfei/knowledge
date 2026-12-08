import { NestFactory } from "@nestjs/core";
import { Logger } from "@nestjs/common";
import { DataSource } from "typeorm";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { AppModule } from "../../app.module";
import { VectorIndexService } from "../../pipeline/vector-index.service";
import { EmbeddingService } from "../../pipeline/embedding.service";
import { RerankerService } from "../reranker.service";
import { AiStreamService } from "../ai-stream.service";
import { GATE_RETRIEVAL_MODE, type EvalBaseline } from "./eval-baseline.types";
import type { AgentMetricSnapshot } from "./eval-baseline.types";
import { compareAgent, compareRetrieval, type GateViolation } from "./gate";
import { resolveRetrievalDataset } from "./eval-datasets";
import { AGENT_EVALUATOR_FNS } from "./evaluators";
import { GOLDEN_DATASET } from "./golden-dataset";
import { loadFeedbackEvalCases } from "./feedback-eval-cases";
import type { GoldenItem } from "./eval.types";
import {
  corpusStats,
  evalUser,
  resolveGoldDocIds,
  runRetrievalSuite,
} from "./retrieval-runner";
import type { RetrievalModeSummary } from "./retrieval.types";

const logger = new Logger("EvalCI");

/** baseline 放在 server 根目录，跟着仓库走；两套语料各存一份，互不覆盖。 */
const SERVER_ROOT = path.resolve(__dirname, "../../../");
const ANSWER_TOP_K = Number(process.env.EVAL_ANSWER_TOP_K ?? 5);

type Suite = "retrieval" | "agent" | "all";

function parseArgs(): { suite: Suite; update: boolean } {
  const args = process.argv.slice(2);
  const update = args.includes("--update");
  const inline = args.find((arg) => arg.startsWith("--suite="));
  const fromArg = inline?.split("=")[1];
  const suite = (fromArg || process.env.EVAL_SUITE || "retrieval") as Suite;
  if (!["retrieval", "agent", "all"].includes(suite)) {
    throw new Error(`未知 suite：${suite}（可选 retrieval / agent / all）`);
  }
  return { suite, update };
}

function gitSha(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function loadBaseline(baselinePath: string): EvalBaseline | null {
  if (!fs.existsSync(baselinePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(baselinePath, "utf8")) as EvalBaseline;
  } catch (error) {
    logger.warn(`baseline 解析失败，按首次运行处理：${String(error)}`);
    return null;
  }
}

function printRetrievalTable(summaries: RetrievalModeSummary[]) {
  console.log("\n## 检索（文档级去重）\n");
  console.log(
    "| 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰 Top1 率 | P50 (ms) | P95 (ms) |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- |");
  for (const s of summaries) {
    console.log(
      `| ${s.mode} | ${(s.recallAt5 * 100).toFixed(1)}% | ${s.mrrAt10.toFixed(3)} | ${s.ndcgAt10.toFixed(3)} | ` +
        `${s.hardNegativeTop1Rate === null ? "-" : `${(s.hardNegativeTop1Rate * 100).toFixed(1)}%`} | ` +
        `${s.p50LatencyMs.toFixed(0)} | ${s.p95LatencyMs.toFixed(0)} |`,
    );
  }
  const first = summaries[0];
  if (first) {
    console.log(
      `\n分母：可答 ${first.answerable} 条；不可答 ${first.unanswerable} 条只计入干扰 Top1 率。`,
    );
  }
}

type AgentAggregate = {
  metrics: Record<
    string,
    { values: number[]; skipped: number; failed: number }
  >;
  samples: number;
};

async function runAgentSuite(
  stream: AiStreamService,
  items: GoldenItem[],
): Promise<AgentAggregate> {
  const aggregate: AgentAggregate = { metrics: {}, samples: 0 };
  const user = evalUser();

  for (const item of items) {
    logger.log(`端到端评测：${item.metadata.id}`);
    const output = await stream.runForEval(
      item.input.question,
      ANSWER_TOP_K,
      user,
    );
    const scores = await Promise.all(
      AGENT_EVALUATOR_FNS.map((fn) =>
        fn({ input: item.input, output, expectedOutput: item.expectedOutput }),
      ),
    );
    aggregate.samples += 1;
    if (process.env.EVAL_VERBOSE) {
      console.log(
        `\n[${item.metadata.id}] intent=${output.intent} answer=${output.answer.slice(0, 60)}`,
      );
      for (const score of scores) {
        console.log(`  ${score.name}=${score.value} ${score.comment ?? ""}`);
      }
    }
    for (const score of scores) {
      const bucket =
        aggregate.metrics[score.name] ??
        (aggregate.metrics[score.name] = { values: [], skipped: 0, failed: 0 });
      const judgeFailed =
        score.value == null &&
        /judge 失败|未配置评测模型/.test(score.comment ?? "");
      if (judgeFailed) {
        bucket.failed += 1;
        logger.warn(`${score.name} 判分失败：${score.comment ?? ""}`);
      } else if (score.value == null) {
        // 无期望金标 / 本题跳过：不算判分失败
        bucket.skipped += 1;
      } else {
        bucket.values.push(score.value);
      }
    }
  }
  return aggregate;
}

function printAgentTable(aggregate: AgentAggregate) {
  console.log("\n## 端到端 Agent\n");
  console.log("| 指标 | 均值 | n | 跳过 | 判分失败 |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const [name, bucket] of Object.entries(aggregate.metrics)) {
    const mean = bucket.values.length
      ? bucket.values.reduce((sum, value) => sum + value, 0) /
        bucket.values.length
      : NaN;
    console.log(
      `| ${name} | ${Number.isNaN(mean) ? "-" : mean.toFixed(3)} | ${bucket.values.length} | ` +
        `${bucket.skipped} | ${bucket.failed} |`,
    );
  }
  console.log(`\n样本 ${aggregate.samples} 题；均值只对 status=ok 的样本取。`);
}

function toAgentSnapshot(aggregate: AgentAggregate) {
  const metrics: Record<string, AgentMetricSnapshot> = {};
  for (const [name, bucket] of Object.entries(aggregate.metrics)) {
    metrics[name] = {
      mean: bucket.values.length
        ? bucket.values.reduce((sum, value) => sum + value, 0) /
          bucket.values.length
        : 0,
      n: bucket.values.length,
      skipped: bucket.skipped,
      failed: bucket.failed,
    };
  }
  return metrics;
}

function printViolations(violations: GateViolation[]) {
  console.log("\n## 门禁\n");
  if (!violations.length) {
    console.log("PASS：没有指标越过阈值。");
    return;
  }
  console.log("| 指标 | baseline | 本次 | 变化 | 规则 |");
  console.log("| --- | --- | --- | --- | --- |");
  for (const v of violations) {
    console.log(
      `| ${v.metric} | ${v.baseline.toFixed(3)} | ${v.current.toFixed(3)} | ` +
        `${v.delta >= 0 ? "+" : ""}${v.delta.toFixed(3)} | ${v.rule} |`,
    );
  }
}

async function main() {
  const { suite, update } = parseArgs();
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ["error", "warn"],
  });
  const dataset = resolveRetrievalDataset();
  const baselinePath = path.resolve(SERVER_ROOT, dataset.baselineFile);
  const dataSource = app.get(DataSource);
  const topK = Number(process.env.EVAL_TOP_K ?? 10);
  const hybridTopK = Number(process.env.RAG_HYBRID_TOP_K ?? 20);
  const corpus = await corpusStats(dataSource);
  const baseline: EvalBaseline = {
    version: 1,
    generatedAt: new Date().toISOString(),
    gitSha: gitSha(),
    datasetVersion: dataset.version,
    corpus,
    config: {
      topK,
      hybridTopK,
      rerank: app.get(RerankerService).isEnabled(),
      models: {
        embedding: process.env.EMBEDDING_MODEL ?? "",
        rerank: process.env.RAG_RERANK_MODEL ?? "",
        judge: process.env.EVAL_JUDGE_MODEL ?? process.env.MODEL_NAME ?? "",
      },
      answerTopK: ANSWER_TOP_K,
    },
  };

  if (suite === "retrieval" || suite === "all") {
    console.log(
      `\n数据集：${dataset.label}（${dataset.key} / ${dataset.version}），语料 ${corpus.documents} 篇`,
    );
    const goldDocIds = await resolveGoldDocIds(dataSource, dataset.items);
    const answerable = dataset.items.filter((item) => item.answerable).length;
    const summaries = await runRetrievalSuite(
      {
        vectorIndex: app.get(VectorIndexService),
        embedding: app.get(EmbeddingService),
        reranker: app.get(RerankerService),
      },
      { items: dataset.items, goldDocIds, topK, hybridTopK },
    );
    printRetrievalTable(summaries);
    baseline.retrieval = {
      queries: {
        total: dataset.items.length,
        answerable,
        unanswerable: dataset.items.length - answerable,
      },
      modes: Object.fromEntries(
        summaries.map((s) => [
          s.mode,
          {
            recallAt5: s.recallAt5,
            mrrAt10: s.mrrAt10,
            ndcgAt10: s.ndcgAt10,
            hardNegativeTop1Rate: s.hardNegativeTop1Rate,
            p50LatencyMs: s.p50LatencyMs,
            p95LatencyMs: s.p95LatencyMs,
          },
        ]),
      ),
    };
  }

  if ((suite === "agent" || suite === "all") && dataset.supportsAgent) {
    const startedAt = Date.now();
    const feedbackCases = loadFeedbackEvalCases();
    if (feedbackCases.length) {
      console.log(`\n反馈用例：${feedbackCases.length} 条（来自 eval-feedback-cases.json）`);
    }
    const aggregate = await runAgentSuite(app.get(AiStreamService), [
      ...GOLDEN_DATASET,
      ...feedbackCases,
    ]);
    printAgentTable(aggregate);
    logger.log(`端到端耗时 ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
    baseline.agent = {
      samples: aggregate.samples,
      metrics: toAgentSnapshot(aggregate),
    };
  } else if (suite !== "retrieval" && !dataset.supportsAgent) {
    console.log(`\n数据集 ${dataset.key} 没有配套端到端问答集，本次只跑检索。`);
  }

  const previous = loadBaseline(baselinePath);
  if (update) {
    // 只跑单边 suite 时保留另一边的历史数据，避免 --update 把另一半擦掉
    const merged: EvalBaseline = {
      ...baseline,
      retrieval: baseline.retrieval ?? previous?.retrieval,
      agent: baseline.agent ?? previous?.agent,
    };
    fs.writeFileSync(baselinePath, `${JSON.stringify(merged, null, 2)}\n`);
    console.log(`\n已写入 baseline：${baselinePath}`);
  } else if (!previous) {
    fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
    console.log(`\n首次运行，已生成 baseline：${baselinePath}`);
  } else if (previous.datasetVersion !== baseline.datasetVersion) {
    console.log(
      `\n数据集版本变化（${previous.datasetVersion} → ${baseline.datasetVersion}），本次只报告不比较；` +
        "确认口径后可执行 npm run eval:ci -- --update 覆盖 baseline。",
    );
  } else {
    const violations = [
      ...compareRetrieval(
        previous.retrieval?.modes?.[GATE_RETRIEVAL_MODE],
        baseline.retrieval?.modes?.[GATE_RETRIEVAL_MODE],
        GATE_RETRIEVAL_MODE,
      ),
      ...compareAgent(previous.agent?.metrics, baseline.agent?.metrics),
    ];
    printViolations(violations);
    if (violations.length) {
      await app.close();
      process.exit(1);
    }
  }

  await app.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
