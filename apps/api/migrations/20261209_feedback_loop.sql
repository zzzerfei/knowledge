-- 阶段 A 批次 2：反馈闭环
-- 幂等：可重复执行；01-schema.sql 已同步结构，供全新环境使用

-- 1. 反馈处理状态与评测用例引用
ALTER TABLE kh_ai_feedback ADD COLUMN IF NOT EXISTS status VARCHAR(16) NOT NULL DEFAULT 'open';
ALTER TABLE kh_ai_feedback ADD COLUMN IF NOT EXISTS admin_note TEXT;
ALTER TABLE kh_ai_feedback ADD COLUMN IF NOT EXISTS handled_by BIGINT;
ALTER TABLE kh_ai_feedback ADD COLUMN IF NOT EXISTS handled_at TIMESTAMP;
ALTER TABLE kh_ai_feedback ADD COLUMN IF NOT EXISTS promoted_case_id BIGINT;
-- 旧环境该列可能是 VARCHAR(32)；新 trace 统一到 64，与 kh_ai_message 对齐
ALTER TABLE kh_ai_feedback ALTER COLUMN trace_id TYPE VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_status
    ON kh_ai_feedback(status, created_at);
CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_rating
    ON kh_ai_feedback(rating, created_at);
CREATE INDEX IF NOT EXISTS idx_kh_ai_feedback_trace
    ON kh_ai_feedback(trace_id);

-- 2. 反馈提升的评测用例工作集；导出命令再写成版本化 JSON
CREATE TABLE IF NOT EXISTS kh_eval_case (
    id BIGINT PRIMARY KEY,
    feedback_id BIGINT NOT NULL UNIQUE
        REFERENCES kh_ai_feedback(id) ON DELETE CASCADE,
    message_id BIGINT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    answerable BOOLEAN NOT NULL DEFAULT true,
    gold_doc_titles JSONB NOT NULL DEFAULT '[]'::jsonb,
    key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
    must_not_contain JSONB NOT NULL DEFAULT '[]'::jsonb,
    export_batch VARCHAR(64),
    exported_at TIMESTAMP,
    created_by BIGINT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_kh_eval_case_export
    ON kh_eval_case(export_batch, created_at);
CREATE INDEX IF NOT EXISTS idx_kh_eval_case_created
    ON kh_eval_case(created_at);

-- 3. 权限码：管理员 / 审核员默认拥有；普通用户只能写自己的反馈
INSERT INTO kh_permission (id, parent_id, permission_name, permission_code, permission_type, sort)
VALUES
    (4000000000000000051, 4000000000000000005, '反馈处理', 'feedback:manage', 2, 6),
    (4000000000000000052, 4000000000000000005, '评测用例', 'eval:manage', 2, 7)
ON CONFLICT (id) DO NOTHING;

INSERT INTO kh_role_permission (id, role_id, permission_id) VALUES
    (4100000000000000012, 2000000000000000001, 4000000000000000051),
    (4100000000000000013, 2000000000000000001, 4000000000000000052),
    (4100000000000000014, 2000000000000000002, 4000000000000000051),
    (4100000000000000015, 2000000000000000002, 4000000000000000052)
ON CONFLICT (id) DO NOTHING;
