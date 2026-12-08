import {
  ADMIN_OPERATION_PERMISSIONS,
  PermissionCode,
  PermissionType,
} from '@knowledge-hub/shared';
import { RoleCode } from './roles';

export { ADMIN_OPERATION_PERMISSIONS, PermissionCode, PermissionType };
export const ADMIN_ROLES = [RoleCode.ADMIN] as const;
