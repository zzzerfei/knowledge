import { RETRIEVAL_DATASET, RETRIEVAL_DATASET_VERSION } from "./retrieval-dataset";
import {
  TECH_RETRIEVAL_DATASET,
  TECH_RETRIEVAL_DATASET_VERSION,
} from "./retrieval-dataset-tech";
import type { RetrievalItem } from "./retrieval.types";

/**
 * 两套语料分开评测：
 * - policy：公司制度（23 篇），端到端 golden 也基于它；
 * - tech：LLM / Vue / Agent 技术笔记，只跑检索。
 *
 * 混跑会让「同域干扰」失效，指标看着变好但没有意义，所以按数据集分开出 baseline。
 */
export type RetrievalDatasetKey = "policy" | "tech";

export type RetrievalDatasetSpec = {
  key: RetrievalDatasetKey;
  label: string;
  version: string;
  items: RetrievalItem[];
  /** 相对 server 根目录的 baseline 文件名。 */
  baselineFile: string;
  /** 端到端 golden 是否适用（tech 语料没有配套问答集）。 */
  supportsAgent: boolean;
};

const SPECS: Record<RetrievalDatasetKey, RetrievalDatasetSpec> = {
  policy: {
    key: "policy",
    label: "公司制度",
    version: RETRIEVAL_DATASET_VERSION,
    items: RETRIEVAL_DATASET,
    baselineFile: "eval-baseline.json",
    supportsAgent: true,
  },
  tech: {
    key: "tech",
    label: "技术笔记（LLM / Vue / Agent）",
    version: TECH_RETRIEVAL_DATASET_VERSION,
    items: TECH_RETRIEVAL_DATASET,
    baselineFile: "eval-baseline-tech.json",
    supportsAgent: false,
  },
};

export function resolveRetrievalDataset(
  raw: string | undefined = process.env.EVAL_DATASET,
): RetrievalDatasetSpec {
  const key = (raw || "policy") as RetrievalDatasetKey;
  const spec = SPECS[key];
  if (!spec) {
    throw new Error(
      `未知 EVAL_DATASET=${raw}（可选 ${Object.keys(SPECS).join(" / ")}）`,
    );
  }
  return spec;
}
