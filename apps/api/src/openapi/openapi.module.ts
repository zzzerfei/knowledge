import { Module } from '@nestjs/common';
import { AdminFeedbackController } from '../ai/admin-feedback.controller';
import { AiFeedbackController } from '../ai/ai-feedback.controller';
import { AiFeedbackService } from '../ai/ai-feedback.service';
import { AiChatService } from '../ai/ai-chat.service';
import { AiController } from '../ai/ai.controller';
import { AiStreamService } from '../ai/ai-stream.service';
import { ChatSessionService } from '../ai/chat-session.service';
import { HybridRetrievalService } from '../ai/hybrid-retrieval.service';
import { AppController } from '../app.controller';
import { AppService } from '../app.service';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { DocumentController } from '../document/document.controller';
import { DocumentReviewService } from '../document/document-review.service';
import { DocumentService } from '../document/document.service';
import { GraphController } from '../graph/graph.controller';
import { HealthController } from '../health/health.controller';
import { HealthService } from '../health/health.service';
import { LIBRARY_ACCESS_PORT } from '../library/library-access.port';
import { LibraryController } from '../library/library.controller';
import { LibraryService } from '../library/library.service';
import { ObservabilityController } from '../observability/observability.controller';
import { ObservabilityService } from '../observability/observability.service';
import { GraphBuildService } from '../pipeline/graph-build.service';
import { SearchIndexService } from '../pipeline/search-index.service';
import { SearchController } from '../search/search.controller';
import { TeamController } from '../team/team.controller';
import { TeamService } from '../team/team.service';
import { PermissionController } from '../user/permission.controller';
import { PermissionService } from '../user/permission.service';
import { RoleController } from '../user/role.controller';
import { RoleService } from '../user/role.service';
import { UserController } from '../user/user.controller';
import { UserService } from '../user/user.service';

/**
 * 只用于生成 OpenAPI 的轻量应用：不连 PG / ES / Mongo / MQ。
 *
 * <p>controller 的构造依赖用空对象替身，Swagger 只读取路由和 DTO 元数据。</p>
 */
@Module({
  controllers: [
    AppController,
    LibraryController,
    DocumentController,
    SearchController,
    AiController,
    AiFeedbackController,
    AdminFeedbackController,
    GraphController,
    HealthController,
    ObservabilityController,
    AuthController,
    TeamController,
    UserController,
    RoleController,
    PermissionController,
  ],
  providers: [
    { provide: AppService, useValue: {} },
    { provide: LibraryService, useValue: {} },
    { provide: DocumentService, useValue: {} },
    { provide: DocumentReviewService, useValue: {} },
    { provide: SearchIndexService, useValue: {} },
    { provide: LIBRARY_ACCESS_PORT, useValue: {} },
    { provide: AiChatService, useValue: {} },
    { provide: AiStreamService, useValue: {} },
    { provide: HybridRetrievalService, useValue: {} },
    { provide: ChatSessionService, useValue: {} },
    { provide: AiFeedbackService, useValue: {} },
    { provide: GraphBuildService, useValue: {} },
    { provide: HealthService, useValue: {} },
    { provide: ObservabilityService, useValue: {} },
    { provide: AuthService, useValue: {} },
    { provide: TeamService, useValue: {} },
    { provide: UserService, useValue: {} },
    { provide: RoleService, useValue: {} },
    { provide: PermissionService, useValue: {} },
  ],
})
export class OpenApiModule {}
