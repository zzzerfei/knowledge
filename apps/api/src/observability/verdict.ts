/**
 * 观测数据的判读规则。
 *
 * <p>页面上的数字本身不说明问题，管理员需要的是「所以呢」。
 * 这里把所有阈值集中成纯函数：输入结构化指标，输出带级别的结论，
 * 便于单元测试，也便于以后换成别的展示端（告警、日报）。</p>
 *
 * <p>刻意不用模型判读：规则可解释、零成本、结果稳定，且能被面试追问到底。</p>
 */

export type VerdictLevel = "ok" | "warn" | "bad";

export type Verdict = {
  level: VerdictLevel;
  title: string;
  detail: string;
};

export type TraceSpanInput = {
  name: string;
  latencyMs: number;
  ok: boolean;
  detail: string | null;
};

export type TraceCallInput = {
  scene: string;
  promptTokens: number;
  /** 本轮模型调用次数；>1 时 promptTokens 是累加值 */
  llmCalls?: number | null;
  /** 单次调用最大 prompt；判断上下文大小用它 */
  promptTokensPeak?: number | null;
  completionTokens: number;
  latencyMs: number;
};

export type TraceMetaInput = {
  intent?: string | null;
  retrieved?: number | null;
  gradeOk?: boolean | null;
  rewriteCount?: number | null;
  webUsed?: boolean | null;
  graphUsed?: boolean | null;
  refused?: boolean | null;
  citations?: number | null;
};

/** 从 detail 里取 hits=20 这类计数；取不到返回 null */
function readCount(detail: string | null, key: string): number | null {
  if (!detail) return null;
  const match = detail.match(new RegExp(`${key}=(\\d+)`));
  return match ? Number(match[1]) : null;
}

/** 本轮答没答对：拒答、切题、空命中、改写、联网，各给一句可执行的结论 */
function pushMetaVerdicts(
  verdicts: Verdict[],
  meta?: TraceMetaInput | null,
): void {
  if (!meta) return;
  if (meta.refused) {
    verdicts.push({
      level: "warn",
      title: "本轮明确拒答（知识库没有切题资料）",
      detail:
        "拒答问题已进入「无命中清单」。补文档或补同义词比调 topK 更有效。",
    });
  } else if (meta.gradeOk) {
    verdicts.push({
      level: "ok",
      title: `检索切题（命中 ${meta.retrieved ?? 0} 条，回答引用 ${
        meta.citations ?? 0
      } 处）`,
      detail: "评估判定可以作为制度依据，回答有引用可回溯到具体文档。",
    });
  } else if ((meta.retrieved ?? 0) > 0) {
    verdicts.push({
      level: "warn",
      title: `检索有 ${meta.retrieved} 条命中但不切题`,
      detail:
        "召回打中了相近话题但不是答案，容易诱发模型硬答；优先补文档或做查询改写。",
    });
  }
  if ((meta.rewriteCount ?? 0) > 0) {
    verdicts.push({
      level: "warn",
      title: `本轮改写了 ${meta.rewriteCount} 次检索词`,
      detail:
        "首轮检索词没打中，说明意图识别给出的 query 与文档表达有差距，可回看改写前后两版检索词。",
    });
  }
  if (meta.webUsed) {
    verdicts.push({
      level: "ok",
      title: "本轮走了联网兜底",
      detail: "知识库资料不足时用公开信息补充，注意网页内容不能当内部制度。",
    });
  }
}

