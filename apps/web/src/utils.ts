import {
  DOCUMENT_STATUS_LABEL,
  DocumentStatus,
  RoleCode,
} from '@knowledge-hub/shared'
import type { AuthUser, CategoryNode, TeamItem, TeamTreeNode } from './types'

export const DOC_STATUS: Record<number, { label: string; color: string }> = {
  [DocumentStatus.Draft]: {
    label: DOCUMENT_STATUS_LABEL[DocumentStatus.Draft],
    color: 'default',
  },
  [DocumentStatus.Published]: {
    label: DOCUMENT_STATUS_LABEL[DocumentStatus.Published],
    color: 'success',
  },
  [DocumentStatus.Archived]: {
    label: DOCUMENT_STATUS_LABEL[DocumentStatus.Archived],
    color: 'warning',
  },
  [DocumentStatus.PendingReview]: {
    label: DOCUMENT_STATUS_LABEL[DocumentStatus.PendingReview],
    color: 'processing',
  },
}

export function formatTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function can(user: AuthUser | null, code: string) {
  if (!user) return false
  if (user.roles.includes(RoleCode.ADMIN)) return true
  return user.permissions.includes(code)
}

export function isAdmin(user: AuthUser | null) {
  return Boolean(user?.roles.includes(RoleCode.ADMIN))
}

export function isReviewer(user: AuthUser | null) {
  return Boolean(
    user?.roles.includes(RoleCode.ADMIN) ||
      user?.roles.includes(RoleCode.REVIEWER),
  )
}

/** 作者或管理员可改文档 */
export function canWriteDocument(
  user: AuthUser | null,
  doc: { authorId?: string | null },
) {
  if (!user) return false
  if (isAdmin(user)) return true
  return Boolean(doc.authorId && doc.authorId === user.userId)
}

export function visibilityMeta(doc: { libraryId?: string | null }) {
  if (doc.libraryId) return { label: '知识库', color: 'blue' as const }
  return { label: '默认库', color: 'default' as const }
}

export function flattenCategories(nodes: CategoryNode[], depth = 0): { id: string; name: string; label: string }[] {
  const out: { id: string; name: string; label: string }[] = []
  for (const node of nodes) {
    out.push({
      id: node.id,
      name: node.name,
      label: `${depth ? `${'—'.repeat(depth)} ` : ''}${node.name}`,
    })
    if (node.children?.length) out.push(...flattenCategories(node.children, depth + 1))
  }
  return out
}

export function flattenTeams(nodes: TeamTreeNode[] | unknown[]): TeamItem[] {
  const out: TeamItem[] = []
  const walk = (list: unknown[]) => {
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue
      const node = raw as TeamTreeNode
      if (node.id && node.teamName) out.push(node)
      if (Array.isArray(node.children) && node.children.length) walk(node.children)
    }
  }
  walk(nodes)
  return out
}

export function displayName(user: AuthUser | null) {
  if (!user) return '未登录'
  return user.realName?.trim() || user.username
}

/** ES 高亮只保留 em，避免 XSS */
export function safeHighlight(html?: string) {
  if (!html) return ''
  return html
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/&lt;em&gt;/g, '<em>')
    .replace(/&lt;\/em&gt;/g, '</em>')
}
