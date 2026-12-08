/** 跨端共享的领域常量。后端与前端都从这里取，避免各写一份。 */

const RoleCode = Object.freeze({
  ADMIN: 'ROLE_ADMIN',
  REVIEWER: 'ROLE_REVIEWER',
  USER: 'ROLE_USER',
});

const PermissionCode = Object.freeze({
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

const ADMIN_OPERATION_PERMISSIONS = Object.freeze([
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

const PermissionType = Object.freeze({
  Menu: 1,
  Button: 2,
  Api: 3,
});

const DocumentStatus = Object.freeze({
  Draft: 0,
  Published: 1,
  Archived: 2,
  PendingReview: 3,
});

const DOCUMENT_STATUS_LABEL = Object.freeze({
  0: '草稿',
  1: '已发布',
  2: '已归档',
  3: '待审核',
});

/** 库可见性口径：公开 / 关联团队 / 仅负责人和管理员 */
const LibraryVisibility = Object.freeze({
  Public: 'public',
  Team: 'team',
  Owner: 'owner',
});

module.exports = {
  RoleCode,
  PermissionCode,
  ADMIN_OPERATION_PERMISSIONS,
  PermissionType,
  DocumentStatus,
  DOCUMENT_STATUS_LABEL,
  LibraryVisibility,
};
