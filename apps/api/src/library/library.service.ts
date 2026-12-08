import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { InjectEntityManager } from "@nestjs/typeorm";
import { Model } from "mongoose";
import { EntityManager } from "typeorm";
import { AuthUser } from "../auth/auth-user.interface";
import {
  accessScopeFromUser,
  canReadLibrary,
  type LibraryAccessScope,
} from "./library-visibility";
import type { LibraryAccessPort } from "./library-access.port";
import { DocumentEntity } from "../document/entities/document.entity";
import { DocumentStatus } from "../document/document-status";
import {
  DocumentContent,
  DocumentContentDocument,
} from "../document/schemas/document-content.schema";
import { nextSnowflakeId } from "../common/snowflake-id";
import { PipelineOrchestrator } from "../pipeline/pipeline.orchestrator";
import { RedisService } from "../redis/redis.service";
import { RoleCode } from "../common/constants/roles";
import { LibraryEntity } from "./entities/library.entity";
import {
  CreateLibraryDto,
  UpdateLibraryDto,
} from "./dto/library.dto";

/** 存量文档迁移到的默认库；不允许删除 */
export const DEFAULT_LIBRARY_ID = "100000000000000001";

/** 可读范围缓存 TTL；库成员/公开性变更通过版本号立即失效 */
const SCOPE_CACHE_TTL_SECONDS = 60;
const SCOPE_VERSION_KEY = "kh:library:scope:version";

/**
 * 知识库服务
 *
 * <p>库是检索权限边界：可读 = 公开 ∪ 自己负责 ∪ 所在团队；管理员/审核员不受限。</p>
 * <p>库同时保存切分与检索参数，文档入库时按「文档快照 → 库配置 → 全局默认」取值。</p>
 */