/** 单次问答的诊断结论：慢在哪、检索是否退化、上下文是否偏大 */
export function judgeTrace(input: {
  totalMs: number | null;
  spans: TraceSpanInput[];
  calls: TraceCallInput[];
  /** 本轮结构化摘要：回答对没对上、改写了几次 */
  meta?: TraceMetaInput | null;
}): Verdict[] {
  const { spans, calls, totalMs, meta } = input;
  const verdicts: Verdict[] = [];
  if (!spans.length) {
    // 闲聊/纯记忆回答没有检索链路，但回答质量结论仍然成立
    const quality: Verdict[] = [];
    pushMetaVerdicts(quality, meta);
    if (quality.length) return quality;
    return [
      {
        level: "warn",
        title: "这一轮没有检索链路数据",
        detail: "可能直接走了图谱/联网，或知识库未命中，可结合过程条确认。",
      },
    ];
  }

  const find = (name: string) => spans.find((item) => item.name === name);
  const embed = find("embed");
  const bm25 = find("bm25");
  const knn = find("knn");
  const rrf = find("rrf");
  const rerank = find("rerank");
  const chat = calls.find((item) => item.scene === "chat");

  const failed = spans.filter((item) => !item.ok);
  if (failed.length) {
    const names = failed.map((item) => item.name).join("、");
    verdicts.push({
      level: "bad",
      title: `检索阶段有失败：${names}`,
      detail:
        failed[0].detail?.slice(0, 120) ||
        "失败阶段会按降级策略继续，但结果质量会下降。",
    });
  }

  pushMetaVerdicts(verdicts, meta);

  // bm25 与 knn 是并行执行的，检索总耗时不能直接相加
  const retrievalMs =
    (embed?.latencyMs ?? 0) +
    Math.max(bm25?.latencyMs ?? 0, knn?.latencyMs ?? 0) +
    (rrf?.latencyMs ?? 0) +
    (rerank?.latencyMs ?? 0);
  const chatMs = chat?.latencyMs ?? 0;
  // 流式 Agent 的生成耗时包含工具调用，减掉检索才是生成本身
  const generationMs = Math.max(chatMs - retrievalMs, 0);
  const total = totalMs ?? chatMs;

  if (total > 0) {
    if (generationMs >= retrievalMs) {
      verdicts.push({
        level: "ok",
        title: `耗时主要在生成（${generationMs} ms，占 ${Math.round(
          (generationMs / total) * 100,
        )}%）`,
        detail: `检索链路合计约 ${retrievalMs} ms。想提速优先看模型输出长度、历史窗口和是否多轮工具调用，而不是先动检索。`,
      });
    } else {
      verdicts.push({
        level: "warn",
        title: `耗时主要在检索（${retrievalMs} ms，占 ${Math.round(
          (retrievalMs / total) * 100,
        )}%）`,
        detail: `各段：向量化 ${embed?.latencyMs ?? 0} ms、关键词 ${
          bm25?.latencyMs ?? 0
        } ms、向量 ${knn?.latencyMs ?? 0} ms、rerank ${
          rerank?.latencyMs ?? 0
        } ms。rerank 偏慢时可减少候选数或加缓存。`,
      });
    }
  }

  const bm25Hits = readCount(bm25?.detail ?? null, "hits");
  const knnHits = readCount(knn?.detail ?? null, "hits");
  if (bm25Hits !== null && knnHits !== null) {
    if (bm25Hits === 0) {
      verdicts.push({
        level: "warn",
        title: "关键词召回 0 条，本轮完全依赖向量",
        detail:
          "查询里可能没有可命中的专有名词，或 IK 分词未覆盖该说法；向量召回兜住了，但值得补同义词或别名。",
      });
    } else if (bm25Hits * 2 < knnHits) {
      verdicts.push({
        level: "warn",
        title: `关键词召回偏弱（${bm25Hits} 条 vs 向量 ${knnHits} 条）`,
        detail:
          "说明用户用的是口语化表达，关键词匹配没打中。改善方向是查询改写或同义词表，而不是调大 topK。",
      });
    } else {
      verdicts.push({
        level: "ok",
        title: `两路召回都有效（关键词 ${bm25Hits} 条 / 向量 ${knnHits} 条）`,
        detail: "混合检索的两条腿都在起作用，RRF 融合有意义。",
      });
    }
  }

  // 累加值用于成本统计；判断上下文大小必须看单次峰值，否则多工具调用会误报
  const promptTokens = chat?.promptTokensPeak || chat?.promptTokens || 0;
  if (promptTokens > 4000) {
    const calls = chat?.llmCalls ?? 0;
    verdicts.push({
      level: "warn",
      title: `单次上下文偏大（prompt ${promptTokens} token）`,
      detail:
        calls > 1
          ? `本轮共 ${calls} 次模型调用，这里看的是单次峰值（整轮累加 ${chat?.promptTokens ?? 0}）。检查召回条数、块长度和多轮历史，这部分直接影响单次成本。`
          : "检查多轮历史是否未裁剪、召回条数是否过多；这部分直接影响单次成本。",
    });
  }

  return verdicts;
}

