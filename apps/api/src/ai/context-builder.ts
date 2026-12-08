import type { BaseMessage } from "@langchain/core/messages";
import {
  estimateTokens,
  messageText,
  trimHistoryByBudget,
} from "./chat-memory.util";
import type { ChatTurnMeta } from "./chat.types";

/** 单轮上下文总预算（token），可用 CHAT_CONTEXT_BUDGET_TOKENS 覆盖 */
export const CONTEXT_BUDGET_DEFAULT = 6000;

/** 预算占比：system 15% / 检索 45% / 历史 25% / 输出预留 15% */
const SYSTEM_RATIO = 0.15;
const RETRIEVAL_RATIO = 0.45;
const HISTORY_RATIO = 0.25;

export type ContextBudget = {
  total: number;
  system: number;
  retrieval: number;
  history: number;
  /** 留给模型输出的余量，只参与总量校验，不参与裁剪 */
  output: number;
};

export type ContextPartTokens = {
  system: number;
  memory: number;
  graph: number;
  history: number;
  retrieval: number;
  question: number;
  total: number;
};

export type ContextPlan = {
  budget: ContextBudget;
  /** 裁剪后的历史，保持原有先后顺序 */
  history: BaseMessage[];
  /** 保留的检索片段数；调用方按前缀取，引用编号才不会错位 */
  retrievalCount: number;
  usage: ContextPartTokens;
  /** 本轮触发过的降级动作，如 history:12→6、retrieval:5→3 */
  degraded: string[];
};

export type ContextPlanInput = {
  /** 固定 system 前缀，不参与裁剪 */
  system: string;
  memory?: string;
  graph?: string;
  history: BaseMessage[];
  /** 已按相关度倒序排好的检索片段，元素是最终拼进 prompt 的正文 */
  retrieval?: string[];
  /** 本轮用户问题，不参与裁剪 */
  question: string;
  budget?: ContextBudget;
};

export function resolveContextBudget(
  total = CONTEXT_BUDGET_DEFAULT,
): ContextBudget {
  const safe =
    Number.isFinite(total) && total > 0
      ? Math.floor(total)
      : CONTEXT_BUDGET_DEFAULT;
  const system = Math.floor(safe * SYSTEM_RATIO);
  const retrieval = Math.floor(safe * RETRIEVAL_RATIO);
  const history = Math.floor(safe * HISTORY_RATIO);
  return {
    total: safe,
    system,
    retrieval,
    history,
    output: safe - system - retrieval - history,
  };
}

/**
 * 计算本轮上下文：先按分项预算裁剪历史与检索，再按总量兜底。
 *
 * <p>降级顺序固定：先裁历史（保留最近轮次），再按相关度丢弃尾部低分片段。
 * system、memory、graph 和本轮问题不裁，宁可标记 over-budget 也不破坏指令与问题本身。</p>
 */
export function planChatContext(input: ContextPlanInput): ContextPlan {
  const budget = input.budget ?? resolveContextBudget();
  const degraded: string[] = [];
  const systemTokens = estimateTokens(input.system);
  const memoryTokens = estimateTokens(input.memory ?? "");
  const graphTokens = estimateTokens(input.graph ?? "");
  const questionTokens = estimateTokens(input.question);
  const fixed = systemTokens + memoryTokens + graphTokens + questionTokens;

  // 1. 历史：按历史分项预算从最近往前保留
  let history =
    budget.history > 0
      ? trimHistoryByBudget(input.history, budget.history)
      : [];
  if (history.length !== input.history.length) {
    degraded.push(`history:${input.history.length}→${history.length}`);
  }
  let historyTokens = tokensOf(history);

  // 2. 检索：按相关度顺序累加，超预算丢弃尾部低分片段
  const retrieval = input.retrieval ?? [];
  let retrievalCount = 0;
  let retrievalTokens = 0;
  for (const block of retrieval) {
    const cost = estimateTokens(block);
    // 至少保留一条，避免检索预算配得过小导致完全无依据
    if (retrievalCount > 0 && retrievalTokens + cost > budget.retrieval) break;
    retrievalCount += 1;
    retrievalTokens += cost;
  }
  if (retrievalCount < retrieval.length) {
    degraded.push(`retrieval:${retrieval.length}→${retrievalCount}`);
  }

  // 3. 总量兜底：system/memory/graph/question 已经固定，只能继续压历史和检索
  let used = fixed + historyTokens + retrievalTokens;
  const retrievalBeforeTotal = retrievalCount;
  if (used > budget.total && historyTokens > 0) {
    const nextMax = Math.max(0, historyTokens - (used - budget.total));
    const shrunk = nextMax > 0 ? trimHistoryByBudget(history, nextMax) : [];
    if (shrunk.length !== history.length) {
      degraded.push(`history:${history.length}→${shrunk.length}`);
      history = shrunk;
      historyTokens = tokensOf(history);
      used = fixed + historyTokens + retrievalTokens;
    }
  }
  while (used > budget.total && retrievalCount > 1) {
    const removed = estimateTokens(retrieval[retrievalCount - 1]);
    retrievalCount -= 1;
    retrievalTokens -= removed;
    used = fixed + historyTokens + retrievalTokens;
  }
  if (retrievalCount < retrievalBeforeTotal) {
    // 分项预算已记录过一次，这里只补记总量兜底又丢掉的片段
    degraded.push(`retrieval:${retrievalBeforeTotal}→${retrievalCount}(total)`);
  }
  if (used > budget.total) {
    degraded.push(`over-budget:${used}/${budget.total}`);
  }

  return {
    budget,
    history,
    retrievalCount,
    usage: {
      system: systemTokens,
      memory: memoryTokens,
      graph: graphTokens,
      history: historyTokens,
      retrieval: retrievalTokens,
      question: questionTokens,
      total: used,
    },
    degraded,
  };
}

/** 写进消息 meta 的紧凑形式 */
export function contextMeta(
  plan: ContextPlan,
): NonNullable<ChatTurnMeta["context"]> {
  return {
    budget: plan.budget.total,
    parts: { ...plan.usage },
    degraded: plan.degraded,
  };
}

function tokensOf(messages: BaseMessage[]): number {
  return messages.reduce(
    (sum, message) => sum + estimateTokens(messageText(message)),
    0,
  );
}
