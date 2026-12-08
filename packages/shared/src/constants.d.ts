export declare const RoleCode: {
  readonly ADMIN: 'ROLE_ADMIN';
  readonly REVIEWER: 'ROLE_REVIEWER';
  readonly USER: 'ROLE_USER';
};

export type RoleCodeValue = (typeof RoleCode)[keyof typeof RoleCode];

export declare const PermissionCode: {
  readonly documentList: 'document:list';
  readonly documentCreate: 'document:create';
  readonly documentEdit: 'document:edit';
  readonly documentDelete: 'document:delete';
  readonly documentReview: 'document:review';
  readonly search: 'search';
  readonly feedbackManage: 'feedback:manage';
  readonly evalManage: 'eval:manage';
  readonly systemUser: 'system:user';
  readonly systemRole: 'system:role';
  readonly systemPermission: 'system:permission';
  readonly systemPermissionCreate: 'system:permission:create';
  readonly systemPermissionEdit: 'system:permission:edit';
  readonly systemPermissionDelete: 'system:permission:delete';
  readonly systemTeam: 'system:team';
  readonly systemStatistics: 'system:statistics';
  readonly systemSettings: 'system:settings';
  readonly documentCategory: 'document:category';
  readonly documentCategoryQuery: 'document:category:query';
  readonly documentTag: 'document:tag';
  readonly documentVersion: 'document:version';
};

export type PermissionCodeValue =
  (typeof PermissionCode)[keyof typeof PermissionCode];

export declare const ADMIN_OPERATION_PERMISSIONS: readonly string[];

export declare enum PermissionType {
  Menu = 1,
  Button = 2,
  Api = 3,
}

export declare enum DocumentStatus {
  Draft = 0,
  Published = 1,
  Archived = 2,
  PendingReview = 3,
}

export declare const DOCUMENT_STATUS_LABEL: Record<DocumentStatus, string>;

export declare const LibraryVisibility: {
  readonly Public: 'public';
  readonly Team: 'team';
  readonly Owner: 'owner';
};

export type LibraryVisibilityValue =
  (typeof LibraryVisibility)[keyof typeof LibraryVisibility];