/** 系统级结论：索引一致性、队列积压、管线失败 */
export function judgeOverview(input: {
  consistency: { inSync: boolean; missing: string[]; orphan: string[] };
  queues: Array<{ queue: string; ready: number; consumers: number }>;
  tasks: { last24h: { success: number; failed: number } };
}): Verdict[] {
  const verdicts: Verdict[] = [];
  const { consistency, queues, tasks } = input;

  if (consistency.missing.length) {
    verdicts.push({
      level: "bad",
      title: `${consistency.missing.length} 篇已发布文档未进入向量索引`,
      detail:
        "这些文档能搜到标题但答不出内容，点上方「重建缺失文档」即可。最常见原因是发布时 embedding 或 MQ 消费失败。",
    });
  }
  if (consistency.orphan.length) {
    verdicts.push({
      level: "warn",
      title: `${consistency.orphan.length} 篇索引残留（文档已删或已下架）`,
      detail:
        "会污染检索结果并可能触发越权命中，需要清理对应 documentId 的 chunk。",
    });
  }
  if (!consistency.missing.length && !consistency.orphan.length) {
    verdicts.push({
      level: "ok",
      title: "索引与文档一致",
      detail: "所有已发布文档都已进入向量索引，没有残留。",
    });
  }

  const dlqBacklog = queues.filter(
    (item) => item.queue.endsWith(".dlq") && item.ready > 0,
  );
  if (dlqBacklog.length) {
    verdicts.push({
      level: "bad",
      title: `DLQ 有 ${dlqBacklog.reduce((sum, item) => sum + item.ready, 0)} 条待处理`,
      detail:
        "消费重试已耗尽；排查原因后用 pnpm --dir apps/api dlq:replay 重放，再跑重建补偿。",
    });
  }
  const stuck = queues.filter(
    (item) =>
      !item.queue.endsWith(".dlq") &&
      item.ready > 0 &&
      item.consumers === 0,
  );
  if (stuck.length) {
    verdicts.push({
      level: "bad",
      title: `${stuck.map((item) => item.queue).join("、")} 有积压但没有消费者`,
      detail: "消费者可能未启动或已断开，此时新发布的文档不会进索引。",
    });
  } else if (queues.some((item) => item.ready > 0)) {
    verdicts.push({
      level: "warn",
      title: "队列有积压，正在消费",
      detail: "短时积压正常；若十分钟后仍不下降，再排查消费速度与模型限流。",
    });
  }

  if (tasks.last24h.failed > 0) {
    verdicts.push({
      level: "warn",
      title: `近 24 小时有 ${tasks.last24h.failed} 条管线任务失败`,
      detail: "失败清单在下方，按错误类型归类比逐条看更有效。",
    });
  }

  return verdicts;
}

/**
 * 问答质量结论：把命中率/拒答率/改写率/延迟翻译成「哪里该改」。
 * 阈值刻意写死在代码里，避免配置面板让口径漂移。
 */
