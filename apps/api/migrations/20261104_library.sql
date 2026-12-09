-- 知识库（Library）：检索权限边界 + 切分/检索配置载体
-- 幂等：可重复执行；01-schema.sql 中已同步同样结构，供全新环境使用

CREATE TABLE IF NOT EXISTS kh_library (
    id BIGINT PRIMARY KEY,
    name VARCHAR(100) NOT NULL,                     -- 库名称
    description VARCHAR(500),                       -- 描述
    owner_id BIGINT,                                -- 负责人 → kh_user.id
    team_id BIGINT,                                 -- 所属团队 → kh_team.id
    is_public BOOLEAN NOT NULL DEFAULT false,       -- 是否全员可读
    chunk_strategy VARCHAR(20) NOT NULL DEFAULT 'fixed', -- fixed / heading
    chunk_size INT NOT NULL DEFAULT 512,            -- 目标 token 数
    chunk_overlap INT NOT NULL DEFAULT 64,         -- 重叠 token 数
    retrieval_top_k INT NOT NULL DEFAULT 5,         -- 默认返回条数
    retrieval_min_score DOUBLE PRECISION NOT NULL DEFAULT 0.4, -- rerank 分数下限
    rerank_enabled BOOLEAN NOT NULL DEFAULT true,   -- 是否启用精排
    rebuild_status VARCHAR(16) NOT NULL DEFAULT 'idle', -- idle / running / done / failed
    last_rebuilt_at TIMESTAMP,                      -- 最近一次整库重建完成时间
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    create_by BIGINT,
    update_by BIGINT,
    deleted BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_kh_library_owner ON kh_library(owner_id);
CREATE INDEX IF NOT EXISTS idx_kh_library_team ON kh_library(team_id);

-- 默认库：存量文档全部迁移到这里，保持公开可检索
INSERT INTO kh_library (
    id, name, description, owner_id, is_public,
    chunk_strategy, chunk_size, chunk_overlap,
    retrieval_top_k, retrieval_min_score, rerank_enabled
) VALUES (
    100000000000000001, '默认知识库', '存量文档迁移的默认知识库', 1000000000000000001, true,
    'fixed', 512, 64, 5, 0.4, true
) ON CONFLICT (id) DO NOTHING;

-- 文档归属到库：先回填默认库再加非空约束
ALTER TABLE kh_document ADD COLUMN IF NOT EXISTS library_id BIGINT;
UPDATE kh_document SET library_id = 100000000000000001 WHERE library_id IS NULL;
ALTER TABLE kh_document ALTER COLUMN library_id SET DEFAULT 100000000000000001;
ALTER TABLE kh_document ALTER COLUMN library_id SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_kh_document_library ON kh_document(library_id);

-- 最近一次入库使用的切分配置快照：改库配置后据此判断是否需要重建
ALTER TABLE kh_document ADD COLUMN IF NOT EXISTS index_config JSONB;
