import type { components } from '@knowledge-hub/shared'

/** OpenAPI 生成类型示例；新增 / 修改接口优先从这里取 responses/requestBodies。 */
export type GeneratedLibraryItem = components['schemas']['LibraryItemDto']

export interface AuthUser {
  userId: string
  username: string
  realName?: string | null
  email?: string | null
  avatar?: string | null
  roles: string[]
  permissions: string[]
  teamIds?: string[]
}

export interface LoginResult {
  accessToken: string
  refreshToken: string
  tokenType: 'Bearer'
  expiresIn: number
  userInfo: AuthUser
}

export interface PageResult<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface DocumentItem {
  id: string
  title: string
  summary?: string | null
  content?: string
  categoryId?: string | null
  categoryName?: string | null
  libraryId?: string | null
  teamId?: string | null
  authorId?: string | null
  tags?: string | null
  status: number
  isPublic: boolean
  viewCount?: number
  likeCount?: number
  commentCount?: number
  favouriteCount?: number
  liked?: boolean
  favorited?: boolean
  wordCount?: number
  publishTime?: string | null
  createdAt?: string
  updatedAt?: string
  remark?: string | null
}

export interface SearchHit {
  id: string
  title: string
  summary?: string | null
  categoryId?: string | null
  libraryId?: string | null
  tags?: string | null
  authorId?: string | null
  teamId?: string | null
  isPublic?: boolean | null
  status?: number | null
  publishTime?: string | null
  score: number
  highlight: {
    title: string[]
    summary: string[]
    content: string[]
  }
}

export interface ChunkHit {
  chunkId: string
  documentId: string
  documentTitle: string
  content: string
  heading: string | null
  score: number
  bm25Score?: number
  vectorScore?: number
}

export interface ChatSource {
  index: number
  documentId: string
  documentTitle: string
  heading: string | null
  excerpt: string
  score: number
}

export interface ChatResult {
  sessionId: string | null
  answer: string
  sources: ChatSource[]
}

export interface ChatSession {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}

export interface ChatMessage {
  id: string
  sessionId: string
  role: 'user' | 'assistant'
  content: string
  sources?: ChatSource[] | null
  traceId?: string | null
  createdAt: string
}

export type FeedbackRating = 1 | -1
export type FeedbackStatus = 'open' | 'triaged' | 'dismissed'

export interface FeedbackItem {
  messageId: string
  rating: FeedbackRating
  reason: string | null
}

export interface AdminFeedbackItem {
  id: string
  messageId: string
  sessionId: string
  traceId: string | null
  rating: FeedbackRating
  reason: string | null
  status: FeedbackStatus
  adminNote: string | null
  handledBy: string | null
  handledByName: string | null
  handledAt: string | null
  promotedCaseId: string | null
  question: string | null
  user: { username: string; realName: string }
  createdAt: string
  updatedAt: string
}

export interface AdminFeedbackDetail extends AdminFeedbackItem {
  answer: string | null
  sources: ChatSource[] | null
}

export interface EvalCaseItem {
  id: string
  feedbackId: string
  messageId: string
  question: string
  answer: string
  answerable: boolean
  goldDocTitles: string[]
  keyPoints: string[]
  mustNotContain: string[]
  exportBatch: string | null
  exportedAt: string | null
  createdBy: string | null
  createdAt: string
}

export interface GraphHit {
  id: string
  name: string
  label?: string | null
  type?: string | null
  title?: string | null
  description?: string | null
  heading?: string | null
  documentId?: string | null
  summary?: string | null
  snippet?: string | null
}

export interface GraphViewNode {
  id: string
  name: string
  kind: 'document' | 'entity' | 'tag'
  type?: string | null
  documentId?: string | null
  updatedAt?: string | null
  description?: string | null
}

export interface GraphViewEdge {
  source: string
  target: string
  relation: string
  kind: 'mentions' | 'related' | 'tagged'
}

