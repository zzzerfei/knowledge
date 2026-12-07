import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectEntityManager } from "@nestjs/typeorm";
import { InjectModel } from "@nestjs/mongoose";
import { EntityManager } from "typeorm";
import { Model } from "mongoose";
import { nextSnowflakeId } from "../common/snowflake-id";
import { DocumentEntity } from "../document/entities/document.entity";
import {
  DocumentContent,
  DocumentContentDocument,
} from "../document/schemas/document-content.schema";
import {
  accessFromUser,
  canReadDocument,
  canWriteDocument,
} from "../document/document-access";
import { AuthUser } from "../auth/auth-user.interface";
import { DocumentVersionEntity } from "./entities/document-version.entity";

/**
 * 文档版本服务
 *
 * <p>什么时候生成版本：正文真正发生变化时（update 接口），由 DocumentService 调用 snapshot。</p>
 * <p>为什么不在每次保存都存：只有正文变化才产生有价值的回滚点，纯元数据修改不需要。</p>
 */
@Injectable()
export class VersionService {
  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
    @InjectModel(DocumentContent.name)
    private readonly contentModel: Model<DocumentContentDocument>,
  ) {}

  /** 历史版本列表（倒序，不返回正文，避免列表接口过大） */
  async list(documentId: string, user: AuthUser) {
    await this.getReadableDocument(documentId, user);
    const rows = await this.em.find(DocumentVersionEntity, {
      where: { documentId },
      order: { version: "DESC" },
    });
    return rows.map((r) => ({
      id: r.id,
      documentId: r.documentId,
      version: r.version,
      title: r.title,
      summary: r.summary ?? null,
      wordCount: r.wordCount,
      createdAt: r.createdAt,
    }));
  }

  /**
   * 写入一个版本快照。
   * 版本号取当前最大值 +1，并发下由唯一性由业务上串行调用保证（同一文档的更新是串行的）。
   */
  async snapshot(params: {
    documentId: string;
    title: string;
    content: string;
    summary?: string | null;
    wordCount: number;
    createdBy: string;
  }) {
    const max = await this.em.findOne(DocumentVersionEntity, {
      where: { documentId: params.documentId },
      order: { version: "DESC" },
    });

    const entity = this.em.create(DocumentVersionEntity, {
      id: nextSnowflakeId(),
      documentId: params.documentId,
      version: (max?.version ?? 0) + 1,
      title: params.title,
      content: params.content,
      summary: params.summary ?? null,
      wordCount: params.wordCount,
      createdBy: params.createdBy,
    });
    return this.em.save(entity);
  }

  /** 回滚到指定版本：写回 Mongo 正文 + 更新元数据，并追加一条新版本记录 */
  async restore(documentId: string, versionId: string, user: AuthUser) {
    const doc = await this.getReadableDocument(documentId, user);
    if (!canWriteDocument(doc, user)) {
      throw new ForbiddenException("无权修改该文档");
    }

    const version = await this.em.findOne(DocumentVersionEntity, {
      where: { id: versionId, documentId },
    });
    if (!version) throw new NotFoundException("版本不存在");

    await this.contentModel.updateOne(
      { _id: doc.contentId, deleted: false },
      {
        $set: {
          content: version.content,
          contentLength: version.content.length,
          contentSummary: version.summary ?? version.content.slice(0, 200),
        },
        $inc: { version: 1 },
      },
    );

    doc.title = version.title;
    doc.summary = version.summary ?? null;
    doc.wordCount = version.wordCount;
    doc.updateBy = user.userId;
    const saved = await this.em.save(doc);

    // 回滚本身也是一次内容变更，追加快照，保证"历史不可变"
    await this.snapshot({
      documentId,
      title: version.title,
      content: version.content,
      summary: version.summary ?? null,
      wordCount: version.wordCount,
      createdBy: user.userId,
    });

    return { ...saved, content: version.content };
  }

  private async getReadableDocument(documentId: string, user: AuthUser) {
    const doc = await this.em.findOne(DocumentEntity, {
      where: { id: documentId, deleted: false },
    });
    if (!doc) throw new NotFoundException(`Document ${documentId} not found`);
    if (!canReadDocument(doc, accessFromUser(user))) {
      throw new ForbiddenException("无权查看该文档");
    }
    return doc;
  }
}
