import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectEntityManager } from "@nestjs/typeorm";
import { EntityManager } from "typeorm";
import { nextSnowflakeId } from "../common/snowflake-id";
import { DocumentEntity } from "../document/entities/document.entity";
import { accessFromUser, canReadDocument } from "../document/document-access";
import { CategoryService } from "../category/category.service";
import { AuthUser } from "../auth/auth-user.interface";
import { DocumentCommentEntity } from "./entities/document-comment.entity";
import { DocumentFavoriteEntity } from "./entities/document-favorite.entity";
import { DocumentLikeEntity } from "./entities/document-like.entity";
import { AddCommentDto } from "./dto/comment.dto";

/**
 * 文档互动服务：点赞 / 收藏 / 评论
 *
 * <p>设计要点：</p>
 * <ol>
 *   <li>关系表记录"谁对哪篇做了什么"，文档表只存计数字段，列表查询不用聚合</li>
 *   <li>计数在同一事务内更新，避免关系表与计数不一致</li>
 *   <li>评论冗余 userName，列表渲染不逐条查用户表</li>
 * </ol>
 */
@Injectable()
export class SocialService {
  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
    private readonly categoryService: CategoryService,
  ) {}

  /** 点赞开关，返回最新状态与总数 */
  async toggleLike(documentId: string, user: AuthUser) {
    const doc = await this.getReadableDocument(documentId, user);

    const existing = await this.em.findOne(DocumentLikeEntity, {
      where: { documentId, userId: user.userId },
    });

    if (existing) {
      await this.em.delete(DocumentLikeEntity, { id: existing.id });
      await this.em.decrement(DocumentEntity, { id: doc.id }, "likeCount", 1);
      if (doc.likeCount > 0) doc.likeCount -= 1;
      return { liked: false, likeCount: Math.max(0, doc.likeCount) };
    }

    await this.em.insert(DocumentLikeEntity, {
      id: nextSnowflakeId(),
      documentId,
      userId: user.userId,
    });
    await this.em.increment(DocumentEntity, { id: doc.id }, "likeCount", 1);
    return { liked: true, likeCount: doc.likeCount + 1 };
  }

  /** 收藏开关，返回最新状态与总数 */
  async toggleFavorite(documentId: string, user: AuthUser) {
    const doc = await this.getReadableDocument(documentId, user);

    const existing = await this.em.findOne(DocumentFavoriteEntity, {
      where: { documentId, userId: user.userId },
    });

    if (existing) {
      await this.em.delete(DocumentFavoriteEntity, { id: existing.id });
      await this.em.decrement(
        DocumentEntity,
        { id: doc.id },
        "favouriteCount",
        1,
      );
      if (doc.favouriteCount > 0) doc.favouriteCount -= 1;
      return {
        favorited: false,
        favouriteCount: Math.max(0, doc.favouriteCount),
      };
    }

    await this.em.insert(DocumentFavoriteEntity, {
      id: nextSnowflakeId(),
      documentId,
      userId: user.userId,
    });
    await this.em.increment(
      DocumentEntity,
      { id: doc.id },
      "favouriteCount",
      1,
    );
    return {
      favorited: true,
      favouriteCount: doc.favouriteCount + 1,
    };
  }

  /** 我的收藏（分页，按收藏时间倒序） */
  async listFavorites(user: AuthUser, page = 1, pageSize = 20) {
    const [rows, total] = await this.em.findAndCount(DocumentFavoriteEntity, {
      where: { userId: user.userId },
      order: { createdAt: "DESC" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const documentIds = rows.map((r) => r.documentId);
    if (!documentIds.length) return { items: [], total, page, pageSize };

    const docs = await this.em.find(DocumentEntity, {
      where: documentIds.map((id) => ({ id, deleted: false })),
    });

    const categoryNames = await this.categoryService.nameMap(
      docs.map((d) => d.categoryId),
    );

    const byId = new Map(docs.map((d) => [d.id, d]));
    const items = documentIds
      .map((id) => byId.get(id))
      .filter((d): d is DocumentEntity => Boolean(d))
      .map((d) => ({
        ...d,
        categoryName: d.categoryId
          ? (categoryNames.get(d.categoryId) ?? null)
          : null,
        favorited: true,
      }));

    return { items, total, page, pageSize };
  }

  /** 评论列表（正序，便于按楼层阅读） */
  async listComments(documentId: string, user: AuthUser) {
    await this.getReadableDocument(documentId, user);
    return this.em.find(DocumentCommentEntity, {
      where: { documentId, deleted: false },
      order: { createdAt: "ASC" },
    });
  }

  /** 新增评论，同步文档 comment_count */
  async addComment(documentId: string, dto: AddCommentDto, user: AuthUser) {
    const content = dto.content?.trim();
    if (!content) throw new BadRequestException("评论内容不能为空");

    const doc = await this.getReadableDocument(documentId, user);

    const comment = this.em.create(DocumentCommentEntity, {
      id: nextSnowflakeId(),
      documentId,
      userId: user.userId,
      userName: user.realName ?? user.username,
      content,
      parentId: dto.parentId ?? null,
      deleted: false,
    });
    const saved = await this.em.save(comment);
    await this.em.increment(DocumentEntity, { id: doc.id }, "commentCount", 1);

    return { comment: saved, commentCount: doc.commentCount + 1 };
  }

  /** 删除评论：作者本人或管理员 */
  async removeComment(documentId: string, commentId: string, user: AuthUser) {
    const comment = await this.em.findOne(DocumentCommentEntity, {
      where: { id: commentId, documentId, deleted: false },
    });
    if (!comment) throw new NotFoundException("评论不存在");

    const isOwner = comment.userId === user.userId;
    const isAdmin = user.roles.includes("ROLE_ADMIN");
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException("只能删除自己的评论");
    }

    comment.deleted = true;
    await this.em.save(comment);
    await this.em.decrement(
      DocumentEntity,
      { id: documentId },
      "commentCount",
      1,
    );

    const doc = await this.em.findOne(DocumentEntity, {
      where: { id: documentId, deleted: false },
    });
    return { commentCount: Math.max(0, doc?.commentCount ?? 0) };
  }

  /** 当前用户对文档的点赞/收藏状态（详情页初始化按钮用） */
  async flags(documentId: string, userId: string) {
    const [like, favorite] = await Promise.all([
      this.em.findOne(DocumentLikeEntity, { where: { documentId, userId } }),
      this.em.findOne(DocumentFavoriteEntity, {
        where: { documentId, userId },
      }),
    ]);
    return { liked: Boolean(like), favorited: Boolean(favorite) };
  }

  private async getReadableDocument(documentId: string, user: AuthUser) {
    const doc = await this.em.findOne(DocumentEntity, {
      where: { id: documentId, deleted: false },
    });
    if (!doc) throw new NotFoundException(`Document ${documentId} not found`);
    if (!canReadDocument(doc, accessFromUser(user))) {
      throw new ForbiddenException("无权访问该文档");
    }
    return doc;
  }
}