export interface GraphOverview {
  nodes: GraphViewNode[]
  edges: GraphViewEdge[]
  stats: {
    nodeCount: number
    edgeCount: number
    documentCount: number
    entityCount: number
    tagCount: number
    mentionCount: number
    relatedCount: number
    entityTypes: Array<{ type: string; count: number }>
  }
  topEntities: Array<{ name: string; type: string | null; degree: number }>
  recentNodes: Array<{ id: string; name: string; kind: string; updatedAt: string | null }>
  entityTypes: string[]
}

export interface GraphNode {
  id: string
  name: string
  type?: string | null
  description?: string | null
}

export interface GraphEdge {
  source: string
  target: string
  relation: string
  weight: number
}

export interface UserVO {
  id: string
  username: string
  email?: string | null
  realName?: string | null
  avatar?: string | null
  status: number
  lastLoginAt?: string | null
  createdAt: string
  updatedAt: string
  roleCodes: string[]
}

export interface RoleItem {
  id: string
  roleName: string
  roleCode: string
  description?: string | null
  status?: number
}

export interface TeamItem {
  id: string
  teamName: string
  teamCode?: string | null
  description?: string | null
  leaderId?: string | null
  parentId?: string
  sort?: number
  status?: number
  memberCount?: number
}

export interface TeamTreeNode extends TeamItem {
  children?: TeamTreeNode[]
}

export interface ReviewTask {
  id: string
  documentId: string
  reviewerId?: string | null
  reviewerName?: string | null
  reviewResult?: number | null
  reviewComment?: string | null
  beforeStatus: number
  reviewedAt?: string | null
  createdAt: string
}

export interface UserStats {
  documentCount: number
  viewCount: number
  likeCount: number
  commentCount: number
}

export interface CategoryNode {
  id: string
  name: string
  parentId: string
  sort: number
  description?: string | null
  children?: CategoryNode[]
}

export interface CommentItem {
  id: string
  documentId: string
  userId: string
  userName: string
  content: string
  parentId?: string | null
  createdAt: string
}

export interface ShareLink {
  id: string
  documentId: string
  code: string
  needPassword: boolean
  expireAt?: string | null
  createdAt: string
}

export interface DocumentVersion {
  id: string
  documentId: string
  version: number
  title: string
  content: string
  summary?: string | null
  wordCount: number
  createdAt: string
}

export interface SharePreview {
  code: string
  title: string
  needPassword: boolean
  expireAt?: string | null
}

export interface ShareDocument {
  title: string
  summary?: string | null
  content: string
  expireAt?: string | null
}

export interface NotificationItem {
  id: string
  userId: string
  type: 'like' | 'comment' | 'system' | string
  title: string
  content?: string | null
  documentId?: string | null
  senderId?: string | null
  senderName?: string | null
  isRead: boolean
  createdAt: string
}

export interface PermissionNode {
  id: string
  parentId: string
  permissionName: string
  permissionCode: string
  permissionType: number
  children?: PermissionNode[]
}

export interface LibraryItem {
  id: string
  name: string
  description?: string | null
  ownerId?: string | null
  teamId?: string | null
  teamIds?: string[]
  isPublic: boolean
  chunkStrategy: 'fixed' | 'heading'
  chunkSize: number
  chunkOverlap: number
  retrievalTopK: number
  retrievalMinScore: number
  rerankEnabled: boolean
  rebuildStatus: 'idle' | 'running' | 'done' | 'failed' | string
  lastRebuiltAt?: string | null
  documentCount: number
  canManage: boolean
  needRebuild?: boolean
  createdAt?: string
  updatedAt?: string
}

export interface ObservabilityVerdict {
  level: 'ok' | 'warn' | 'bad' | string
  title: string
  detail: string
}

export interface ObservabilityTask {
  id: string
  documentId: string | null
  title: string | null
  stage: string
  status: string
  detail: string | null
  error: string | null
  latencyMs: number
  createdAt: string
}

