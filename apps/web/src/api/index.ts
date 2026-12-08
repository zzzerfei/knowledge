import { del, get, patch, post, put, request } from './client'
import type {
  AdminFeedbackDetail,
  AdminFeedbackItem,
  AiTrendItem,
  CategoryNode,
  ChatMessage,
  EvalCaseItem,
  FeedbackItem,
  ChatResult,
  ChatSession,
  ChunkHit,
  CommentItem,
  DocumentItem,
  DocumentVersion,
  LibraryItem,
  NotificationItem,
  ObservabilityGap,
  ObservabilityOverview,
  ObservabilityQuality,
  ObservabilityTask,
  ObservabilityTrace,
  ShareDocument,
  ShareLink,
  SharePreview,
  GraphEdge,
  GraphHit,
  GraphOverview,
  GraphNode,
  LoginResult,
  PageResult,
  PermissionNode,
  ReviewTask,
  RoleItem,
  SearchHit,
  TeamItem,
  TeamTreeNode,
  UserStats,
  UserVO,
} from '../types'

export const authApi = {
  login: (username: string, password: string) =>
    post<LoginResult>('/auth/login', { username, password }),
  me: () => get<import('../types').AuthUser>('/auth/me'),
  logout: () => post<{ message: string }>('/auth/logout'),
}

export const documentApi = {
  list: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params.set(k, String(v))
    }
    const qs = params.toString()
    return get<PageResult<DocumentItem>>(`/documents${qs ? `?${qs}` : ''}`)
  },
  get: (id: string) => get<DocumentItem>(`/documents/${id}`),
  create: (body: Record<string, unknown>) => post<DocumentItem>('/documents', body),
  update: (id: string, body: Record<string, unknown>) =>
    patch<DocumentItem>(`/documents/${id}`, body),
  remove: (id: string) => del<{ affected?: number }>(`/documents/${id}`),
  publish: (id: string) => put<DocumentItem>(`/documents/${id}/publish`),
  archive: (id: string) => put<DocumentItem>(`/documents/${id}/archive`),
  saveDraft: (id: string) => put<DocumentItem>(`/documents/${id}/save-draft`),
  uploadParse: (form: FormData) =>
    request<{ documentId: string; title: string; status: number }>('/documents/upload/parse', {
      method: 'POST',
      body: form,
    }),
  reviewTasks: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params.set(k, String(v))
    }
    const qs = params.toString()
    return get<PageResult<ReviewTask>>(`/documents/reviews/tasks${qs ? `?${qs}` : ''}`)
  },
  pendingCount: () => get<number>('/documents/reviews/tasks/pending-count'),
  approve: (taskId: string, reviewComment?: string) =>
    post<DocumentItem>(`/documents/reviews/tasks/${taskId}/approve`, { reviewComment }),
  reject: (taskId: string, reviewComment: string) =>
    post<DocumentItem>(`/documents/reviews/tasks/${taskId}/reject`, { reviewComment }),
  toggleLike: (id: string) =>
    post<{ liked: boolean; likeCount: number }>(`/documents/${id}/likes`),
  toggleFavorite: (id: string) =>
    post<{ favorited: boolean; favouriteCount: number }>(`/documents/${id}/favorites`),
  comments: (id: string) => get<CommentItem[]>(`/documents/${id}/comments`),
  addComment: (id: string, content: string, parentId?: string) =>
    post<{ comment: CommentItem; commentCount: number }>(`/documents/${id}/comments`, {
      content,
      parentId,
    }),
  removeComment: (id: string, commentId: string) =>
    del<{ commentCount: number }>(`/documents/${id}/comments/${commentId}`),
  shares: (id: string) => get<ShareLink[]>(`/documents/${id}/shares`),
  createShare: (id: string, body: { password?: string; expireDays?: number }) =>
    post<ShareLink>(`/documents/${id}/shares`, body),
  revokeShare: (id: string, shareId: string) =>
    del<{ id: string }>(`/documents/${id}/shares/${shareId}`),
  versions: (id: string) => get<DocumentVersion[]>(`/documents/${id}/versions`),
  restoreVersion: (id: string, versionId: string) =>
    post<DocumentItem>(`/documents/${id}/versions/${versionId}/restore`),
}

export const libraryApi = {
  list: () => get<LibraryItem[]>('/libraries'),
  get: (id: string) => get<LibraryItem>(`/libraries/${id}`),
  create: (body: Record<string, unknown>) =>
    post<LibraryItem>('/libraries', body),
  update: (id: string, body: Record<string, unknown>) =>
    patch<LibraryItem>(`/libraries/${id}`, body),
  remove: (id: string) =>
    del<{ id: string; deleted: boolean; documents: number }>(`/libraries/${id}`),
  reindex: (id: string) =>
    post<{ libraryId: string; documents: number; status: string }>(
      `/libraries/${id}/reindex`,
    ),
}

