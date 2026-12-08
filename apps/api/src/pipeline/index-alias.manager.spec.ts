import { IndexAliasManager, type EsAliasClient } from './index-alias.manager';

type FakeIndex = { aliases: Set<string> };

class FakeEs {
  indicesMap = new Map<string, FakeIndex>();
  reindexCalls: Array<{ source: string; dest: string }> = [];

  indices = {
    existsAlias: async ({ name }: { name: string }) =>
      [...this.indicesMap.values()].some((index) => index.aliases.has(name)),
    exists: async ({ index }: { index: string }) => this.indicesMap.has(index),
    getAlias: async ({ name }: { name: string }) => {
      const rows = [...this.indicesMap.entries()].filter(([, index]) =>
        index.aliases.has(name),
      );
      if (!rows.length) throw new Error('404 not_found');
      return Object.fromEntries(rows.map(([key]) => [key, { aliases: { [name]: {} } }]));
    },
    get: async ({ index }: { index: string }) => {
      const prefix = index.replace(/\*$/, '');
      const rows = [...this.indicesMap.keys()].filter((key) =>
        key.startsWith(prefix),
      );
      if (!rows.length) throw new Error('404 not_found');
      return Object.fromEntries(rows.map((key) => [key, {}]));
    },
    updateAliases: async ({
      actions,
    }: {
      actions: Array<Record<string, { index: string; alias: string }>>;
    }) => {
      for (const action of actions) {
        const remove = action.remove;
        if (remove) this.indicesMap.get(remove.index)?.aliases.delete(remove.alias);
        const add = action.add;
        if (add) this.indicesMap.get(add.index)?.aliases.add(add.alias);
      }
    },
    delete: async ({ index }: { index: string }) => {
      this.indicesMap.delete(index);
    },
  };

  reindex = async ({ source, dest }: { source: { index: string }; dest: { index: string } }) => {
    this.reindexCalls.push({ source: source.index, dest: dest.index });
  };

  add(index: string, aliases: string[] = []) {
    this.indicesMap.set(index, { aliases: new Set(aliases) });
  }
}

function build() {
  const es = new FakeEs();
  const created: string[] = [];
  const manager = new IndexAliasManager(
    es as unknown as EsAliasClient,
    'kh_chunk',
    'kh_chunk',
    async (index) => {
      created.push(index);
      es.add(index);
    },
    { log: () => undefined, warn: () => undefined },
  );
  return { es, manager, created };
}

describe('IndexAliasManager', () => {
  it('全新环境创建 v1 并指向别名', async () => {
    const { es, manager, created } = build();

    const state = await manager.ensure();

    expect(created).toEqual(['kh_chunk_v1']);
    expect(state).toEqual(
      expect.objectContaining({
        alias: 'kh_chunk',
        currentIndex: 'kh_chunk_v1',
        isAlias: true,
        legacyConcrete: false,
      }),
    );
    expect(es.indicesMap.get('kh_chunk_v1')?.aliases.has('kh_chunk')).toBe(true);
  });

  it('旧 concrete 索引不自动删除，显式迁移保留 v0 供回滚', async () => {
    const { es, manager } = build();
    es.add('kh_chunk');

    expect(await manager.ensure()).toEqual(
      expect.objectContaining({
        currentIndex: 'kh_chunk',
        isAlias: false,
        legacyConcrete: true,
      }),
    );

    const state = await manager.migrateLegacy();

    expect(es.indicesMap.has('kh_chunk')).toBe(false);
    expect(es.reindexCalls).toEqual([
      { source: 'kh_chunk', dest: 'kh_chunk_v0' },
      { source: 'kh_chunk', dest: 'kh_chunk_v1' },
    ]);
    expect(state).toEqual(
      expect.objectContaining({
        currentIndex: 'kh_chunk_v1',
        previousIndex: 'kh_chunk_v0',
        isAlias: true,
      }),
    );
  });

  it('切换别名后回滚到上一版本', async () => {
    const { es, manager } = build();
    es.add('kh_chunk_v1');
    es.add('kh_chunk_v2', ['kh_chunk']);

    const state = await manager.status();
    expect(state.currentIndex).toBe('kh_chunk_v2');
    expect(state.previousIndex).toBe('kh_chunk_v1');

    const rolled = await manager.rollback();

    expect(rolled).toEqual({ from: 'kh_chunk_v2', to: 'kh_chunk_v1' });
    expect(es.indicesMap.get('kh_chunk_v2')?.aliases.has('kh_chunk')).toBe(false);
    expect(es.indicesMap.get('kh_chunk_v1')?.aliases.has('kh_chunk')).toBe(true);
  });

  it('复制当前内容到新版本，失败版本可删除', async () => {
    const { es, manager } = build();
    es.add('kh_chunk_v1', ['kh_chunk']);

    const next = await manager.beginVersion();
    await manager.copyCurrent(next);
    await manager.abortVersion(next);

    expect(es.reindexCalls).toEqual([
      { source: 'kh_chunk_v1', dest: 'kh_chunk_v2' },
    ]);
    expect(es.indicesMap.has('kh_chunk_v2')).toBe(false);
  });

  it('切换后只保留当前版本与上一版本', async () => {
    const { es, manager } = build();
    es.add('kh_chunk_v1');
    es.add('kh_chunk_v2', ['kh_chunk']);
    es.add('kh_chunk_v3');

    await manager.switchTo('kh_chunk_v3');

    expect(es.indicesMap.has('kh_chunk_v1')).toBe(false);
    expect(es.indicesMap.has('kh_chunk_v2')).toBe(true);
    expect(es.indicesMap.has('kh_chunk_v3')).toBe(true);
  });

  it('重建中的更高版本不算上一版本', async () => {
    const { es, manager } = build();
    es.add('kh_chunk_v1');
    es.add('kh_chunk_v2', ['kh_chunk']);
    es.add('kh_chunk_v3');

    const state = await manager.status();

    expect(state.currentIndex).toBe('kh_chunk_v2');
    expect(state.previousIndex).toBe('kh_chunk_v1');
  });

  it('没有上一版本时回滚失败', async () => {
    const { es, manager } = build();
    es.add('kh_chunk_v1', ['kh_chunk']);

    await expect(manager.rollback()).rejects.toThrow('没有可回滚');
  });
});