export interface ObservabilityGap {
  question: string
  count: number
  lastAt: string
  maxRetrieved: number
  refused: boolean
  lastTraceId: string | null
  kind: 'empty' | 'mismatch' | 'refused'
  suggestion: string
}

export interface AiTrendItem {
  day: string
  calls: number
  tokens: number
  failed: number
  avgLatencyMs: number
}

export interface ObservabilityAliasState {
  alias: string
  currentIndex: string | null
  previousIndex: string | null
  versions: string[]
  isAlias: boolean
  legacyConcrete: boolean
}

export interface ObservabilityOverview {
  generatedAt: string
  verdicts: ObservabilityVerdict[]
  services: {
    postgres: boolean
    elasticsearch: boolean
    neo4j: boolean
    rabbitmq: boolean
  }
  documents: {
    total: number
    byStatus: Record<string, number>
    published: number
  }
  index: {
    chunks: number | null
    chunkDocuments: number | null
    searchDocuments: number | null
    consistency: {
      inSync: boolean
      missing: string[]
      orphan: string[]
    }
    aliases: {
      chunk: ObservabilityAliasState | null
      document: ObservabilityAliasState | null
    }
  }
  graph: {
    nodes: number | null
    relationships: number | null
    labels: Record<string, number>
  }
  queues: Array<{
    queue: string
    ready: number
    unacked?: number
    consumers: number
    source?: string
  }>
  queueSource: string | null
  tasks: {
    last24h: { success: number; failed: number }
    failedRecent: ObservabilityTask[]
  }
  ai: {
    today: {
      calls: number
      tokens: number | null
      avgLatencyMs: number | null
    }
    scenes: Array<{
      scene: string
      calls: number
      tokens: number
      avgLatencyMs: number
    }>
  }
}

export interface ObservabilityQuality {
  days: number
  turns: number
  hitRate: number | null
  refusalRate: number | null
  rewriteRate: number | null
  webRate: number | null
  invalidCitationRate: number | null
  context: {
    turns: number
    degradedTurns: number
    degradedRate: number | null
    avgTokens: number
  }
  compression: { avgSavedTokens: number }
  retrievalCache: {
    hits: number
    misses: number
    hitRate: number | null
  }
  avgCitations: number
  calls: number
  avgTokens: number
  avgLatencyMs: number
  p95LatencyMs: number | null
  downRate: number | null
  feedback: { up: number; down: number }
  recentNegative: Array<{
    question: string
    reason: string | null
    createdAt: string
  }>
  verdicts: ObservabilityVerdict[]
}

export interface ObservabilityTraceMeta {
  intent?: string | null
  gradeOk?: boolean | null
  refused?: boolean | null
  retrieved?: number | null
  rewriteCount?: number | null
  invalidCitations?: number | null
  graphUsed?: boolean | null
  webUsed?: boolean | null
  citations?: number | null
  hitTitles: string[]
  retrieves?: Array<{
    query: string
    retried: boolean
    hits: number
    gradeOk: boolean
  }> | null
}

export interface ObservabilityTrace {
  traceId: string
  endedAt: string | null
  sessionId: string | null
  question: string | null
  answer: string | null
  meta: ObservabilityTraceMeta | null
  feedback: { rating: number; reason: string | null } | null
  diagnosis: {
    level: 'good' | 'warn' | 'bad'
    summary: string
    issues: string[]
    actions: string[]
    needsAction: 'none' | 'optional' | 'required'
  } | null
  totalMs: number | null
  prepMs: number | null
  spans: Array<{
    name: string
    latencyMs: number
    ok: boolean
    detail: string | null
  }>
  calls: Array<{
    scene: string
    model: string
    promptTokens: number
    llmCalls: number | null
    promptTokensPeak: number | null
    completionTokens: number
    latencyMs: number
    ok: boolean
  }>
  verdicts: ObservabilityVerdict[]
}
