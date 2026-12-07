import { Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import {
  DocumentContent,
  DocumentContentSchema,
} from "../document/schemas/document-content.schema";
import { VersionController } from "./version.controller";
import { VersionService } from "./version.service";

/** 版本模块：历史快照与回滚 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: DocumentContent.name, schema: DocumentContentSchema },
    ]),
  ],
  controllers: [VersionController],
  providers: [VersionService],
  exports: [VersionService],
})
export class VersionModule {}
