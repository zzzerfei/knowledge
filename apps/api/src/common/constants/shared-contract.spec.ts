import {
  DOCUMENT_STATUS_LABEL,
  DocumentStatus,
  LibraryVisibility,
  PermissionCode as SharedPermissionCode,
  RoleCode as SharedRoleCode,
} from '@knowledge-hub/shared';
import { RoleCode } from './roles';
import { PermissionCode } from './permissions';

describe('shared 跨端常量', () => {
  it('后端角色 / 权限码来自 shared', () => {
    expect(RoleCode).toBe(SharedRoleCode);
    expect(RoleCode.ADMIN).toBe('ROLE_ADMIN');
    expect(PermissionCode).toBe(SharedPermissionCode);
    expect(PermissionCode.feedbackManage).toBe('feedback:manage');
    expect(PermissionCode.evalManage).toBe('eval:manage');
  });

  it('文档状态与库可见性口径稳定', () => {
    expect(DocumentStatus.Draft).toBe(0);
    expect(DocumentStatus.Published).toBe(1);
    expect(DocumentStatus.Archived).toBe(2);
    expect(DocumentStatus.PendingReview).toBe(3);
    expect(DOCUMENT_STATUS_LABEL[DocumentStatus.PendingReview]).toBe('待审核');
    expect(LibraryVisibility).toEqual({
      Public: 'public',
      Team: 'team',
      Owner: 'owner',
    });
  });
});