export function judgeQuality(input: {
  turns: number;
  hitRate: number | null;
  refusalRate: number | null;
  rewriteRate: number | null;
  p95LatencyMs: number | null;
  downRate?: number | null;
  /** 回答引用了不存在资料编号的轮次占比 */
  invalidCitationRate?: number | null;
}): Verdict[] {
  const { turns, hitRate, refusalRate, rewriteRate, p95LatencyMs } = input;
  const downRate = input.downRate ?? null;
  const invalidCitationRate = input.invalidCitationRate ?? null;
  const verdicts: Verdict[] = [];

  if (!turns) {
    return [
      {
        level: "warn",
        title: "统计窗口内还没有问答记录",
        detail: "去问答页提几个问题，质量指标会自动累计。",
      },
    ];
  }

  if (hitRate !== null) {
    if (hitRate >= 85) {
      verdicts.push({
        level: "ok",
        title: `检索命中率 ${hitRate}%`,
        detail: "绝大多数问题能找到切题资料，知识库覆盖面够用。",
      });
    } else if (hitRate >= 70) {
      verdicts.push({
        level: "warn",
        title: `检索命中率 ${hitRate}%，仍有提升空间`,
        detail: "先看「无命中清单」里的高频问题，补文档或补同义词收益最大。",
      });
    } else {
      verdicts.push({
        level: "bad",
        title: `检索命中率仅 ${hitRate}%`,
        detail:
          "知识库覆盖或检索链路有问题：先确认文档已发布并进索引，再检查意图识别给出的检索词。",
      });
    }
  }

  if (refusalRate !== null && refusalRate >= 15) {
    verdicts.push({
      level: refusalRate >= 30 ? "bad" : "warn",
      title: `拒答率 ${refusalRate}%`,
      detail:
        "用户问到了知识库没有的内容。拒答本身是对的，但高频拒答说明文档缺口已影响体验。",
    });
  }

  if (rewriteRate !== null && rewriteRate >= 40) {
    verdicts.push({
      level: "warn",
      title: `改写触发率 ${rewriteRate}%`,
      detail:
        "四成以上问题需要改写才能命中，说明首轮检索词质量一般；可优化意图识别的 query 生成或同义词表。",
    });
  }

  if (p95LatencyMs !== null && p95LatencyMs > 20000) {
    verdicts.push({
      level: "warn",
      title: `P95 延迟 ${p95LatencyMs} ms`,
      detail:
        "长尾偏慢，通常来自多轮工具调用或模型排队，先看单轮链路里的生成耗时。",
    });
  }

  if (downRate !== null && downRate >= 5) {
    verdicts.push({
      level: downRate >= 10 ? "bad" : "warn",
      title: `点踩率 ${downRate}%`,
      detail:
        "看被点踩的回答是否有引用、是否拒答，优先修「有资料但答错」的情况。",
    });
  }

  if (invalidCitationRate !== null && invalidCitationRate >= 5) {
    verdicts.push({
      level: invalidCitationRate >= 15 ? "bad" : "warn",
      title: `引用异常率 ${invalidCitationRate}%`,
      detail:
        "有回答标注了不存在的资料编号，属于编造引用。优先在生成后用正则校验 [n] 是否落在资料范围内。",
    });
  }

  return verdicts;
}

/** 单轮问答的诊断结果：结论、问题、建议、要不要动手 */
export type TurnDiagnosis = {
  level: "good" | "warn" | "bad";
  summary: string;
  issues: string[];
  actions: string[];
  needsAction: "none" | "optional" | "required";
};

type DiagnoseMeta = {
  intent?: string | null;
  allowRetrieve?: boolean | null;
  gradeOk?: boolean | null;
  refused?: boolean | null;
  retrieved?: number | null;
  rewriteCount?: number | null;
  citations?: number | null;
  invalidCitations?: number | null;
  answerChars?: number | null;
  promptTokens?: number | null;
  promptTokensPeak?: number | null;
  llmCalls?: number | null;
  allowsGraph?: boolean | null;
  webUsed?: boolean | null;
  retrieves?: Array<{
    query: string;
    retried: boolean;
    hits: number;
    gradeOk: boolean;
  }> | null;
};

/**
 * 单轮诊断：把检索、改写、引用、上下文、耗时翻译成「哪里不好 + 怎么改 + 要不要改」。
 * 规则集中在纯函数里，页面上只负责展示，保证口径可复现。
 */
