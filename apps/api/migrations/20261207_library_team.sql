-- 库级可见性：一个库可关联多个团队
-- 幂等：可重复执行；01-schema.sql 中已同步同样结构，供全新环境使用

CREATE TABLE IF NOT EXISTS kh_library_team (
    library_id BIGINT NOT NULL REFERENCES kh_library(id) ON DELETE CASCADE,
    team_id BIGINT NOT NULL REFERENCES kh_team(id) ON DELETE CASCADE,
    PRIMARY KEY (library_id, team_id)
);
CREATE INDEX IF NOT EXISTS idx_kh_library_team_team
    ON kh_library_team(team_id);

-- 存量单团队库迁进关联表；kh_library.team_id 保留一个版本做兼容
INSERT INTO kh_library_team (library_id, team_id)
SELECT id, team_id
FROM kh_library
WHERE team_id IS NOT NULL
ON CONFLICT DO NOTHING;
