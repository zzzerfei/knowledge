import { DocumentEntity } from '../document/entities/document.entity';
import { DocumentReviewEntity } from '../document/entities/document-review.entity';
import { LibraryEntity } from '../library/entities/library.entity';
import { UserEntity } from '../user/entities/user.entity';
import { RoleEntity } from '../user/entities/role.entity';
import { UserRoleEntity } from '../user/entities/user-role.entity';
import { PermissionEntity } from '../user/entities/permission.entity';
import { RolePermissionEntity } from '../user/entities/role-permission.entity';
import { UserPermissionEntity } from '../user/entities/user-permission.entity';
import { TeamEntity } from '../team/entities/team.entity';
import { TeamMemberEntity } from '../team/entities/team-member.entity';
import { AiSessionEntity } from '../ai/entities/ai-session.entity';
import { AiMessageEntity } from '../ai/entities/ai-message.entity';
import { AiFeedbackEntity } from '../ai/entities/ai-feedback.entity';
import { EvalCaseEntity } from '../ai/entities/eval-case.entity';

/** Nest 运行时和 TypeORM CLI 共用，避免两边实体列表漂移 */
export const DATABASE_ENTITIES = [
  DocumentEntity,
  DocumentReviewEntity,
  LibraryEntity,
  UserEntity,
  RoleEntity,
  UserRoleEntity,
  PermissionEntity,
  RolePermissionEntity,
  UserPermissionEntity,
  TeamEntity,
  TeamMemberEntity,
  AiSessionEntity,
  AiMessageEntity,
  AiFeedbackEntity,
  EvalCaseEntity,
];
