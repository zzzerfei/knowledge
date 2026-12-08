import type { Client } from '@elastic/elasticsearch';

/** 直接用 Client 类型：其方法带 `this` 泛型，Pick 后调用会丢失上下文；测试用 fake 断言转换。 */
export type EsAliasClient = Client;

export type IndexAliasState = {
  alias: string;
  currentIndex: string | null;
  previousIndex: string | null;
  versions: string[];
  isAlias: boolean;
  legacyConcrete: boolean;
};

/**
 * ES 索引别名生命周期。
 *
 * <p>约定：别名 `kh_chunk` / `kh_document` 指向版本索引（如 `kh_chunk_v2`）。
 * 重建先复制当前版本到新版本，写完后原子切别名；失败保留旧版本，可回滚。</p>
 *
 * <p>旧环境的同名 concrete index 不会在启动时自动删除；由 migrateLegacy()
 * 显式迁移：复制成 v0 / v1，删除旧 concrete，再建别名。</p>
 */
export class IndexAliasManager {
  constructor(
    private readonly es: EsAliasClient,
    readonly alias: string,
    private readonly prefix: string,
    private readonly createIndex: (index: string) => Promise<void>,
    private readonly logger: {
      log: (message: string) => void;
      warn: (message: string) => void;
    },
  ) {}

  async ensure(): Promise<IndexAliasState> {
    if (await this.aliasExists()) return this.status();
    if (await this.concreteExists(this.alias)) {
      this.logger.warn(
        `ES 索引 ${this.alias} 仍是 concrete index，先读旧索引；请运行 es:aliases:migrate`,
      );
      return this.status();
    }

    const first = await this.beginVersion();
    await this.switchTo(first);
    this.logger.log(`ES 别名 ${this.alias} 已创建 → ${first}`);
    return this.status();
  }

