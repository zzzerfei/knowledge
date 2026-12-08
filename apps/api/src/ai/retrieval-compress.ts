import { estimateTokens } from "./chat-memory.util";

/** 单块压缩后的目标 token；0 表示关闭压缩 */
export const CHUNK_COMPRESS_DEFAULT_TOKENS = 350;

/** 两块正文相似度超过该值即视为重复，后一块只留占位说明 */
const DUPLICATE_THRESHOLD = 0.85;

export type CompressedChunk = {
  /** 压缩后的正文；重复片段为空字符串，由调用方替换为占位说明 */
  text: string;
  /** 重复片段指向的首个下标（0 起） */
  duplicateOf?: number;
  /** 是否发生过裁剪或去重 */
  compressed: boolean;
  /** 相比原文省下的 token 估算（重复片段按全文计） */
  savedTokens: number;
};

/**
 * 压缩检索结果：单块超预算时按问题相关性保留句子，高度重复的块只留占位。
 *
 * <p>只改正文不改编号：调用方按原下标输出 `[n]`，引用与 sources 保持一致。
 * 重复块保留编号占位，避免模型看到跳号后自行补写引用。</p>
 */
export function compressChunks(
  hits: Array<{ content: string }>,
  query: string,
  maxTokens = CHUNK_COMPRESS_DEFAULT_TOKENS,
): CompressedChunk[] {
  const terms = queryTerms(query);
  const kept: CompressedChunk[] = [];
  const keptTexts: string[] = [];

  for (const hit of hits) {
    const original = hit.content ?? "";
    const originalTokens = estimateTokens(original);
    const duplicateOf = findDuplicate(original, keptTexts);
    if (duplicateOf >= 0) {
      kept.push({
        text: "",
        duplicateOf,
        compressed: true,
        savedTokens: originalTokens,
      });
      continue;
    }
    keptTexts.push(original);

    if (maxTokens <= 0 || originalTokens <= maxTokens) {
      kept.push({ text: original, compressed: false, savedTokens: 0 });
      continue;
    }
    const compressed = compressText(original, terms, maxTokens);
    kept.push({
      text: compressed,
      compressed: true,
      savedTokens: Math.max(originalTokens - estimateTokens(compressed), 0),
    });
  }

  return kept;
}

/** 所有块压缩后的汇总，写进 turn meta */
export function summarizeCompression(items: CompressedChunk[]) {
  const chunks = items.length;
  const compressedChunks = items.filter(
    (item) => item.compressed && !item.duplicateOf,
  ).length;
  const duplicates = items.filter((item) => item.duplicateOf !== undefined).length;
  const savedTokens = items.reduce((sum, item) => sum + item.savedTokens, 0);
  return { chunks, compressedChunks, duplicates, savedTokens };
}

/** 超过预算时按句子挑选：始终保留首句，再按问题词命中数补齐 */
function compressText(text: string, terms: string[], maxTokens: number): string {
  const segments = splitSegments(text);
  if (segments.length <= 1) return text;

  const scored = segments.map((segment, index) => ({
    index,
    segment,
    score: index === 0 ? Number.MAX_SAFE_INTEGER : overlapScore(segment, terms),
    tokens: estimateTokens(segment),
  }));
  // 首段通常带标题/上下文，必须留；其余按命中分从高到低选，最终按原顺序拼接
  const picked = new Set<number>([0]);
  let used = scored[0].tokens;
  for (const item of [...scored.slice(1)].sort((a, b) => b.score - a.score)) {
    if (used + item.tokens > maxTokens) continue;
    picked.add(item.index);
    used += item.tokens;
  }
  return scored
    .filter((item) => picked.has(item.index))
    .map((item) => item.segment)
    .join("");
}

/** 按中文句号/问叹号/换行与英文句号切句，保留分隔符，拼回去不损语义 */
function splitSegments(text: string): string[] {
  return text
    .split(/(?<=[。！？!?\n；;])/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

/** 粗粒度相关性：查询里的英文词与中文二元组，在句子里命中越多越优先 */
function overlapScore(segment: string, terms: string[]): number {
  if (!terms.length) return 0;
  const haystack = segment.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (haystack.includes(term)) score += 1;
  }
  return score;
}

function queryTerms(query: string): string[] {
  const terms = new Set<string>();
  for (const word of query.toLowerCase().match(/[a-z0-9_]{2,}/g) ?? []) {
    terms.add(word);
  }
  const cjk = query.replace(/[^\u4e00-\u9fff]/g, "");
  for (let i = 0; i < cjk.length - 1; i += 1) {
    terms.add(cjk.slice(i, i + 2));
  }
  return [...terms];
}

/** 归一化后按字符二元组算 Jaccard，够高就当成同一段内容 */
function findDuplicate(text: string, keptTexts: string[]): number {
  if (!text.trim()) return -1;
  for (let i = 0; i < keptTexts.length; i += 1) {
    if (similarity(text, keptTexts[i]) >= DUPLICATE_THRESHOLD) return i;
  }
  return -1;
}

function similarity(a: string, b: string): number {
  const left = bigrams(a);
  const right = bigrams(b);
  if (!left.size || !right.size) return 0;
  let intersection = 0;
  for (const gram of left) {
    if (right.has(gram)) intersection += 1;
  }
  return intersection / (left.size + right.size - intersection);
}

function bigrams(text: string): Set<string> {
  const clean = text.replace(/\s+/g, "").toLowerCase();
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i += 1) {
    out.add(clean.slice(i, i + 2));
  }
  return out;
}
