/** ESM 入口（Vite / 浏览器侧）；CJS 入口给 Nest 运行时。 */

export const RoleCode = Object.freeze({
  ADMIN: 'ROLE_ADMIN',
  REVIEWER: 'ROLE_REVIEWER',
  USER: 'ROLE_USER',
});

export const PermissionCode = Object.freeze({
  documentList: 'document:list',
  documentCreate: 'document:create',
  documentEdit: 'document:edit',
  documentDelete: 'document:delete',
  documentReview: 'document:review',
  search: 'search',
  feedbackManage: 'feedback:manage',
  evalManage: 'eval:manage',
  systemUser: 'system:user',
  systemRole: 'system:role',
  systemPermission: 'system:permission',
  systemPermissionCreate: 'system:permission:create',
  systemPermissionEdit: 'system:permission:edit',
  systemPermissionDelete: 'system:permission:delete',
  systemTeam: 'system:team',
  systemStatistics: 'system:statistics',
  systemSettings: 'system:settings',
  documentCategory: 'document:category',
  documentCategoryQuery: 'document:category:query',
  documentTag: 'document:tag',
  documentVersion: 'document:version',
});

export const ADMIN_OPERATION_PERMISSIONS = Object.freeze([
  'document:list',
  'document:create',
  'document:edit',
  'document:delete',
  'document:review',
  'document:category',
  'document:category:query',
  'document:tag',
  'document:version',
  'search',
  'system:user',
  'system:role',
  'system:permission',
  'system:permission:create',
  'system:permission:edit',
  'system:permission:delete',
  'system:team',
  'system:statistics',
  'system:settings',
  'feedback:manage',
  'eval:manage',
]);

export const PermissionType = Object.freeze({
  Menu: 1,
  Button: 2,
  Api: 3,
});

export const DocumentStatus = Object.freeze({
  Draft: 0,
  Published: 1,
  Archived: 2,
  PendingReview: 3,
});

export const DOCUMENT_STATUS_LABEL = Object.freeze({
  0: '草稿',
  1: '已发布',
  2: '已归档',
  3: '待审核',
});

export const LibraryVisibility = Object.freeze({
  Public: 'public',
  Team: 'team',
  Owner: 'owner',
});
