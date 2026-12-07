import { NestFactory } from "@nestjs/core";
import { Logger } from "@nestjs/common";
import { DataSource } from "typeorm";
import { AppModule } from "../../app.module";
import { VectorIndexService } from "../../pipeline/vector-index.service";
import { EmbeddingService } from "../../pipeline/embedding.service";
import { RerankerService } from "../reranker.service";
import { resolveRetrievalDataset } from "./eval-datasets";
import {
  corpusStats,
  resolveGoldDocIds,
  runRetrievalSuite,
} from "./retrieval-runner";
import type { RetrievalItem, RetrievalModeSummary } from "./retrieval.types";

const logger = new Logger("EvalRetrieval");

function printMarkdown(
  summaries: RetrievalModeSummary[],
  corpus: { documents: number },
  items: RetrievalItem[],
) {
  const answerable = items.filter((item) => item.answerable).length;
  const unanswerable = items.length - answerable;

  console.log("\n## 检索消融结果\n");
  console.log(
    `语料 ${corpus.documents} 篇；题库 ${items.length} 条` +
      `（可答 ${answerable} / 不可答 ${unanswerable}）。` +
      `Recall/MRR/nDCG 分母为可答题，干扰 Top1 率只统计不可答题。\n`,
  );
  console.log(
    "| 模式 | Recall@5 | MRR@10 | nDCG@10 | 干扰文档 Top1 率 | P50 (ms) | P95 (ms) |",
  );
  console.log("| --- | --- | --- | --- | --- | --- | --- |");
  for (const s of summaries) {
    console.log(
      `| ${s.mode} | ${(s.recallAt5 * 100).toFixed(1)}% | ${s.mrrAt10.toFixed(3)} | ` +
        `${s.ndcgAt10.toFixed(3)} | ${
          s.hardNegativeTop1Rate === null
            ? "-"
            : `${(s.hardNegativeTop1Rate * 100).toFixed(1)}%`
        } | ${s.p50LatencyMs.toFixed(0)} | ${s.p95LatencyMs.toFixed(0)} |`,
    );
  }

  console.log("\n<details><summary>逐条明细（文档级位次）</summary>\n");
  console.log(
    "| query | 可答 | " + summaries.map((s) => s.mode).join(" | ") + " |",
  );
  console.log("| --- | --- | " + summaries.map(() => "---").join(" | ") + " |");
  for (const item of items) {
    const cells = summaries.map((s) => {
      const row = s.rows.find((r) => r.id === item.id);
      if (!row) return "-";
      if (!item.answerable) return row.hardNegativeTop1 ? "干扰#1" : "-";
      return row.rank ? `#${row.rank}` : "miss";
    });
    console.log(
      `| ${item.id} | ${item.answerable ? "是" : "否"} | ${cells.join(" | ")} |`,
    );
  }
  console.log("\n</details>\n");
}

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ["error", "warn"],
  });
  const vectorIndex = app.get(VectorIndexService);
  const embedding = app.get(EmbeddingService);
  const reranker = app.get(RerankerService);
  const dataSource = app.get(DataSource);
  const topK = Number(process.env.EVAL_TOP_K ?? 10);
  const hybridTopK = Number(process.env.RAG_HYBRID_TOP_K ?? 20);

  const dataset = resolveRetrievalDataset();
  const goldDocIds = await resolveGoldDocIds(dataSource, dataset.items);
  const corpus = await corpusStats(dataSource);

  logger.log(
    `开始消融：dataset=${dataset.key}（${dataset.label}），queries=${dataset.items.length}, topK=${topK}, rerank=${reranker.isEnabled() ? "on" : "off"}`,
  );

  const summaries = await runRetrievalSuite(
    { vectorIndex, embedding, reranker },
    { items: dataset.items, goldDocIds, topK, hybridTopK },
  );

  printMarkdown(summaries, corpus, dataset.items);
  await app.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