@Injectable()
export class LibraryService implements LibraryAccessPort {
  private readonly logger = new Logger(LibraryService.name);

  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
    @InjectModel(DocumentContent.name)
    private readonly contentModel: Model<DocumentContentDocument>,
    private readonly redis: RedisService,
    private readonly pipeline: PipelineOrchestrator,
  ) {}

  /** 当前用户可读的库范围（带 Redis 缓存） */
  async readableScope(user?: AuthUser): Promise<LibraryAccessScope> {
    if (!user) return { unrestricted: false, ids: [], userId: "" };
    const access = accessScopeFromUser(user);
    if (access.unrestricted) {
      return { unrestricted: true, ids: [], userId: user.userId };
    }

    const teamKey = [...access.teamIds].sort().join(",");
    const version = await this.scopeVersion();
    const cacheKey = `kh:library:scope:${version}:${user.userId}:${teamKey}`;
    try {
      const cached = await this.redis.get(cacheKey);
      if (cached) return JSON.parse(cached) as LibraryAccessScope;
    } catch {
      // Redis 不可用时直接查库
    }

    const rows: Array<{ id: string }> = access.teamIds.length
      ? await this.em.query(
          `SELECT DISTINCT l.id::text AS id
           FROM kh_library l
           LEFT JOIN kh_library_team lt ON lt.library_id = l.id
           WHERE l.deleted = false
             AND (l.is_public = true OR l.owner_id = $1 OR lt.team_id = ANY($2::bigint[]))`,
          [user.userId, access.teamIds],
        )
      : await this.em.query(
          `SELECT id::text AS id FROM kh_library
           WHERE deleted = false AND (is_public = true OR owner_id = $1)`,
          [user.userId],
        );

    const scope: LibraryAccessScope = {
      unrestricted: false,
      ids: rows.map((row) => row.id),
      userId: user.userId,
    };
    try {
      await this.redis.set(
        cacheKey,
        JSON.stringify(scope),
        SCOPE_CACHE_TTL_SECONDS,
      );
    } catch {
      // 缓存失败不影响本次检索
    }
    return scope;
  }

  /** 库列表：只返回当前用户可读的库，并带上文档数 */
  async list(user: AuthUser) {
    const access = accessScopeFromUser(user);
    const qb = this.em
      .createQueryBuilder(LibraryEntity, "lib")
      .where("lib.deleted = false");

    if (!access.unrestricted) {
      const conds = ["lib.is_public = true", "lib.owner_id = :me"];
      const params: Record<string, unknown> = { me: user.userId };
      if (access.teamIds.length) {
        conds.push(
          "EXISTS (SELECT 1 FROM kh_library_team lt WHERE lt.library_id = lib.id AND lt.team_id IN (:...teamIds))",
        );
        params.teamIds = access.teamIds;
      }
      qb.andWhere(`(${conds.join(" OR ")})`, params);
    }

    const [items, counts, teamRows] = await Promise.all([
      qb
        .orderBy("lib.is_public", "DESC")
        .addOrderBy("lib.created_at", "DESC")
        .getMany(),
      this.documentCounts(),
      this.em.query(
        `SELECT library_id::text AS library_id, team_id::text AS team_id
         FROM kh_library_team`,
      ) as Promise<Array<{ library_id: string; team_id: string }>>,
    ]);

    const teamsByLibrary = new Map<string, string[]>();
    for (const row of teamRows) {
      const teams = teamsByLibrary.get(row.library_id) ?? [];
      teams.push(row.team_id);
      teamsByLibrary.set(row.library_id, teams);
    }

    return items.map((lib) => ({
      ...lib,
      teamIds: teamsByLibrary.get(lib.id) ?? [],
      documentCount: counts.get(lib.id) ?? 0,
      canManage: this.canManage(lib, user),
    }));
  }

  /** 库详情：可读即可看；管理入口按 canManage 控制 */
  async findOne(id: string, user: AuthUser) {
    const lib = await this.loadReadable(id, user);
    const [counts, teamIds] = await Promise.all([
      this.documentCounts(id),
      this.teamIdsFor(lib.id),
    ]);
    return {
      ...lib,
      teamIds,
      documentCount: counts.get(lib.id) ?? 0,
      canManage: this.canManage(lib, user),
    };
  }

  /** 新建库：创建人即负责人 */
  async create(dto: CreateLibraryDto, user: AuthUser) {
    const teamIds = this.normalizeTeamIds(dto.teamIds, dto.teamId);
    const lib = this.em.create(LibraryEntity, {
      id: nextSnowflakeId(),
      name: dto.name,
      description: dto.description ?? null,
      ownerId: user.userId,
      teamId: teamIds[0] ?? null,
      isPublic: dto.isPublic ?? false,
      chunkStrategy: dto.chunkStrategy ?? "fixed",
      chunkSize: dto.chunkSize ?? 512,
      chunkOverlap: dto.chunkOverlap ?? 64,
      retrievalTopK: dto.retrievalTopK ?? 5,
      retrievalMinScore: dto.retrievalMinScore ?? 0.4,
      rerankEnabled: dto.rerankEnabled ?? true,
      rebuildStatus: "idle",
      lastRebuiltAt: null,
      createBy: user.userId,
      updateBy: user.userId,
      deleted: false,
    });
    const saved = await this.em.save(lib);
    await this.syncTeams(saved.id, teamIds);
    await this.bumpScopeVersion();
    this.logger.log(`知识库已创建：id=${saved.id}, name=${saved.name}`);
    return saved;
  }

  /** 更新库；切分参数变化时提示需要手动重建（不自动重建） */
  async update(id: string, dto: UpdateLibraryDto, user: AuthUser) {
    const lib = await this.loadManageable(id, user);
    const oldChunk = this.chunkSignature(lib);
    const teamIds =
      dto.teamIds !== undefined
        ? this.normalizeTeamIds(dto.teamIds)
        : dto.teamId !== undefined
          ? this.normalizeTeamIds(undefined, dto.teamId)
          : undefined;

    if (dto.name !== undefined) lib.name = dto.name;
    if (dto.description !== undefined) lib.description = dto.description;
    if (teamIds !== undefined) lib.teamId = teamIds[0] ?? null;
    if (dto.isPublic !== undefined) lib.isPublic = dto.isPublic;
    if (dto.chunkStrategy !== undefined) lib.chunkStrategy = dto.chunkStrategy;
    if (dto.chunkSize !== undefined) lib.chunkSize = dto.chunkSize;
    if (dto.chunkOverlap !== undefined) lib.chunkOverlap = dto.chunkOverlap;
    if (dto.retrievalTopK !== undefined) lib.retrievalTopK = dto.retrievalTopK;
    if (dto.retrievalMinScore !== undefined) {
      lib.retrievalMinScore = dto.retrievalMinScore;
    }
    if (dto.rerankEnabled !== undefined) lib.rerankEnabled = dto.rerankEnabled;
    lib.updateBy = user.userId;

    const saved = await this.em.save(lib);
    if (teamIds !== undefined) {
      await this.syncTeams(saved.id, teamIds);
    }
    await this.bumpScopeVersion();

    const needRebuild = oldChunk !== this.chunkSignature(saved);
    return { ...saved, needRebuild };
  }

  /**
   * 删除库：级联清理库内文档、向量块、图谱与互动数据。
   * 默认库不允许删除。
   */
  async remove(id: string, user: AuthUser) {
    const lib = await this.loadManageable(id, user);
    if (lib.id === DEFAULT_LIBRARY_ID) {
      throw new BadRequestException("默认知识库不允许删除");
    }

    const docs = await this.em.find(DocumentEntity, {
      where: { libraryId: lib.id, deleted: false },
    });
    const docIds = docs.map((doc) => doc.id);

    for (const docId of docIds) {
      try {
        await this.pipeline.removeDocumentIndexes(docId);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`删除库时清理索引失败：documentId=${docId}, ${message}`);
      }
    }

    if (docIds.length) {
      // 互动 / 版本 / 审核 / 分享 / 通知都按文档 ID 清理，避免留下孤儿数据
      await this.em.query(
        `DELETE FROM kh_favorite WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `DELETE FROM kh_document_like WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `DELETE FROM kh_comment WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `DELETE FROM kh_share WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `DELETE FROM kh_document_review WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `DELETE FROM kh_document_version WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `DELETE FROM kh_notification WHERE document_id = ANY($1::bigint[])`,
        [docIds],
      );
      await this.em.query(
        `UPDATE kh_document SET deleted = true, update_by = $2
         WHERE id = ANY($1::bigint[])`,
        [docIds, user.userId],
      );
      await this.contentModel.updateMany(
        { documentId: { $in: docIds } },
        { $set: { deleted: true } },
      );
    }

    lib.deleted = true;
    lib.updateBy = user.userId;
    await this.em.save(lib);
    await this.em.query(
      `DELETE FROM kh_library_team WHERE library_id = $1`,
      [lib.id],
    );
    await this.bumpScopeVersion();

    this.logger.log(
      `知识库已删除：id=${lib.id}, name=${lib.name}, documents=${docIds.length}`,
    );
    return { id: lib.id, deleted: true, documents: docIds.length };
  }

  /**
   * 触发整库重建：按库当前切分配置重新分块 → 嵌入 → 覆盖索引。
   * 后台执行，接口立即返回；状态写回 kh_library.rebuild_status。
   */
  async reindex(id: string, user: AuthUser) {
    const lib = await this.loadManageable(id, user);
    if (lib.rebuildStatus === "running") {
      throw new BadRequestException("该库正在重建，请稍后再试");
    }

    const docs = await this.em.find(DocumentEntity, {
      where: {
        libraryId: lib.id,
        status: DocumentStatus.Published,
        deleted: false,
      },
    });

    lib.rebuildStatus = "running";
    lib.updateBy = user.userId;
    await this.em.save(lib);

    void this.runReindex(lib.id, docs.map((doc) => doc.id));

    return {
      libraryId: lib.id,
      documents: docs.length,
      status: "running" as const,
    };
  }

  private async runReindex(libraryId: string, docIds: string[]) {
    let failed = 0;
    let build: Awaited<ReturnType<PipelineOrchestrator["beginIndexRebuild"]>>;
    try {
      build = await this.pipeline.beginIndexRebuild();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`整库重建无法创建新索引版本：${message}`);
      await this.em.update(
        LibraryEntity,
        { id: libraryId },
        { rebuildStatus: "failed", lastRebuiltAt: new Date() },
      );
      return;
    }

    for (const docId of docIds) {
      try {
        const rag = await this.pipeline.handleRagReindex(
          "BY_DOC_IDS",
          [docId],
          build.ragIndex,
        );
        if (rag.failed) {
          throw new Error(`RAG 索引失败 ${rag.failed}/${rag.total} 篇`);
        }
        // 文档级搜索索引也要补 libraryId，否则按库筛选会漏老文档
        await this.pipeline.handleSearchIndex(
          "INDEX",
          docId,
          build.searchIndex,
        );
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`整库重建失败：documentId=${docId}, ${message}`);
      }
    }

    if (!failed) {
      try {
        await build.commit();
      } catch (error) {
        failed += 1;
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`整库重建切换别名失败：${message}`);
        await build.abort();
      }
    } else {
      // 任何文档失败都不切别名，旧索引继续服务
      await build.abort();
    }

    await this.em.update(
      LibraryEntity,
      { id: libraryId },
      {
        rebuildStatus: failed ? "failed" : "done",
        lastRebuiltAt: new Date(),
      },
    );
    this.logger.log(
      `整库重建完成：libraryId=${libraryId}, docs=${docIds.length}, failed=${failed}`,
    );
  }

  /** 库维度文档数：不传 libraryId 时统计全部 { libraryId: count } */
  async documentCounts(libraryId?: string): Promise<Map<string, number>> {
    const rows: Array<{ library_id: string; count: string }> =
      await this.em.query(
        `SELECT library_id::text AS library_id, COUNT(*)::text AS count
         FROM kh_document
         WHERE deleted = false ${libraryId ? "AND library_id = $1" : ""}
         GROUP BY library_id`,
        libraryId ? [libraryId] : [],
      );
    return new Map(rows.map((row) => [row.library_id, Number(row.count)]));
  }

  /** 文档创建/移动前校验：库必须存在且当前用户可读 */
  async assertReadableLibrary(libraryId: string, user: AuthUser) {
    return this.loadReadable(libraryId, user);
  }

  /** 库存在性校验（不判断权限），供管线加载配置用 */
  async findById(id: string): Promise<LibraryEntity | null> {
    return this.em.findOne(LibraryEntity, {
      where: { id, deleted: false },
    });
  }

  private async loadReadable(
    id: string,
    user: AuthUser,
  ): Promise<LibraryEntity> {
    const lib = await this.em.findOne(LibraryEntity, {
      where: { id, deleted: false },
    });
    if (!lib) throw new NotFoundException(`知识库 ${id} 不存在`);

    const access = accessScopeFromUser(user);
    if (access.unrestricted) return lib;

    const teamIds = await this.teamIdsFor(lib.id);
    if (
      canReadLibrary(
        {
          id: lib.id,
          isPublic: lib.isPublic,
          ownerId: lib.ownerId,
          teamIds,
        },
        access,
      )
    ) {
      return lib;
    }
    throw new ForbiddenException("无权访问该知识库");
  }

  private async loadManageable(
    id: string,
    user: AuthUser,
  ): Promise<LibraryEntity> {
    const lib = await this.loadReadable(id, user);
    if (!this.canManage(lib, user)) {
      throw new ForbiddenException("只有库负责人或管理员可以修改该知识库");
    }
    return lib;
  }

  private canManage(lib: LibraryEntity, user: AuthUser): boolean {
    if (user.roles?.includes(RoleCode.ADMIN)) return true;
    return lib.ownerId === user.userId;
  }

  /** teamIds 优先；兼容旧的单 teamId 字段；去重并丢掉空值 */
  private normalizeTeamIds(
    teamIds?: string[] | null,
    teamId?: string | null,
  ): string[] {
    const values = teamIds?.length ? teamIds : teamId ? [teamId] : [];
    return [
      ...new Set(values.filter((value): value is string => Boolean(value))),
    ];
  }

  private async teamIdsFor(libraryId: string): Promise<string[]> {
    const rows: Array<{ team_id: string }> = await this.em.query(
      `SELECT team_id::text AS team_id FROM kh_library_team WHERE library_id = $1`,
      [libraryId],
    );
    return rows.map((row) => row.team_id);
  }

  private async syncTeams(
    libraryId: string,
    teamIds: string[],
  ): Promise<void> {
    await this.em.query(
      `DELETE FROM kh_library_team WHERE library_id = $1`,
      [libraryId],
    );
    if (!teamIds.length) return;

    const values = teamIds
      .map((_, index) => `($1, $${index + 2}::bigint)`)
      .join(", ");
    await this.em.query(
      `INSERT INTO kh_library_team (library_id, team_id) VALUES ${values}`,
      [libraryId, ...teamIds],
    );
  }

  /** 切分配置指纹：只有它变化才需要重建 */
  private chunkSignature(lib: LibraryEntity): string {
    return `${lib.chunkStrategy}:${lib.chunkSize}:${lib.chunkOverlap}`;
  }

  private async scopeVersion(): Promise<string> {
    try {
      return (await this.redis.get(SCOPE_VERSION_KEY)) ?? "0";
    } catch {
      return "0";
    }
  }

  /** 库成员 / 公开性变化后，让所有用户的可读范围缓存立即失效 */
  private async bumpScopeVersion(): Promise<void> {
    try {
      await this.redis.incr(SCOPE_VERSION_KEY);
    } catch {
      // Redis 不可用时依赖 TTL 过期
    }
  }
}
