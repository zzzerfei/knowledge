import type { AuthUser } from '../auth/auth-user.interface';
import { RoleCode } from '../common/constants/roles';

/** 用户维度的库可见性上下文：谁、在哪些团队、是否不受限 */
export type LibraryUserScope = {
  unrestricted: boolean;
  userId: string;
  teamIds: string[];
};

/** 请求维度可读库集合：检索 / 文档搜索共用；unrestricted 时不加库过滤 */
export type LibraryAccessScope = {
  unrestricted: boolean;
  ids: string[];
  userId?: string;
};

/** 库的可见性字段：公开、负责人、关联团队（可多个） */
export type LibraryVisibilityRecord = {
  id: string;
  isPublic: boolean;
  ownerId?: string | null;
  teamIds: string[];
};

/** 检索过滤字段：kh_chunk 用 snake_case，kh_document 用 camelCase */
export type LibraryFilterFields = {
  libraryField?: string;
  authorField?: string;
  userId?: string;
};

/**
 * 当前用户的库可见性上下文。
 * 管理员 / 审核员不受库限制；匿名用户没有任何可读范围。
 */
export function accessScopeFromUser(user?: AuthUser): LibraryUserScope {
  if (!user) {
    return { unrestricted: false, userId: '', teamIds: [] };
  }
  const roles = user.roles ?? [];
  return {
    unrestricted:
      roles.includes(RoleCode.ADMIN) || roles.includes(RoleCode.REVIEWER),
    userId: user.userId,
    teamIds: user.teamIds ?? [],
  };
}

/** 库是否可读：公开 ∪ 负责人 ∪ 关联团队；管理员 / 审核员不受限 */
export function canReadLibrary(
  lib: LibraryVisibilityRecord,
  scope: LibraryUserScope,
): boolean {
  if (scope.unrestricted) return true;
  if (lib.isPublic) return true;
  if (lib.ownerId && lib.ownerId === scope.userId) return true;
  return lib.teamIds.some((teamId) => scope.teamIds.includes(teamId));
}

/**
 * 文档是否可读：可读库里的文档 ∪ 作者本人。
 * 作者例外只用于读；写 / 管理仍由库权限决定。
 */
export function canReadDocumentByLibrary(
  doc: { authorId?: string | null; libraryId?: string | null },
  scope: LibraryAccessScope,
): boolean {
  if (scope.unrestricted) return true;
  if (doc.authorId && doc.authorId === scope.userId) return true;
  return Boolean(doc.libraryId && scope.ids.includes(doc.libraryId));
}

/**
 * ES 可见性过滤：可读库 terms ∪ 作者本人 term，放进 filter 上下文只筛不打分。
 * 没有可读库也没有作者身份时返回空 terms，匹配不到任何文档。
 */
export function libraryVisibilityFilter(
  scope: LibraryAccessScope,
  fields: LibraryFilterFields = {},
): Record<string, unknown> | null {
  if (scope.unrestricted) return null;

  const libraryField = fields.libraryField ?? 'library_id';
  const authorField = fields.authorField;
  const userId = fields.userId ?? scope.userId;

  const should: Record<string, unknown>[] = [];
  if (scope.ids.length) {
    should.push({ terms: { [libraryField]: scope.ids } });
  }
  if (userId && authorField) {
    should.push({ term: { [authorField]: userId } });
  }

  if (!should.length) {
    return { terms: { [libraryField]: [] } };
  }
  if (should.length === 1) {
    return should[0];
  }
  return { bool: { should, minimum_should_match: 1 } };
}
