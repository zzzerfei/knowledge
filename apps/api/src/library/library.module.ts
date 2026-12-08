import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import {
  DocumentContent,
  DocumentContentSchema,
} from "../document/schemas/document-content.schema";
import { PipelineModule } from "../pipeline/pipeline.module";
import { LibraryController } from "./library.controller";
import { LibraryService } from "./library.service";
import { LIBRARY_ACCESS_PORT } from "./library-access.port";

/**
 * 知识库模块
 * - 库 CRUD 与权限边界
 * - 整库重建（复用 PipelineOrchestrator 的分块 / 嵌入）
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DocumentContent.name, schema: DocumentContentSchema },
    ]),
    PipelineModule,
  ],
  controllers: [LibraryController],
  providers: [
    LibraryService,
    { provide: LIBRARY_ACCESS_PORT, useExisting: LibraryService },
  ],
  exports: [LibraryService, LIBRARY_ACCESS_PORT],
})
export class LibraryModule {}
