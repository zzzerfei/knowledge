import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import {
  DocumentContent,
  DocumentContentSchema,
} from "../document/schemas/document-content.schema";
import { PipelineModule } from "../pipeline/pipeline.module";
import { LibraryController } from "./library.controller";
import { LibraryService } from "./library.service";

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
  providers: [LibraryService],
  exports: [LibraryService],
})
export class LibraryModule {}
