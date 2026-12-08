/** RAG 重建 / 删除索引消息 */
export type ReindexType = 'BY_DOC_IDS' | 'DELETE_BY_DOC_IDS';

export interface ReindexMessage {
  /** 消费者幂等键；旧消息没有时回退 taskId */
  messageId: string;
  taskId: string;
  type: ReindexType;
  documentIds?: string[];
}

/** ES 搜索索引消息（只带 documentId，消费者从 Mongo 拉全文） */
export type SearchIndexType = 'INDEX' | 'DELETE';

export interface SearchIndexMessage {
  messageId: string;
  taskId: string;
  type: SearchIndexType;
  documentId: string;
}

/** KG 建图 / 删图消息 */
export type KgBuildType = 'BUILD_ALL' | 'BUILD_BY_DOC_IDS' | 'DELETE_BY_DOC_IDS';

export interface KgBuildMessage {
  messageId: string;
  taskId: string;
  type: KgBuildType;
  documentIds?: string[];
}
