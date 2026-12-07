/** 返给前端的溯源条目（摘录，不含整块正文） */
export interface ChatSource {
  /** 资料编号，与回答中的 [n] 对应 */
  index: number;
  documentId: string;
  documentTitle: string;
  heading: string | null;
  excerpt: string;
  score: number;
}

/** 写入 kh_ai_message.meta 的单轮结构化摘要，供观测页 / 诊断使用。 */
export interface ChatTurnMeta {
  intent?: string | null;
  allowRetrieve?: boolean | null;
  retrieved?: number | null;
  gradeOk?: boolean | null;
  rewriteCount?: number | null;
  webUsed?: boolean | null;
  graphUsed?: boolean | null;
  allowsGraph?: boolean | null;
  refused?: boolean | null;
  citations?: number | null;
  invalidCitations?: number | null;
  answerChars?: number | null;
  promptTokens?: number | null;
  promptTokensPeak?: number | null;
  llmCalls?: number | null;
  retrieves?: Array<{
    query: string;
    retried: boolean;
    hits: number;
    gradeOk: boolean;
  }> | null;
  context?: {
    budget: number;
    parts: {
      system: number;
      memory: number;
      graph: number;
      history: number;
      retrieval: number;
      question: number;
      total: number;
    };
    degraded: string[];
  };
  compression?: {
    chunks: number;
    compressedChunks: number;
    duplicates: number;
    savedTokens: number;
  };
}