export const categoryApi = {
  tree: () => get<CategoryNode[]>('/categories/tree'),
  create: (body: { name: string; parentId?: string; sort?: number; description?: string }) =>
    post<CategoryNode>('/categories', body),
  update: (id: string, body: { name?: string; parentId?: string; sort?: number; description?: string }) =>
    put<CategoryNode>(`/categories/${id}`, body),
  remove: (id: string) => del<{ id: string }>(`/categories/${id}`),
}

export const favoriteApi = {
  list: (page = 1, pageSize = 20) =>
    get<PageResult<DocumentItem>>(`/favorites?page=${page}&pageSize=${pageSize}`),
}

export const shareApi = {
  preview: (code: string) => get<SharePreview>(`/shares/${code}`),
  access: (code: string, password?: string) =>
    post<ShareDocument>(`/shares/${code}/access`, { password }),
}

export const searchApi = {
  search: (body: {
    keyword: string
    page?: number
    pageSize?: number
    categoryId?: string
    libraryId?: string
    authorId?: string
  }) => post<PageResult<SearchHit>>('/search', body),
}

export const aiApi = {
  chat: (content: string, topK = 5, sessionId?: string) =>
    post<ChatResult>('/ai/chat', { content, topK, sessionId }),
  ragSearch: (query: string, topK = 8) => post<ChunkHit[]>('/rag/search', { query, topK }),
  sessions: (page = 1, pageSize = 50) =>
    get<PageResult<ChatSession>>(`/ai/sessions?page=${page}&pageSize=${pageSize}`),
  createSession: () => post<ChatSession>('/ai/sessions', {}),
  messages: (id: string) => get<ChatMessage[]>(`/ai/sessions/${id}/messages`),
  renameSession: (id: string, title: string) =>
    patch<ChatSession>(`/ai/sessions/${id}`, { title }),
  removeSession: (id: string) => del<{ message: string }>(`/ai/sessions/${id}`),
}

export const feedbackApi = {
  list: (sessionId: string) =>
    get<FeedbackItem[]>(`/ai/sessions/${sessionId}/feedback`),
  upsert: (messageId: string, rating: 1 | -1, reason?: string) =>
    put<FeedbackItem>(`/ai/messages/${messageId}/feedback`, { rating, reason }),
  remove: (messageId: string) =>
    del<{ messageId: string; rating: null }>(
      `/ai/messages/${messageId}/feedback`,
    ),
}

function queryString(query: Record<string, string | number | undefined>) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, String(value))
  }
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

export const adminFeedbackApi = {
  page: (query: Record<string, string | number | undefined>) =>
    get<PageResult<AdminFeedbackItem>>(`/admin/feedback${queryString(query)}`),
  get: (id: string) => get<AdminFeedbackDetail>(`/admin/feedback/${id}`),
  triage: (
    id: string,
    body: { status: 'open' | 'triaged' | 'dismissed'; adminNote?: string },
  ) => patch<AdminFeedbackDetail>(`/admin/feedback/${id}`, body),
  promote: (
    id: string,
    body: {
      answerable: boolean
      goldDocTitles?: string[]
      keyPoints?: string[]
      mustNotContain?: string[]
    },
  ) => post<EvalCaseItem>(`/admin/feedback/${id}/promote`, body),
  cases: (page = 1, pageSize = 20) =>
    get<PageResult<EvalCaseItem>>(
      `/admin/eval-cases?page=${page}&pageSize=${pageSize}`,
    ),
}

export const graphApi = {
  overview: (query: {
    keyword?: string
    entityType?: string
    from?: string
    to?: string
    docLimit?: number
  }) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params.set(k, String(v))
    }
    const qs = params.toString()
    return get<GraphOverview>(`/graph/overview${qs ? `?${qs}` : ''}`)
  },
  search: (keyword: string, limit = 50) => {
    const params = new URLSearchParams({ keyword, limit: String(limit) })
    return get<GraphHit[]>(`/graph/search?${params}`)
  },
  nodes: (type?: string, limit = 80) => {
    const params = new URLSearchParams({ limit: String(limit) })
    if (type) params.set('type', type)
    return get<GraphNode[]>(`/graph/nodes?${params}`)
  },
  edges: (limit = 120) => get<GraphEdge[]>(`/graph/edges?limit=${limit}`),
}

