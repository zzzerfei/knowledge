import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectEntityManager } from "@nestjs/typeorm";
import { InjectModel } from "@nestjs/mongoose";
import { EntityManager } from "typeorm";
import { Model } from "mongoose";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { nextSnowflakeId } from "../common/snowflake-id";
import { DocumentEntity } from "../document/entities/document.entity";
import {
  DocumentContent,
  DocumentContentDocument,
} from "../document/schemas/document-content.schema";
import { canWriteDocument } from "../document/document-access";
import { AuthUser } from "../auth/auth-user.interface";
import { ShareEntity } from "./entities/share.entity";

/**
 * 分享服务
 *
 * <p>公开访问不依赖登录态，所以对外只暴露"短码 + 可选密码"，
 * 不暴露文档 ID，避免被枚举。</p>
 */
@Injectable()
export class ShareService {
  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
    @InjectModel(DocumentContent.name)
    private readonly contentModel: Model<DocumentContentDocument>,
  ) {}

  /** 创建分享链接 */
  async create(
    documentId: string,
    dto: { password?: string; expireDays?: number },
    user: AuthUser,
  ) {
    const doc = await this.getWritableDocument(documentId, user);

    const code = await this.generateUniqueCode();
    const expireAt =
      dto.expireDays && dto.expireDays > 0
        ? new Date(Date.now() + dto.expireDays * 24 * 60 * 60 * 1000)
        : null;

    const entity = this.em.create(ShareEntity, {
      id: nextSnowflakeId(),
      documentId: doc.id,
      code,
      passwordHash: dto.password?.trim()
        ? await bcrypt.hash(dto.password.trim(), 10)
        : null,
      expireAt,
      createdBy: user.userId,
      revoked: false,
    });
    const saved = await this.em.save(entity);
    return this.toView(saved);
  }

  /** 某文档的分享列表（只有作者/管理员能看） */
  async list(documentId: string, user: AuthUser) {
    await this.getWritableDocument(documentId, user);
    const rows = await this.em.find(ShareEntity, {
      where: { documentId, revoked: false },
      order: { createdAt: "DESC" },
    });
    return rows.map((r) => this.toView(r));
  }

  /** 撤销分享（软撤销，保留记录便于审计） */
  async revoke(documentId: string, shareId: string, user: AuthUser) {
    await this.getWritableDocument(documentId, user);
    const share = await this.em.findOne(ShareEntity, {
      where: { id: shareId, documentId },
    });
    if (!share) throw new NotFoundException("分享链接不存在");
    share.revoked = true;
    await this.em.save(share);
    return { id: shareId };
  }

  /** 公开预览：只返回标题与是否需要密码，不返回正文 */
  async preview(code: string) {
    const share = await this.getActiveShare(code);
    const doc = await this.getDocument(share.documentId);
    return {
      code: share.code,
      title: doc.title,
      needPassword: Boolean(share.passwordHash),
      expireAt: share.expireAt ?? null,
    };
  }

  /** 公开访问：校验密码后返回正文 */
  async access(code: string, password?: string) {
    const share = await this.getActiveShare(code);
    if (share.passwordHash) {
      if (!password?.trim()) {
        throw new ForbiddenException("该分享需要访问密码");
      }
      const ok = await bcrypt.compare(password.trim(), share.passwordHash);
      if (!ok) throw new ForbiddenException("访问密码错误");
    }

    const doc = await this.getDocument(share.documentId);
    const contentDoc = await this.contentModel
      .findOne({ _id: doc.contentId, deleted: false })
      .lean();

    return {
      title: doc.title,
      summary: doc.summary ?? null,
      content: contentDoc?.content ?? "",
      expireAt: share.expireAt ?? null,
    };
  }

  private async getActiveShare(code: string) {
    const share = await this.em.findOne(ShareEntity, { where: { code } });
    if (!share || share.revoked) {
      throw new NotFoundException("分享链接不存在或已失效");
    }
    if (share.expireAt && share.expireAt.getTime() < Date.now()) {
      throw new BadRequestException("分享链接已过期");
    }
    return share;
  }

  private async getDocument(documentId: string) {
    const doc = await this.em.findOne(DocumentEntity, {
      where: { id: documentId, deleted: false },
    });
    if (!doc) throw new NotFoundException("文档不存在");
    return doc;
  }

  private async getWritableDocument(documentId: string, user: AuthUser) {
    const doc = await this.getDocument(documentId);
    if (!canWriteDocument(doc, user)) {
      throw new ForbiddenException("无权分享该文档");
    }
    return doc;
  }

  private async generateUniqueCode() {
    for (let i = 0; i < 5; i++) {
      const code = randomBytes(4).toString("hex");
      const exists = await this.em.findOne(ShareEntity, { where: { code } });
      if (!exists) return code;
    }
    throw new BadRequestException("生成分享码失败，请重试");
  }

  private toView(share: ShareEntity) {
    return {
      id: share.id,
      documentId: share.documentId,
      code: share.code,
      needPassword: Boolean(share.passwordHash),
      expireAt: share.expireAt ?? null,
      createdAt: share.createdAt,
    };
  }
}