  async beginVersion(): Promise<string> {
    const versions = await this.listVersions();
    const next = versions.reduce((max, index) => {
      const match = index.match(/_v(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0) + 1;
    const index = `${this.prefix}_v${next}`;
    await this.createIndex(index);
    this.logger.log(`ES 新版本索引已创建：${index}`);
    return index;
  }

  /** 复制当前内容到新版本；没有旧索引时视为空索引。 */
  async copyCurrent(target: string): Promise<void> {
    const current =
      (await this.currentIndices())[0] ??
      ((await this.concreteExists(this.alias)) ? this.alias : null);
    if (!current || current === target) return;
    try {
      await this.es.reindex({
        source: { index: current },
        dest: { index: target },
        wait_for_completion: true,
        refresh: true,
      });
      this.logger.log(`ES 索引已复制：${current} → ${target}`);
    } catch (error) {
      if (this.isNotFound(error)) return;
      throw error;
    }
  }

  /** 原子切换别名；返回切换前的索引，供失败回滚。 */
  async switchTo(target: string): Promise<string | null> {
    const current = await this.currentIndices();
    const actions: Array<Record<string, unknown>> = current
      .filter((index) => index !== target)
      .map((index) => ({ remove: { index, alias: this.alias } }));
    actions.push({ add: { index: target, alias: this.alias } });

    await this.es.indices.updateAliases({ actions });
    this.logger.log(
      `ES 别名已切换：${this.alias} ${current.join(',') || '(none)'} → ${target}`,
    );
    await this.prune();
    return current[0] ?? null;
  }

  /** 只保留当前版本与上一版本，避免每次重建都留一份全量索引 */
  async prune(): Promise<void> {
    const state = await this.status();
    if (!state.isAlias || !state.currentIndex) return;

    const currentVersion = this.versionOf(state.currentIndex);
    const keep = new Set(
      [state.currentIndex, state.previousIndex].filter(
        (index): index is string => Boolean(index),
      ),
    );
    const removable = state.versions.filter(
      (index) => !keep.has(index) && this.versionOf(index) < currentVersion,
    );
    await Promise.allSettled(
      removable.map(async (index) => {
        try {
          await this.es.indices.delete({ index });
          this.logger.log(`已清理过期索引版本：${index}`);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          this.logger.warn(`清理索引版本失败：${index}, ${message}`);
        }
      }),
    );
  }

  /** 回滚到上一个版本；没有上一个版本时报错。 */
  async rollback(): Promise<{ from: string | null; to: string }> {
    const state = await this.status();
    if (!state.previousIndex) {
      throw new Error(`索引 ${this.alias} 没有可回滚的上一版本`);
    }
    await this.switchTo(state.previousIndex);
    return { from: state.currentIndex, to: state.previousIndex };
  }

  async status(): Promise<IndexAliasState> {
    const [aliasIndices, versions, legacyConcrete] = await Promise.all([
      this.currentIndices(),
      this.listVersions(),
      this.concreteExists(this.alias),
    ]);
    const currentIndex = aliasIndices[0] ?? (legacyConcrete ? this.alias : null);
    // 只回滚到比当前更旧的版本；重建中途创建的更高版本尚未提交，不能当上一版
    const currentVersion = currentIndex ? this.versionOf(currentIndex) : -1;
    const previousIndex =
      currentIndex && /_v\d+$/.test(currentIndex)
        ? (versions
            .filter(
              (index) =>
                index !== currentIndex &&
                this.versionOf(index) < currentVersion,
            )
            .sort((a, b) => this.versionOf(b) - this.versionOf(a))[0] ?? null)
        : null;
    return {
      alias: this.alias,
      currentIndex,
      previousIndex,
      versions,
      isAlias: aliasIndices.length > 0,
      legacyConcrete: legacyConcrete && aliasIndices.length === 0,
    };
  }

  /** 删除失败 / 放弃的重建版本；不删当前别名指向的索引。 */
  async abortVersion(index: string): Promise<void> {
    if ((await this.currentIndices()).includes(index)) return;
    try {
      await this.es.indices.delete({ index });
      this.logger.warn(`已删除未提交的索引版本：${index}`);
    } catch (error) {
      if (!this.isNotFound(error)) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(`删除索引版本失败：${index}, ${message}`);
      }
    }
  }

  /**
   * 旧 concrete 索引迁移：
   * 旧数据复制到 v0（回滚保留）和 v1（当前），删旧 concrete，再建别名。
   */
  async migrateLegacy(): Promise<IndexAliasState> {
    if (await this.aliasExists()) return this.status();
    if (!(await this.concreteExists(this.alias))) return this.ensure();

    // 迁移时显式保留一个 v0 作为上一版本；正常环境仍从 v1 开始。
    const v0 = `${this.prefix}_v0`;
    if (!(await this.concreteExists(v0))) await this.createIndex(v0);
    const v1 = await this.beginVersion();
    await this.copyCurrentTo(v0, this.alias);
    await this.copyCurrentTo(v1, this.alias);
    await this.es.indices.delete({ index: this.alias });
    await this.switchTo(v1);
    this.logger.log(
      `ES 旧索引迁移完成：${this.alias} → ${v1}（保留 ${v0} 供回滚）`,
    );
    return this.status();
  }

  private async aliasExists(): Promise<boolean> {
    return this.es.indices.existsAlias({ name: this.alias });
  }

  private async concreteExists(index: string): Promise<boolean> {
    return this.es.indices.exists({ index });
  }

  private async currentIndices(): Promise<string[]> {
    try {
      const response = (await this.es.indices.getAlias({
        name: this.alias,
      })) as unknown as Record<string, unknown>;
      return Object.keys(response ?? {});
    } catch (error) {
      if (this.isNotFound(error)) return [];
      throw error;
    }
  }

  private async listVersions(): Promise<string[]> {
    try {
      const response = (await this.es.indices.get({
        index: `${this.prefix}_v*`,
      })) as unknown as Record<string, unknown>;
      return Object.keys(response ?? {}).sort(
        (a, b) => this.versionOf(a) - this.versionOf(b),
      );
    } catch (error) {
      if (this.isNotFound(error)) return [];
      throw error;
    }
  }

  /** ES 客户端把 HTTP 404 放在 meta.statusCode；fake / 旧版本也可能只有 message。 */
  private isNotFound(error: unknown): boolean {
    if (typeof error === 'object' && error !== null) {
      const meta = (error as { meta?: { statusCode?: number } }).meta;
      if (meta?.statusCode === 404) return true;
      if ((error as { statusCode?: number }).statusCode === 404) return true;
    }
    const message = error instanceof Error ? error.message : String(error);
    return /404|not_found|index_not_found_exception/.test(message);
  }

  private versionOf(index: string): number {
    return Number(index.match(/_v(\d+)$/)?.[1] ?? 0);
  }

  private async copyCurrentTo(target: string, source: string): Promise<void> {
    await this.es.reindex({
      source: { index: source },
      dest: { index: target },
      wait_for_completion: true,
      refresh: true,
    });
  }
}