export function diagnoseTurn(input: {
  meta: DiagnoseMeta | null;
  /** 整轮耗时 */
  totalMs: number | null;
  /** 非生成类模型调用（意图/评估/改写/向量）耗时合计 */
  prepMs: number | null;
  /** 用户点踩原因，非空说明人工已经判定不满意 */
  downFeedback?: string | null;
}): TurnDiagnosis | null {
  const { meta, totalMs, prepMs } = input;
  if (!meta) return null;

  const issues: string[] = [];
  const actions: string[] = [];
  let required = false;
  const retrieves = meta.retrieves ?? [];
  const firstQuery = retrieves.find((item) => !item.retried)?.query;
  const lastQuery = retrieves.length
    ? retrieves[retrieves.length - 1].query
    : undefined;
  const triedRetrieval =
    meta.allowRetrieve !== false &&
    (retrieves.length > 0 || (meta.retrieved ?? 0) > 0);

  if (input.downFeedback) {
    issues.unshift(`用户点踩：${input.downFeedback}`);
    actions.unshift(
      "人工复核该轮引用资料是否真的支持回答，优先修「有资料但答错」",
    );
    required = true;
  }

  if (meta.refused) {
    issues.push("知识库没有切题资料，本轮明确拒答");
    actions.push("把该问题补进文档，或确认它不属于知识库的覆盖范围");
    required = true;
  } else if (triedRetrieval && meta.gradeOk === false) {
    issues.push(`检索到 ${meta.retrieved ?? 0} 条相近内容，但评估判定不切题`);
    actions.push(
      "核对召回文档是否答非所问；补同义词/别名，或调整分块与 rerank 阈值",
    );
    required = true;
  }

  if ((meta.invalidCitations ?? 0) > 0) {
    issues.push(
      `回答引用了 ${meta.invalidCitations} 个不存在的资料编号，属于编造引用`,
    );
    actions.push(
      "生成后用正则校验 [n] 是否落在资料范围内，越界就重写或改成不含引用的表述",
    );
    required = true;
  }

  if (meta.gradeOk && !meta.refused && (meta.citations ?? 0) === 0) {
    issues.push("资料切题但回答没有引用标注，无法回溯依据");
    actions.push("在系统提示里强制 [n] 引用，并在返回前校验引用编号是否存在");
    required = true;
  }

  if (
    !meta.refused &&
    (meta.answerChars ?? 0) > 0 &&
    (meta.answerChars ?? 0) < 80
  ) {
    issues.push("回答过短，可能资料不足或模型提前收尾");
    actions.push("检查该轮进入模型的资料条数，必要时提高 topK 或换更稳的模型");
  }

  if ((meta.rewriteCount ?? 0) > 0) {
    const firstHits = retrieves.find((item) => !item.retried)?.hits;
    const firstText =
      firstHits === 0
        ? "首轮检索 0 命中"
        : typeof firstHits === "number"
          ? `首轮命中 ${firstHits} 条但不切题`
          : "首轮检索未命中";
    issues.push(
      `${firstText}，改写 ${meta.rewriteCount} 次后${
        meta.gradeOk ? "才切题" : "仍未切题"
      }`,
    );
    actions.push(
      firstQuery && lastQuery && firstQuery !== lastQuery
        ? `对比首轮「${firstQuery}」与最终「${lastQuery}」，把差异沉淀成同义词或 query 模板`
        : "回看改写前后的检索词差异，沉淀同义词或 query 模板",
    );
  }

  // 用单次峰值判断，避免把 Agent 多次调用的累加值当成一次上下文
  const peakPromptTokens = meta.promptTokensPeak || meta.promptTokens || 0;
  if (peakPromptTokens > 4000) {
    const calls = meta.llmCalls ?? 0;
    issues.push(
      `单次输入上下文 ${peakPromptTokens} tokens 偏大` +
        (calls > 1
          ? `（本轮 ${calls} 次模型调用，累加 ${meta.promptTokens}）`
          : ""),
    );
    actions.push("降低 topK 或压缩摘录长度，只保留 rerank 前 N 条资料");
  }

  if (totalMs !== null && totalMs > 15000) {
    const prepText =
      prepMs !== null ? `，前置检索/评估/改写约 ${prepMs} ms` : "";
    issues.push(`整轮 ${totalMs} ms${prepText}，其余主要是生成`);
    actions.push(
      "生成慢优先换更快的模型或限制回答长度；检索慢再查索引与 rerank",
    );
  }

  const needsAction = required
    ? ("required" as const)
    : issues.length
      ? ("optional" as const)
      : ("none" as const);
  const level =
    input.downFeedback || meta.refused || (meta.invalidCitations ?? 0) > 0
      ? ("bad" as const)
      : required
        ? ("warn" as const)
        : issues.length
          ? ("warn" as const)
          : ("good" as const);

  let summary: string;
  if (level === "good") {
    summary = "链路正常：检索切题、回答有引用，本轮没有发现需要优化的问题";
  } else if (input.downFeedback) {
    summary = "用户已点踩，需要人工复核这一轮的资料与回答";
  } else if (meta.refused) {
    summary = "知识库覆盖不足，本轮拒答";
  } else if ((meta.invalidCitations ?? 0) > 0) {
    summary = "回答引用了不存在的资料编号，需要修正引用校验";
  } else if (required) {
    summary = "检索或引用存在硬伤，建议本轮就处理";
  } else {
    summary = `整体可用，有 ${issues.length} 个可优化点`;
  }

  return { level, summary, issues, actions, needsAction };
}
