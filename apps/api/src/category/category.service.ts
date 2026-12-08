import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { nextSnowflakeId } from '../common/snowflake-id';
import { DocumentEntity } from '../document/entities/document.entity';
import { CategoryEntity } from './entities/category.entity';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';

/** 前端树节点结构 */
export interface CategoryTreeNode {
  id: string;
  name: string;
  parentId: string;
  sort: number;
  description?: string | null;
  children: CategoryTreeNode[];
}

/**
 * 分类服务
 *
 * <p>为什么单独建表：分类是文档的组织维度，也是检索/列表的过滤条件。</p>
 * <p>存储为邻接表（parent_id），读取时一次查全量在内存建树，避免递归查库。</p>
 */
@Injectable()
export class CategoryService {
  constructor(
    @InjectEntityManager()
    private readonly em: EntityManager,
  ) {}

  /** 全量分类 → 树形结构（只含未删除节点） */
  async tree(): Promise<CategoryTreeNode[]> {
    const all = await this.em.find(CategoryEntity, {
      where: { deleted: false },
      order: { sort: 'ASC', createdAt: 'ASC' },
    });

    const nodes = new Map<string, CategoryTreeNode>();
    for (const c of all) {
      nodes.set(c.id, {
        id: c.id,
        name: c.name,
        parentId: c.parentId ?? '0',
        sort: c.sort,
        description: c.description ?? null,
        children: [],
      });
    }

    const roots: CategoryTreeNode[] = [];
    for (const node of nodes.values()) {
      const parent = nodes.get(node.parentId);
      // 父节点已删除时，把当前节点提升为根，避免整棵子树消失
      if (parent) {
        parent.children.push(node);
      } else {
        roots.push(node);
      }
    }
    return roots;
  }

  /** 扁平列表（编辑页下拉用） */
  async flat(): Promise<CategoryEntity[]> {
    return this.em.find(CategoryEntity, {
      where: { deleted: false },
      order: { sort: 'ASC', createdAt: 'ASC' },
    });
  }

  /** 按 ID 批量取名称，供文档列表回填 categoryName */
  async nameMap(ids: Array<string | null | undefined>) {
    const unique = Array.from(
      new Set(ids.filter((id): id is string => Boolean(id))),
    );
    if (!unique.length) return new Map<string, string>();
    const rows = await this.em.find(CategoryEntity, {
      where: unique.map((id) => ({ id, deleted: false })),
    });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  async create(dto: CreateCategoryDto): Promise<CategoryEntity> {
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('分类名称不能为空');

    const parentId = dto.parentId?.trim() || '0';
    if (parentId !== '0') {
      await this.assertExists(parentId);
    }
    await this.assertNameUnique(name, parentId, null);

    const entity = this.em.create(CategoryEntity, {
      id: nextSnowflakeId(),
      name,
      parentId,
      sort: dto.sort ?? 0,
      description: dto.description ?? null,
      deleted: false,
    });
    return this.em.save(entity);
  }

  async update(id: string, dto: UpdateCategoryDto): Promise<CategoryEntity> {
    const category = await this.assertExists(id);

    const parentId =
      dto.parentId !== undefined ? dto.parentId.trim() || '0' : category.parentId;
    if (parentId !== '0') {
      if (parentId === id) throw new BadRequestException('分类不能作为自己的父级');
      await this.assertExists(parentId);
      await this.assertNotDescendant(id, parentId);
    }

    const name = dto.name !== undefined ? dto.name.trim() : category.name;
    if (!name) throw new BadRequestException('分类名称不能为空');
    await this.assertNameUnique(name, parentId, id);

    if (dto.name !== undefined) category.name = name;
    if (dto.parentId !== undefined) category.parentId = parentId;
    if (dto.sort !== undefined) category.sort = dto.sort;
    if (dto.description !== undefined) {
      category.description = dto.description;
    }
    return this.em.save(category);
  }

  /** 删除：有子分类或被文档引用时拒绝，避免产生悬空引用 */
  async remove(id: string): Promise<{ id: string }> {
    const category = await this.assertExists(id);

    const childCount = await this.em.count(CategoryEntity, {
      where: { parentId: id, deleted: false },
    });
    if (childCount > 0) {
      throw new BadRequestException('请先删除子分类');
    }

    const docCount = await this.em.count(DocumentEntity, {
      where: { categoryId: id, deleted: false },
    });
    if (docCount > 0) {
      throw new BadRequestException(
        `该分类下还有 ${docCount} 篇文档，请先调整分类`,
      );
    }

    category.deleted = true;
    await this.em.save(category);
    return { id };
  }

  private async assertExists(id: string): Promise<CategoryEntity> {
    const category = await this.em.findOne(CategoryEntity, {
      where: { id, deleted: false },
    });
    if (!category) throw new NotFoundException(`分类 ${id} 不存在`);
    return category;
  }

  private async assertNameUnique(
    name: string,
    parentId: string,
    excludeId: string | null,
  ) {
    const existing = await this.em.findOne(CategoryEntity, {
      where: { name, parentId, deleted: false },
    });
    if (existing && existing.id !== excludeId) {
      throw new BadRequestException('同级下已存在同名分类');
    }
  }

  /** 防止把父级改成自己的子孙节点，形成环 */
  private async assertNotDescendant(id: string, candidateParentId: string) {
    const all = await this.em.find(CategoryEntity, {
      where: { deleted: false },
    });
    const parentOf = new Map(all.map((c) => [c.id, c.parentId ?? '0']));

    let cursor: string | undefined = candidateParentId;
    const seen = new Set<string>();
    while (cursor && cursor !== '0' && !seen.has(cursor)) {
      if (cursor === id) {
        throw new BadRequestException('不能把分类移动到自己的子分类下');
      }
      seen.add(cursor);
      cursor = parentOf.get(cursor);
    }
  }
}