export const observabilityApi = {
  overview: () =>
    get<ObservabilityOverview>('/admin/observability/overview'),
  libraries: () =>
    get<{ generatedAt: string; libraries: unknown[] }>(
      '/admin/observability/libraries',
    ),
  tasks: (query?: { status?: string; stage?: string; limit?: number }) => {
    const params = new URLSearchParams()
    if (query?.status) params.set('status', query.status)
    if (query?.stage) params.set('stage', query.stage)
    if (query?.limit) params.set('limit', String(query.limit))
    const qs = params.toString()
    return get<ObservabilityTask[]>(
      `/admin/observability/tasks${qs ? `?${qs}` : ''}`,
    )
  },
  lastTrace: () =>
    get<ObservabilityTrace | null>('/admin/observability/last-trace'),
  trace: (traceId: string) =>
    get<ObservabilityTrace | null>(
      `/admin/observability/trace/${encodeURIComponent(traceId)}`,
    ),
  quality: (days = 7) =>
    get<ObservabilityQuality | null>(
      `/admin/observability/quality?days=${days}`,
    ),
  gaps: (days = 7) =>
    get<ObservabilityGap[]>(`/admin/observability/gaps?days=${days}`),
  aiTrend: (days = 7) =>
    get<AiTrendItem[]>(`/admin/observability/ai-trend?days=${days}`),
  reindex: (
    documentIds: string[],
    stage: 'rag' | 'search' | 'kg' | 'all' = 'all',
  ) =>
    post<{ triggered: number; stage: string }>(
      '/admin/observability/reindex',
      { documentIds, stage },
    ),
  rollbackAliases: (target: 'chunk' | 'document' | 'both' = 'both') =>
    post<Record<string, { ok: boolean; error?: string }>>(
      '/admin/observability/aliases/rollback',
      { target },
    ),
}

export const userApi = {
  stats: () => get<UserStats>('/users/me/stats'),
  updateMe: (body: { realName?: string; email?: string; avatar?: string }) =>
    put<UserVO>('/users/me', body),
  changePassword: (oldPassword: string, newPassword: string) =>
    put<{ message: string }>('/users/password/change', { oldPassword, newPassword }),
  page: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params.set(k, String(v))
    }
    return get<PageResult<UserVO>>(`/users/page?${params}`)
  },
  create: (body: Record<string, unknown>) => post<UserVO>('/users', body),
  update: (id: string, body: Record<string, unknown>) => put<UserVO>(`/users/${id}`, body),
  remove: (id: string) => del<{ message: string }>(`/users/${id}`),
  resetPassword: (id: string, newPassword: string) =>
    put<{ message: string }>(`/users/${id}/password/reset`, { newPassword }),
  getRoles: (id: string) => get<{ userId: string; roleCodes: string[] }>(`/users/${id}/roles`),
  assignRoles: (id: string, roleCodes: string[]) =>
    put<{ userId: string; roleCodes: string[] }>(`/users/${id}/roles`, { roleCodes }),
}

export const roleApi = {
  list: () => get<RoleItem[]>('/roles/list'),
  create: (body: { roleName: string; roleCode: string; description?: string }) =>
    post<RoleItem>('/roles', body),
  update: (id: string, body: Record<string, unknown>) => put<RoleItem>(`/roles/${id}`, body),
  remove: (id: string) => del<{ message: string }>(`/roles/${id}`),
  permissions: (id: string) =>
    get<{ roleId: string; permissionIds: string[] }>(`/roles/${id}/permissions`),
  assignPermissions: (id: string, permissionIds: string[]) =>
    put<{ roleId: string; permissionIds: string[] }>(`/roles/${id}/permissions`, {
      permissionIds,
    }),
}

export const permissionApi = {
  tree: () => get<PermissionNode[]>('/permissions/tree'),
}

export const notificationApi = {
  list: (page = 1, pageSize = 20) =>
    get<PageResult<NotificationItem>>(`/notifications?page=${page}&pageSize=${pageSize}`),
  unreadCount: () => get<{ count: number }>('/notifications/unread-count'),
  markRead: (id: string) => post<NotificationItem>(`/notifications/${id}/read`),
  markAllRead: () => post<{ ok: boolean }>('/notifications/read-all'),
  broadcast: (body: { title: string; content: string; userIds?: string[] }) =>
    post<{ count: number }>('/notifications/broadcast', body),
}

export const teamApi = {
  page: (query: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params.set(k, String(v))
    }
    return get<PageResult<TeamItem>>(`/teams/page?${params}`)
  },
  tree: () => get<TeamTreeNode[]>('/teams/tree'),
  mine: () => get<TeamItem[]>('/teams/mine'),
  create: (body: Record<string, unknown>) => post<TeamItem>('/teams', body),
  update: (id: string, body: Record<string, unknown>) => put<TeamItem>(`/teams/${id}`, body),
  remove: (id: string) => del<{ message: string }>(`/teams/${id}`),
  members: (id: string) => get<unknown[]>(`/teams/${id}/members`),
  addMembers: (id: string, userIds: string[]) => post<unknown>(`/teams/${id}/members`, userIds),
  removeMembers: (id: string, userIds: string[]) =>
    del<unknown>(`/teams/${id}/members`, userIds),
}
